import { foods, type FoodId } from './catalog'
import { lotSchema, type State } from './state'

export type ReceiptStockRow = { id: string; foodId: FoodId | ''; grams: string; spent: string }
export const purchaseDay = (at: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short' }).format(new Date(at))

export function duplicateReceiptFoodIssue(rows: readonly Pick<ReceiptStockRow, 'foodId'>[]): string {
  const seen = new Set<FoodId>()
  for (const { foodId } of rows) {
    if (!foodId || !Object.hasOwn(foods, foodId)) continue
    if (seen.has(foodId)) return '同じ食材が複数行で選択されています（' + foods[foodId].name + '）。重複する行の選択を外してください。別々に購入した分をまとめる場合は、レシートを確認して1行の量と金額を合計してください。'
    seen.add(foodId)
  }
  return ''
}

// A deliberately conservative first version: refuse existing same-day purchase records
// rather than silently combining purchases or adding an already recorded receipt.
export function addReceiptStock(state: State, rows: ReceiptStockRow[], storeId: string | null, at: string): State {
  if (!rows.length || rows.length > 50) throw Error('登録対象は1〜50件です。')
  const duplicateIssue = duplicateReceiptFoodIssue(rows)
  if (duplicateIssue) throw Error(duplicateIssue)
  if (storeId && !(state.stores ?? []).some(s => s.id === storeId)) throw Error('購入先を確認してください。')
  if (state.lots.length + rows.length > 20000) throw Error('在庫登録数の上限に達します。')
  const ids = new Set(state.lots.map(lot => lot.id))
  const day = purchaseDay(at)
  const purchased = new Set(state.lots.filter(lot => lot.source === 'purchase' && purchaseDay(lot.at) === day).map(lot => lot.foodId))
  const lots = rows.map(row => {
    if (!row.foodId || !Object.hasOwn(foods, row.foodId) || !row.grams.trim() || !row.spent.trim()) throw Error('食材・正味量・税込金額を確認してください。')
    if (ids.has(row.id)) throw Error('登録済みの識別子です。二重登録を中止しました。')
    if (purchased.has(row.foodId)) throw Error(foods[row.foodId].name + 'は今日の購入履歴にあります。二重登録防止のため、既存履歴の確認・編集を行ってください。')
    const grams = Number(row.grams)
    const spent = Number(row.spent)
    const parsed = lotSchema.safeParse({
      id: row.id, foodId: row.foodId, grams, measured: true, location: foods[row.foodId].location,
      expiry: null, opened: null, source: 'purchase', at, purchase: { grams, spent, storeId },
    })
    if (!parsed.success) throw Error('正味量（0.25g刻み）・税込金額（整数円）を確認してください。')
    ids.add(row.id)
    return parsed.data
  })
  return { ...state, lots: [...state.lots, ...lots] }
}
