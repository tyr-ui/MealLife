import type { FoodId } from './catalog'
import type { Lot } from './state'

export function inventoryPool(lots: Lot[]) {
  return lots.filter((lot) => lot.grams !== null && lot.grams > 0)
    .sort((a, b) => (a.expiry?.date ?? '9999').localeCompare(b.expiry?.date ?? '9999') ||
      a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .map((lot) => ({ lot, remaining: lot.grams ?? 0 }))
}

export function allocate(pool: ReturnType<typeof inventoryPool>, foodId: FoodId, amount: number, date: string) {
  let missing = amount
  const uses: { lotId: string; grams: number; countId?: string }[] = []
  for (const item of pool) {
    if (!missing) break
    if (item.lot.foodId !== foodId || (item.lot.expiry && item.lot.expiry.date < date)) continue
    const grams = Math.min(item.remaining, missing)
    if (!grams) continue
    item.remaining -= grams
    missing -= grams
    uses.push({ lotId: item.lot.id, grams, countId: item.lot.countId })
  }
  return { missing, uses }
}
