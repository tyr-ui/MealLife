import type { State } from './state'

const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short' })
export function budgetReceiptDraft(state: State, ids: string[], receiptTotal: number) {
  if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length) throw Error('1枚のレシートに対応する購入明細を1〜100件選択してください。')
  const lots = ids.map(id => state.lots.find(lot => lot.id === id))
  const first = lots[0]
  if (!first?.purchase?.storeId || first.source !== 'purchase') throw Error('購入先を登録してください。')
  const store = state.stores?.find(s => s.id === first.purchase!.storeId)
  if (!store) throw Error('購入先を確認してください。')
  const date = dateFormat.format(new Date(first.at))
  let foodSubtotal = 0
  for (const lot of lots) {
    if (!lot || lot.source !== 'purchase' || !lot.purchase || lot.purchase.spent === null ||
      lot.purchase.storeId !== store.id || dateFormat.format(new Date(lot.at)) !== date) {
      throw Error('同じ購入日・購入先の金額入力済み明細だけを選択してください。')
    }
    foodSubtotal += lot.purchase.spent
  }
  if (!Number.isSafeInteger(foodSubtotal) || foodSubtotal <= 0 || !Number.isSafeInteger(receiptTotal) ||
      receiptTotal < foodSubtotal || receiptTotal > 100000000) {
    throw Error('税込の食費内訳と実際のレシート支払総額を確認してください。')
  }
  // The existing household ledger parser understands only the date and the actual total.
  // Never pass the food subtotal as the transaction total for a mixed receipt.
  const text = date + '\n合計 ' + receiptTotal + '円'
  const storeName = store.name.replace(/[\r\n\t]/g, ' ').trim()
  const memo = 'MealLife確認用：' + date + ' ／ ' + storeName + ' ／ 食費 ' + foodSubtotal + '円 ／ 支払総額 ' + receiptTotal + '円 ／ その他・未分類 ' + (receiptTotal - foodSubtotal) + '円'
  return { date, store: storeName, foodSubtotal, receiptTotal, unallocated: receiptTotal - foodSubtotal, text, memo }
}
