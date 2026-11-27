import { foodIds, foods, meals, type FoodId } from './catalog'
import { weekDates } from './dates'
import { getSlot, portions, recipeAmounts, saveSlot, type Lot, type Slot, type State } from './state'
import { plannedRecipe } from '../planner/planner'

function inventoryPool(lots: Lot[]) {
  return lots.filter((lot) => lot.grams !== null && lot.grams > 0)
    .sort((a, b) => (a.expiry?.date ?? '9999').localeCompare(b.expiry?.date ?? '9999') ||
      a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .map((lot) => ({ lot, remaining: lot.grams ?? 0 }))
}

function allocate(pool: ReturnType<typeof inventoryPool>, foodId: FoodId, amount: number, date: string) {
  let missing = amount
  const uses: { lotId: string; grams: number }[] = []
  for (const item of pool) {
    if (!missing) break
    if (item.lot.foodId !== foodId || (item.lot.expiry && item.lot.expiry.date < date)) continue
    const grams = Math.min(item.remaining, missing)
    if (!grams) continue
    item.remaining -= grams
    missing -= grams
    uses.push({ lotId: item.lot.id, grams })
  }
  return { missing, uses }
}

export function shoppingList(state: State, start: string, today: string) {
  const pool = inventoryPool(state.lots)
  const missing: Partial<Record<FoodId, number>> = {}
  for (const date of weekDates(start).filter((date) => date >= today)) {
    for (const meal of meals) {
      const slot = getSlot(state, date, meal)
      const recipe = plannedRecipe(state, slot)
      if (!recipe || slot.preparation) continue
      const amounts = recipeAmounts(recipe.grams, portions(state, slot).total)
      for (const foodId of foodIds()) {
        const grams = amounts[foodId]
        if (grams) missing[foodId] = (missing[foodId] ?? 0) + allocate(pool, foodId, grams, date).missing
      }
    }
  }

  return foodIds().flatMap((foodId) => {
    const needed = missing[foodId] ?? 0
    if (!needed) return []
    const pack = state.settings.packs[foodId] ?? foods[foodId].pack
    const packs = Math.ceil(needed / pack)
    return [{ foodId, needed, pack, packs, grams: packs * pack,
      unknown: state.lots.some((lot) => lot.foodId === foodId && lot.grams === null) }]
  }).sort((a, b) => foods[a.foodId].aisle.localeCompare(foods[b.foodId].aisle, 'ja'))
}

export function recordPurchase(state: State, start: string, today: string, foodId: FoodId, expectedGrams: number, id: string, at: string) {
  if (state.lots.some((lot) => lot.id === id)) return state
  const item = shoppingList(state, start, today).find((item) => item.foodId === foodId)
  if (!item) return state
  if (item.grams !== expectedGrams) throw new Error('不足量が変わりました。買い物リストを確認してください。')
  return { ...state, lots: [...state.lots, {
    id, foodId, grams: item.grams, measured: false,
    location: foods[foodId].location, expiry: null, opened: null, source: 'purchase' as const, at,
  }] }
}

export function finishCooking(state: State, slot: Slot, expectedRecipe: string, expectedServings: number, today: string, id: string, at: string) {
  if (slot.preparation) return state
  if (slot.date !== today) throw new Error('調理を記録できるのは今日の献立です。')
  const recipe = plannedRecipe(state, slot)
  const { total, people } = portions(state, slot)
  if (!recipe || recipe.id !== expectedRecipe || total !== expectedServings) {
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
  return saveSlot({ ...state, lots }, { ...slot, preparation: { id, at, uses, people, eatenBy: [] } })
}

export function undoCooking(state: State, slot: Slot, expectedId: string) {
  if (!slot.preparation) return state
  if (slot.preparation.id !== expectedId) throw new Error('調理記録が更新されています。')
  if (slot.preparation.eatenBy.length) throw new Error('食事記録を取り消してから調理を取り消してください。')

  const used = new Map(slot.preparation.uses.map((use) => [use.lotId, use.grams]))
  const lots = state.lots.map((lot) => {
    const grams = used.get(lot.id)
    if (!grams) return lot
    if (lot.grams === null) throw new Error('取り消すには対象の在庫に数量を入力してください。')
    return { ...lot, grams: lot.grams + grams }
  })
  return saveSlot({ ...state, lots }, { ...slot, preparation: null })
}
