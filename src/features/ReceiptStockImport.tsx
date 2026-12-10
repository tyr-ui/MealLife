import { useEffect, useRef, useState, type FormEvent } from 'react'
import { foodIds, foods, type FoodId } from '../domain/catalog'
import { receiptFood } from '../domain/receiptFoodMatch'
import type { ReceiptCandidate } from '../domain/receiptText'
import { addReceiptStock, duplicateReceiptFoodIssue, purchaseDay, type ReceiptStockRow } from '../domain/receiptStock'
import type { ScreenProps } from './context'

type Props = Pick<ScreenProps, 'state' | 'commit'> & {
  candidates: ReceiptCandidate[]
  reservedLines: ReadonlySet<number>
  draftLines: ReadonlySet<number>
  onDraftLineChange: (line: number, dirty: boolean) => void
  onSaved: (lines: number[]) => void
}

export function ReceiptStockImport({ candidates, reservedLines, state, commit, draftLines, onDraftLineChange, onSaved }: Props) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const writing = useRef(false)
  const [reviewedOn, setReviewedOn] = useState<string | null>(null)
  const available = candidates.filter(c => !reservedLines.has(c.line))
  const availableSignature = available.map(c => c.line).join(',')
  useEffect(() => { setReviewedOn(null) }, [availableSignature])
  const today = purchaseDay(new Date().toISOString())
  const reviewExpired = reviewedOn !== null && reviewedOn !== today
  const dateNotice = (confirmed: string, current: string) =>
    `確認日（${confirmed}）から日付が変わりました。入力は保持しています。${current}に購入した品目だけを選び、もう一度確認してください。`
  const existing = new Set(state.lots.filter(lot => lot.source === 'purchase' && purchaseDay(lot.at) === today).map(lot => lot.foodId))
  const stores = state.stores ?? []

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writing.current) return
    setIssue('')
    const form = event.currentTarget
    const at = new Date().toISOString()
    const saveDay = purchaseDay(at)
    if (reviewedOn && reviewedOn !== saveDay) {
      setIssue(dateNotice(reviewedOn, saveDay))
      return
    }
    const fields = new FormData(form)
    const selected = available.filter(c => fields.has('include-' + c.line))
    if (!selected.length || selected.length > 50 || reviewedOn !== saveDay || !fields.has('reviewed')) {
      setIssue('登録対象1〜50件と確認欄を選択してください。')
      return
    }
    // Unselected rows may be unfinished or invalid. Only validate fields that
    // are going to be registered; the domain still validates every saved row.
    for (const c of selected) {
      for (const name of ['food-', 'grams-', 'spent-']) {
        const field = form.elements.namedItem(name + c.line)
        if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement) || !field.value.trim()) {
          setIssue('選択した商品の食材・正味量・税込金額を入力してください。')
          if (field instanceof HTMLElement) field.focus()
          return
        }
        if (!field.reportValidity()) {
          setIssue('選択した商品の正味量・税込金額を確認してください。')
          return
        }
      }
    }
    // Give a specific, local explanation before attempting a write. The
    // domain still repeats the check against the authoritative latest state.
    for (const c of selected) {
      const foodId = String(fields.get('food-' + c.line) ?? '') as FoodId
      if (existing.has(foodId)) {
        setIssue(foods[foodId].name + 'は今日の購入履歴にあります。この行の選択を外し、既存の購入履歴を確認してください。')
        form.querySelector<HTMLInputElement>(`[name="include-${c.line}"]`)?.focus()
        return
      }
    }
    const rows: ReceiptStockRow[] = selected.map(c => ({
      id: crypto.randomUUID(),
      foodId: String(fields.get('food-' + c.line) ?? '') as FoodId | '',
      grams: String(fields.get('grams-' + c.line) ?? ''),
      spent: String(fields.get('spent-' + c.line) ?? ''),
    }))
    const duplicateIssue = duplicateReceiptFoodIssue(rows)
    if (duplicateIssue) { setIssue(duplicateIssue); return }
    const store = String(fields.get('store') || '') || null
    writing.current = true
    setBusy(true)
    try {
      const saved = await commit(latest => {
        const currentDay = purchaseDay(new Date().toISOString())
        if (currentDay !== saveDay) throw Error(dateNotice(saveDay, currentDay))
        return {
          state: addReceiptStock(latest, rows, store, at),
          message: '購入履歴と在庫を一括登録しました。',
        }
      })
      if (saved) { setReviewedOn(null); onSaved(selected.map(c => c.line)) }
      else setIssue('一括登録を確認できませんでした。入力は保持しています。購入履歴と画面上部のエラーを確認してから、必要なら再試行してください。')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  return <details>
    <summary>レシートから今日の新規購入・在庫をまとめて登録</summary>
    <p>今日買った未登録の食材だけが対象です。すでに今日の購入履歴にある食材は既存履歴で確認してください。同じ食材の追加購入もこの機能では登録できません。</p>
    <p>レシートの金額は候補です。税込の実支払額と可食部の正味量を確認してください。期限・保存場所は登録後に冷蔵庫で確認してください。</p>
    <form className="stacked-form" noValidate onChange={event => {
      if (event.target instanceof HTMLInputElement && event.target.name === 'reviewed') return
      setReviewedOn(null)
    }} onSubmit={event => void save(event)}>
      <fieldset disabled={busy}>
        <legend>新規購入の確認（{today}）</legend>
        <label>購入先<select name="store"><option value="">未記録</option>{stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {!available.length && <p>すべての候補は既存購入の金額入力に使用中です。</p>}
        {candidates.map(c => {
          const matched = receiptFood(c.name)
          const reserved = reservedLines.has(c.line)
          function rowFields(row: HTMLFieldSetElement) {
            return {
              include: row.querySelector<HTMLInputElement>(`[name="include-${c.line}"]`)!,
              food: row.querySelector<HTMLSelectElement>(`[name="food-${c.line}"]`)!,
              grams: row.querySelector<HTMLInputElement>(`[name="grams-${c.line}"]`)!,
              spent: row.querySelector<HTMLInputElement>(`[name="spent-${c.line}"]`)!,
            }
          }
          return <fieldset key={c.line} disabled={reserved} style={reserved ? { display: 'none' } : undefined}
            onChange={event => {
              const { include, food, grams, spent } = rowFields(event.currentTarget)
              onDraftLineChange(c.line, include.checked || food.value !== matched || Boolean(grams.value) || grams.validity.badInput || spent.value !== String(c.amount))
            }}>
            <legend>{c.name}（{c.amount}円の候補）</legend>
            <label className="check"><input type="checkbox" name={'include-' + c.line} />この行を新規登録する</label>
            <label>食材<select name={'food-' + c.line} defaultValue={matched}>
              <option value="">選択してください</option>
              {foodIds().map(id => <option key={id} value={id}>{foods[id].name}{existing.has(id) ? '（今日の購入履歴あり）' : ''}</option>)}
            </select></label>
            <label>可食部の正味量（g）<input type="number" name={'grams-' + c.line} min="0.25" max="1000000" step="0.25" /></label>
            <label>実支払額（税込円）<input type="number" name={'spent-' + c.line} min="0" max="1000000" step="1" defaultValue={c.amount} /></label>
            {draftLines.has(c.line) && <button type="button" onClick={event => {
              const row = event.currentTarget.closest('fieldset')
              if (!row) return
              const { include, food, grams, spent } = rowFields(row)
              include.checked = false
              food.value = matched
              grams.value = ''
              spent.value = String(c.amount)
              setReviewedOn(null)
              include.focus()
              onDraftLineChange(c.line, false)
            }}>この行の新規登録入力を取り消す</button>}
          </fieldset>
        })}
        {reviewExpired && <p role="status" className="notice">{dateNotice(reviewedOn, today)}</p>}
        <label className="check"><input type="checkbox" name="reviewed" checked={reviewedOn === today} onChange={e => {
          setIssue('')
          setReviewedOn(e.currentTarget.checked ? today : null)
        }} disabled={!available.length} />選択した全行は今日の未登録購入で、食材・正味量・税込金額を確認した</label>
        {issue && !reviewExpired && <p role="alert">{issue}</p>}
        <button type="submit" disabled={!available.length || reviewExpired}>確認済みの購入と在庫を登録</button>
      </fieldset>
    </form>
  </details>
}
