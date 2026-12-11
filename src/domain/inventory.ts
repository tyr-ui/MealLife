import { validCookingMinutes } from '../planner/cookingTime'
import { allocate, inventoryPool } from './allocation'
import { foodIds, foods, type FoodId } from './catalog'
import { addDays } from './dates'
import { getAttendance, membersOn, portions, recipeAmounts, saveSlot, type Slot, type State } from './state'
import { plannedRecipe } from '../planner/planner'
import { collectDemands } from './plannedDemands'

// Resolve only confirmed recipes, then use the shared demand collector.
export function plannedDemands(state: State, today: string, end: string) {
  const entries = state.slots.flatMap(slot => {
    if (slot.date < today || slot.date > end || slot.preparation) return []
    const recipe = plannedRecipe(state,slot)
    return recipe ? [{slot,recipe}] : []
  })
  return collectDemands(state,entries,today,end,today)
}

/** Today's confirmed, unprepared food demands only; does not modify stock. */
export function todayShortfalls(state: State, today: string) {
  const pool = inventoryPool(state.lots)
  const missing: Partial<Record<FoodId, number>> = {}
  for (const { date, amounts } of plannedDemands(state, today, today)) {
    for (const foodId of foodIds()) {
      const grams = amounts[foodId]
      if (!grams) continue
      const shortage = allocate(pool, foodId, grams, date).missing
      if (shortage) missing[foodId] = (missing[foodId] ?? 0) + shortage
    }
  }
  return foodIds().flatMap(foodId => missing[foodId] ? [{
    foodId, grams: missing[foodId]!, unknown: state.lots.some(lot => lot.foodId === foodId && lot.grams === null),
  }] : [])
}

export function shoppingList(state: State, start: string, today: string) {
  const pool = inventoryPool(state.lots)
  const missing: Partial<Record<FoodId, number>> = {}
  const earlier: Partial<Record<FoodId, number>> = {}
  // Reserve stock for earlier meals before quoting the selected week's shortfall.
  const end = addDays(start, 6)
  for (const { date, amounts } of plannedDemands(state, today, end)) {
    for (const foodId of foodIds()) {
      const grams = amounts[foodId]
      if (!grams) continue
      const allocation = allocate(pool, foodId, grams, date)
      const shortfall = date >= start ? missing : earlier
      shortfall[foodId] = (shortfall[foodId] ?? 0) + allocation.missing
    }
  }

  return foodIds().flatMap((foodId) => {
    if (!missing[foodId]) return []
    const previous = earlier[foodId] ?? 0
    const needed = missing[foodId] + previous
    const pack = state.settings.packs[foodId] ?? foods[foodId].pack
    const packs = Math.ceil(needed / pack)
    return [{ foodId, needed, previous, pack, packs, grams: packs * pack,
      unknown: state.lots.some((lot) => lot.foodId === foodId && lot.grams === null) }]
  }).sort((a, b) => foods[a.foodId].aisle.localeCompare(foods[b.foodId].aisle, 'ja'))
}

/** Earlier shortage can span several weeks, not only the immediately preceding week. */
export function earlierShoppingShortfall(grams: number) {
  return `表示週より前の不足 ${grams} g を含む`
}

/** A read-only snapshot for copying into a phone's notes or messages. */
export function shoppingListText(items: ReturnType<typeof shoppingList>, week: string, today: string) {
  const groups = new Map<string, string[]>()
  for (const item of items) {
    const food = foods[item.foodId]
    const lines = groups.get(food.aisle) ?? []
    lines.push(`□ ${food.name}：${item.pack} g × ${item.packs}（不足 ${item.needed} g${item.previous > 0 ? '、'+earlierShoppingShortfall(item.previous) : ''}）${item.unknown ? ' ※数量不明の在庫あり・購入前に確認' : ''}`)
    groups.set(food.aisle, lines)
  }
  return [`買い物リスト（${week}〜${addDays(week, 6)}／作成日 ${today}）`,
    '可食部換算の目安。購入前に最新の在庫・献立を確認。',
    ...Array.from(groups, ([aisle, lines]) => ['【'+aisle+'】', ...lines].join('\n'))].join('\n')
}

export function validPurchasedGrams(grams:number){
 return Number.isFinite(grams)&&grams>=0.25&&grams<=1_000_000&&Number.isInteger(grams*4)
}
export function validPurchaseSpent(spent:number|null){
 return spent===null||Number.isSafeInteger(spent)&&spent>=0&&spent<=1_000_000
}

export function recordPurchase(state: State, start: string, today: string, foodId: FoodId, expectedGrams: number, id: string, at: string, expectedShortfall?: number, actual?: { grams: number; spent: number | null }) {
  if (state.lots.some((lot) => lot.id === id)) return state
  const item = shoppingList(state, start, today).find((item) => item.foodId === foodId)
  if (!item) {
    if (actual || expectedShortfall !== undefined) throw new Error('不足量が変わりました。買い物リストを確認してください。')
    return state
  }
  if (item.grams !== expectedGrams || (expectedShortfall !== undefined && item.needed !== expectedShortfall)) throw new Error('不足量が変わりました。買い物リストを確認してください。')
  const grams = actual?.grams ?? item.grams
  const spent = actual?.spent ?? null
  if (!validPurchasedGrams(grams)) throw new Error('購入量は0.25〜1,000,000 gを0.25 g刻みで入力してください。')
  if (!validPurchaseSpent(spent)) throw new Error('購入金額は0〜1,000,000円の整数で入力してください。')
  return { ...state, lots: [...state.lots, {
    id, foodId, grams, measured: false,
    location: foods[foodId].location, expiry: null, opened: null, source: 'purchase' as const, at,
    purchase: { grams, spent, storeId: null },
  }] }
}

function cookingAllocation(state:State, gramsPerRecipe:Parameters<typeof recipeAmounts>[0],total:number,today:string) {
  const pool = inventoryPool(state.lots)
  const amounts = recipeAmounts(gramsPerRecipe, total)
  const uses = []
  const shortages = []
  const untrackedGrams:Partial<Record<FoodId,number>>={}
  for (const food of foodIds()) {
    const grams = amounts[food]
    if (!grams) continue
    const allocation = allocate(pool, food, grams, today)
    if (allocation.missing){shortages.push(`${foods[food].name} ${allocation.missing} g`);untrackedGrams[food]=allocation.missing}
    uses.push(...allocation.uses)
  }
  const lotById=new Map(state.lots.map(lot=>[lot.id,lot]))
  const deductions=uses.map(use=>({ ...use, foodId:lotById.get(use.lotId)!.foodId }))
  const token=JSON.stringify({deductions,shortages,amounts})
  return {pool,uses,shortages,deductions,token,untrackedGrams}
}

export function cookingStockPreview(state:State,slot:Slot,today:string){
 const recipe=plannedRecipe(state,slot)
 if(!recipe||slot.preparation||slot.date!==today)return null
 const {total}=portions(state,slot)
 const {shortages,deductions,token}=cookingAllocation(state,recipe.grams,total,today)
 return {shortages,deductions:deductions,token}
}

export function finishCooking(state: State, slot: Slot, expectedRecipe: string, expectedServings: number, today: string, id: string, at: string, expectedPeople?: ReturnType<typeof portions>['people'], expectedComponents: readonly string[] = [], actualMinutes?: number, confirmedPartial?:string) {
  if (slot.preparation) return state
  if (!validCookingMinutes(actualMinutes)) throw new Error('実際の調理時間は1〜480分の整数で入力してください。')
  if (slot.date !== today) throw new Error('調理を記録できるのは今日の献立です。')
  const recipe = plannedRecipe(state, slot)
  const { total, people } = portions(state, slot)
  if (!recipe || recipe.id !== expectedRecipe || total !== expectedServings ||
      (slot.componentIds ?? []).join() !== expectedComponents.join() ||
      (expectedPeople && state.members.some(({ id }) => people[id] !== expectedPeople[id]))) {
    throw new Error('献立や分量が変わりました。内容を確認してください。')
  }
  const {pool,uses,shortages,token,untrackedGrams}=cookingAllocation(state,recipe.grams,total,today)
  if(confirmedPartial!==undefined&&(confirmedPartial!==token||!shortages.length))throw Error('在庫の使用量が変わりました。もう一度確認してください。')
  if (shortages.length && confirmedPartial===undefined) throw new Error(`在庫不足です（${shortages.join('、')}）。在庫を確認してください。`)
  const remaining = new Map(pool.map(({ lot, remaining }) => [lot.id, remaining]))
  const lots = state.lots.map((lot) => remaining.has(lot.id) ? { ...lot, grams: remaining.get(lot.id)! } : lot)
  const expected = membersOn(state, today).filter((member) => getAttendance(slot, member).status !== 'off').map(({ id }) => id)
  return saveSlot({ ...state, lots }, { ...slot, preparation: { id, at, uses, ...(confirmedPartial===undefined?{}:{untrackedGrams}), people, expected, eatenBy: [], ...(actualMinutes === undefined ? {} : {actualMinutes}) } })
}

export function undoCooking(state: State, slot: Slot, expectedId: string) {
  if (!slot.preparation) return state
  if (slot.preparation.id !== expectedId) throw new Error('調理記録が更新されています。')
  if (slot.preparation.locked) throw new Error('共有の調理記録は確定済みです。在庫量は冷蔵庫から補正できます。')
  if (slot.preparation.eatenBy.length) throw new Error('食事記録を取り消してから調理を取り消してください。')

  const used = new Map(slot.preparation.uses.map((use) => [use.lotId, use]))
  const currentIds=new Set(state.lots.map(lot=>lot.id))
  if(used.size!==slot.preparation.uses.length||[...used.keys()].some(id=>!currentIds.has(id)))throw Error('調理に使用した在庫が確認できません。自動で取り消せません。')
  const lots = state.lots.map((lot) => {
    const use = used.get(lot.id)
    if (!use) return lot
    if (lot.grams === null || lot.countId !== use.countId) {
      throw new Error('調理後に在庫量が補正されています。二重計上を防ぐため、この調理は自動で取り消せません。')
    }
    const restored=lot.grams+use.grams
    if(restored>1_000_000)throw Error('在庫量が上限を超えるため、自動で取り消せません。')
    return { ...lot, grams: restored }
  })
  return saveSlot({ ...state, lots }, { ...slot, preparation: null })
}

/** Read-only estimate based on current lots and confirmed, unprepared meals. */
export function expiryForecast(state:State,today:string){
 const end=addDays(today,6)
 const pool=inventoryPool(state.lots)
 for(const {date,amounts} of plannedDemands(state,today,end)){
  for(const food of foodIds())if(amounts[food])allocate(pool,food,amounts[food]!,date)
 }
 const remaining=new Map(pool.map(p=>[p.lot.id,p.remaining]))
 return state.lots.filter(l=>l.grams!==0&&l.expiry&&l.expiry.date<=end).map(lot=>{
  const left=lot.grams===null?null:remaining.get(lot.id)??lot.grams
  const assigned=lot.grams===null||left===null?null:lot.grams-left
  return {lot,left,assigned,passed:lot.expiry!.date<today}
 }).sort((a,b)=>a.lot.expiry!.date.localeCompare(b.lot.expiry!.date)||a.lot.id.localeCompare(b.lot.id))
}
