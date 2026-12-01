import { validCookingMinutes } from '../planner/cookingTime'
import { allocate, inventoryPool } from './allocation'
import { foodIds, foods, meals, type FoodId } from './catalog'
import { addDays } from './dates'
import { getAttendance, membersOn, portions, recipeAmounts, saveSlot, type Slot, type State } from './state'
import { plannedRecipe } from '../planner/planner'
import { canUseSnack } from './snackPlans'

// Meals and planned snacks share a single expiry-ordered stock pool.
export function plannedDemands(state: State, today: string, end: string) {
  const demands: { date: string; amounts: Partial<Record<FoodId, number>>; order: number }[] = []
  for (const slot of state.slots) {
    if (slot.date < today || slot.date > end || slot.preparation) continue
    const recipe = plannedRecipe(state, slot)
    if (recipe) demands.push({ date: slot.date, amounts: recipeAmounts(recipe.grams, portions(state, slot).total), order: meals.indexOf(slot.meal) })
  }
  for (const member of state.members) for (const row of member.snackPlans ?? []) {
    if (row.date < today || row.date > end || !membersOn(state, row.date).some(m => m.id === member.id) || !canUseSnack(member, row.foodId)) continue
    demands.push({ date: row.date, amounts: { [row.foodId]: row.grams }, order: meals.length })
  }
  return demands.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)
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

export function recordPurchase(state: State, start: string, today: string, foodId: FoodId, expectedGrams: number, id: string, at: string, expectedShortfall?: number) {
  if (state.lots.some((lot) => lot.id === id)) return state
  const item = shoppingList(state, start, today).find((item) => item.foodId === foodId)
  if (!item) return state
  if (item.grams !== expectedGrams || (expectedShortfall !== undefined && item.needed !== expectedShortfall)) throw new Error('不足量が変わりました。買い物リストを確認してください。')
  return { ...state, lots: [...state.lots, {
    id, foodId, grams: item.grams, measured: false,
    location: foods[foodId].location, expiry: null, opened: null, source: 'purchase' as const, at,
    purchase: { grams: item.grams, spent: null, storeId: null },
  }] }
}

export function finishCooking(state: State, slot: Slot, expectedRecipe: string, expectedServings: number, today: string, id: string, at: string, expectedPeople?: ReturnType<typeof portions>['people'], expectedComponents: readonly string[] = [], actualMinutes?: number) {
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
  const pool = inventoryPool(state.lots)
  const amounts = recipeAmounts(recipe.grams, total)
  const uses = []
  const shortages = []
  for (const food of foodIds()) {
    const grams = amounts[food]
    if (!grams) continue
    const allocation = allocate(pool, food, grams, today)
    if (allocation.missing) shortages.push(`${foods[food].name} ${allocation.missing} g`)
    uses.push(...allocation.uses)
  }
  if (shortages.length) throw new Error(`在庫不足です（${shortages.join('、')}）。在庫を確認してください。`)
  const remaining = new Map(pool.map(({ lot, remaining }) => [lot.id, remaining]))
  const lots = state.lots.map((lot) => remaining.has(lot.id) ? { ...lot, grams: remaining.get(lot.id)! } : lot)
  const expected = membersOn(state, today).filter((member) => getAttendance(slot, member).status !== 'off').map(({ id }) => id)
  return saveSlot({ ...state, lots }, { ...slot, preparation: { id, at, uses, people, expected, eatenBy: [], ...(actualMinutes === undefined ? {} : {actualMinutes}) } })
}

export function undoCooking(state: State, slot: Slot, expectedId: string) {
  if (!slot.preparation) return state
  if (slot.preparation.id !== expectedId) throw new Error('調理記録が更新されています。')
  if (slot.preparation.locked) throw new Error('共有の調理記録は確定済みです。在庫量は冷蔵庫から補正できます。')
  if (slot.preparation.eatenBy.length) throw new Error('食事記録を取り消してから調理を取り消してください。')

  const used = new Map(slot.preparation.uses.map((use) => [use.lotId, use]))
  const lots = state.lots.map((lot) => {
    const use = used.get(lot.id)
    if (!use) return lot
    if (lot.grams === null || lot.countId !== use.countId) {
      throw new Error('調理後に在庫量が補正されています。二重計上を防ぐため、この調理は自動で取り消せません。')
    }
    return { ...lot, grams: lot.grams + use.grams }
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
