import { useRef, useState, type FormEvent } from 'react'
import { foodIds, foods, type FoodId } from '../domain/catalog'
import { receiptFood } from '../domain/receiptFoodMatch'
import type { ReceiptCandidate } from '../domain/receiptText'
import { addReceiptStock, purchaseDay, type ReceiptStockRow } from '../domain/receiptStock'
import type { ScreenProps } from './context'

type Props = Pick<ScreenProps, 'state' | 'commit'> & {
  candidates: ReceiptCandidate[]
  onSaved: (lines: number[]) => void
}

export function ReceiptStockImport({ candidates, state, commit, onSaved }: Props) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const writing = useRef(false)
  const today = purchaseDay(new Date().toISOString())
  const existing = new Set(state.lots.filter(lot => lot.source === 'purchase' && purchaseDay(lot.at) === today).map(lot => lot.foodId))
  const stores = state.stores ?? []

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writing.current) return
    setIssue('')
    const fields = new FormData(event.currentTarget)
    const selected = candidates.filter(c => fields.has('include-' + c.line))
    if (!selected.length || selected.length > 50 || !fields.has('reviewed')) {
      setIssue('登録対象1〜50件と確認欄を選択してください。')
      return
    }
    const rows: ReceiptStockRow[] = selected.map(c => ({
      id: crypto.randomUUID(),
      foodId: String(fields.get('food-' + c.line) ?? '') as FoodId | '',
      grams: String(fields.get('grams-' + c.line) ?? ''),
      spent: String(fields.get('spent-' + c.line) ?? ''),
    }))
    const store = String(fields.get('store') || '') || null
    const at = new Date().toISOString()
    if (purchaseDay(at) !== today) {
      setIssue('日付が変わりました。画面を再表示してください。')
      return
    }
    writing.current = true
    setBusy(true)
    try {
      const saved = await commit(latest => ({
        state: addReceiptStock(latest, rows, store, at),
        message: '購入履歴と在庫を一括登録しました。',
      }))
      if (saved) onSaved(selected.map(c => c.line))
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  return <details>
    <summary>レシートから今日の新規購入・在庫をまとめて登録</summary>
    <p>今日買った未登録の食材だけが対象です。すでに今日の購入履歴にある食材は既存履歴で確認してください。同じ食材の追加購入もこの機能では登録できません。</p>
    <p>レシートの金額は候補です。税込の実支払額と可食部の正味量を確認してください。期限・保存場所は登録後に冷蔵庫で確認してください。</p>
    <form className="stacked-form" onSubmit={event => void save(event)}>
      <fieldset disabled={busy}>
        <legend>新規購入の確認（{today}）</legend>
        <label>購入先<select name="store"><option value="">未記録</option>{stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {candidates.map(c => {
          const matched = receiptFood(c.name)
          return <fieldset key={c.line}>
            <legend>{c.name}（{c.amount}円の候補）</legend>
            <label className="check"><input type="checkbox" name={'include-' + c.line} />この行を新規登録する</label>
            <label>食材<select name={'food-' + c.line} defaultValue={matched}>
              <option value="">選択してください</option>
              {foodIds().map(id => <option key={id} value={id}>{foods[id].name}{existing.has(id) ? '（今日の購入履歴あり）' : ''}</option>)}
            </select></label>
            <label>可食部の正味量（g）<input type="number" name={'grams-' + c.line} min="0.25" max="1000000" step="0.25" /></label>
            <label>実支払額（税込円）<input type="number" name={'spent-' + c.line} min="0" max="1000000" step="1" defaultValue={c.amount} /></label>
          </fieldset>
        })}
        <label className="check"><input type="checkbox" name="reviewed" />選択した全行は今日の未登録購入で、食材・正味量・税込金額を確認した</label>
        <button type="submit">確認済みの購入と在庫を登録</button>
      </fieldset>
    </form>
    {issue && <p role="alert">{issue}</p>}
  </details>
}
