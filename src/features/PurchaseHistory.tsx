import type { FormEvent } from 'react'
import { foods } from '../domain/catalog'
import { addDays } from '../domain/dates'
import { lotSchema, type Lot } from '../domain/state'
import type { ScreenProps } from './context'

const japaneseDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short' })
const purchaseDate = (lot: Lot) => japaneseDate.format(new Date(lot.at))

export function PurchaseHistory({ state, week, commit }: Pick<ScreenProps, 'state' | 'week' | 'commit'>) {
  const end = addDays(week, 6)
  const records = state.lots.filter((lot) => lot.source === 'purchase' && purchaseDate(lot) >= week && purchaseDate(lot) <= end)
    .sort((a, b) => b.at.localeCompare(a.at))
  const stores = state.stores ?? []
  const recorded = records.filter((lot) => lot.purchase && lot.purchase.spent !== null)
  const spent = recorded.reduce((total, item) => total + (item.purchase?.spent ?? 0), 0)
  return <section className="panel">
    <h2>週の購入履歴</h2>
    <p>入力済みの食材支出 {spent.toLocaleString('ja-JP')}円 ／ 金額未入力 {records.length - recorded.length}件</p>
    {records.length === 0 && <p>この週の購入記録はありません。</p>}
    {records.map((lot) => <details key={lot.id}>
      <summary>{purchaseDate(lot)} {foods[lot.foodId].name}{lot.purchase?.spent != null ? ` ／ ${lot.purchase.spent}円` : ''}</summary>
      <form key={JSON.stringify(lot.purchase)} className="stacked-form" onSubmit={(event) => void save(event, lot)}>
        <label>購入時の正味量（g）<input type="number" name="grams" min="0.25" max="1000000" step=".25" required defaultValue={lot.purchase?.grams} /></label>
        <label>実際に支払った商品代（税込円）<input type="number" name="spent" min="0" max="1000000" step="1" defaultValue={lot.purchase?.spent ?? ''} /></label>
        <label>購入先<select name="store" defaultValue={lot.purchase?.storeId ?? ''}>
          <option value="">未記録</option>
          {stores.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        {lot.purchase?.spent != null && <p>購入実績 {(lot.purchase.spent * 100 / lot.purchase.grams).toLocaleString('ja-JP', { maximumFractionDigits: 1 })} 円／100 g</p>}
        <button type="submit">購入実績を保存</button>
      </form>
    </details>)}
  </section>

  function save(event: FormEvent<HTMLFormElement>, original: Lot) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const spent = String(fields.get('spent') ?? '')
    return commit((latest) => {
      const current = latest.lots.find((lot) => lot.id === original.id)
      if (!current || JSON.stringify(original.purchase) !== JSON.stringify(current.purchase)) {
        throw new Error('購入実績が更新されました。最新の内容を確認してください。')
      }
      const decoded = lotSchema.safeParse({
        ...current, purchase: { grams: Number(fields.get('grams')), spent: spent ? Number(spent) : null, storeId: fields.get('store') || null },
      })
      if (!decoded.success) throw new Error('購入量・税込金額・購入先を確認してください。')
      return { state: { ...latest, lots: latest.lots.map((lot) => lot.id === original.id ? decoded.data : lot) },
        message: '購入実績を保存しました。' }
    })
  }
}
