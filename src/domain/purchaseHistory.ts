import { addDays } from './dates'
import type { Lot } from './state'

const japaneseDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short' })

export function purchaseDate(lot: Lot) {
  return japaneseDate.format(new Date(lot.at))
}

export function weeklyPurchaseHistory(lots: readonly Lot[], week: string) {
  const end = addDays(week, 6)
  const records: Lot[] = []
  let recorded = 0
  let spent = 0
  for (const lot of lots) {
    if (lot.source !== 'purchase') continue
    const date = purchaseDate(lot)
    if (date < week || date > end) continue
    records.push(lot)
  }
  records.sort((a, b) => b.at.localeCompare(a.at))
  for (const lot of records) {
    if (lot.purchase && lot.purchase.spent !== null) {
      recorded += 1
      spent += lot.purchase.spent
    }
  }
  return { records, spent, missingAmountCount: records.length - recorded }
}
