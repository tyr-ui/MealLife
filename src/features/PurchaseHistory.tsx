import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { parseReceiptText, type ReceiptCandidate } from '../domain/receiptText'
import { foods } from '../domain/catalog'
import { receiptFood, uniqueReceiptMatches } from '../domain/receiptFoodMatch'
import { purchaseDate, weeklyPurchaseHistory } from '../domain/purchaseHistory'
import { lotSchema, type Lot } from '../domain/state'
import type { ScreenProps } from './context'
import { ReceiptStockImport } from './ReceiptStockImport'
import { ReceiptImageOcr } from './ReceiptImageOcr'
import { BudgetReceiptHandoff } from './BudgetReceiptHandoff'

export function PurchaseHistory({ state, week, commit, onDraftChange }: Pick<ScreenProps, 'state' | 'week' | 'commit'> & {onDraftChange:(key:string,dirty:boolean)=>void}) {
  const [savingPurchase, setSavingPurchase] = useState(false)
  const pendingPurchase = useRef(false)
  const [ocrText, setOcrText] = useState('')
  const [imageDirty, setImageDirty] = useState(false)
  const [imageReset, setImageReset] = useState(0)
  const ocrTextRef = useRef('')
  const textInput = useRef<HTMLTextAreaElement>(null)
  function replaceOcrText(text: string) {
    ocrTextRef.current = text
    setOcrText(text)
  }
  const [analysedText, setAnalysedText] = useState('')
  const [candidates, setCandidates] = useState<ReceiptCandidate[]>([])
  const [newPurchaseDraftLines, setNewPurchaseDraftLines] = useState<ReadonlySet<number>>(() => new Set())
  function markNewPurchaseDraft(line: number, dirty: boolean) {
    setNewPurchaseDraftLines(old => {
      if (old.has(line) === dirty) return old
      const next = new Set(old)
      if (dirty) next.add(line)
      else next.delete(line)
      return next
    })
  }
  const [ocrIssue, setOcrIssue] = useState('')
  const [drafts, setDrafts] = useState<Record<string, { amount: string; line?: number }>>({})
  const [editedForms,setEditedForms]=useState<string[]>([])
  const [baselines,setBaselines]=useState<Record<string,Lot>>({})
  const [saveIssues,setSaveIssues]=useState<ReadonlySet<string>>(()=>new Set())
  function markSaveIssue(id:string,failed:boolean){
    setSaveIssues(old=>{
      if(old.has(id)===failed)return old
      const next=new Set(old)
      if(failed)next.add(id)
      else next.delete(id)
      return next
    })
  }
  function remember(lot:Lot){
    setBaselines(old=>old[lot.id]?old:{...old,[lot.id]:lot})
  }
  function forget(id:string){
    setBaselines(old=>{const next={...old};delete next[id];return next})
  }
  function markEdited(lot:Lot){
    remember(lot)
    setEditedForms(old=>old.includes(lot.id)?old:[...old,lot.id])
  }
  const hasReceiptAmountDrafts = Object.values(drafts).some(draft => draft.line !== undefined)
  function clearReceiptAmountDrafts(){
    // The OCR controls own only the prices associated with a candidate line.
    // Keep independent prices and their original snapshots for conflict checks.
    setDrafts(old=>Object.fromEntries(Object.entries(old).filter(([,draft])=>draft.line===undefined)))
    setBaselines(old=>Object.fromEntries(Object.entries(old).filter(([id])=>editedForms.includes(id)||(drafts[id]&&drafts[id].line===undefined))))
  }
  function reloadPurchase(id:string){
    if(!window.confirm('未保存の購入実績を破棄して最新の内容を読み込みますか？'))return
    setEditedForms(old=>old.filter(value=>value!==id))
    setDrafts(old=>{const next={...old};delete next[id];return next})
    forget(id)
    markSaveIssue(id,false)
  }
  const draftKey=week+':purchase-history'
  const dirty=Boolean(imageDirty||ocrText.trim()||candidates.length||Object.keys(drafts).length||editedForms.length)
  useEffect(()=>{onDraftChange(draftKey,dirty)},[draftKey,dirty,onDraftChange])
  useEffect(()=>()=>onDraftChange(draftKey,false),[draftKey,onDraftChange])
  function clearOcr() {
    if ((imageDirty || ocrText.trim() || analysedText || candidates.length || hasReceiptAmountDrafts) &&
        !window.confirm('認識内容とレシートから反映した未保存の金額を消去しますか？'+(newPurchaseDraftLines.size?' 新規購入の未保存入力（食材・数量・金額・選択状態）も消去します。':''))) return
    setImageReset(n=>n+1); setImageDirty(false)
    replaceOcrText(''); setAnalysedText(''); setCandidates([]); setNewPurchaseDraftLines(new Set()); setOcrIssue(''); clearReceiptAmountDrafts()
  }
  function analyse() {
    if (!ocrText.trim() || ocrText === analysedText) return
    setOcrIssue('')
    try {
      const parsed = parseReceiptText(ocrText)
      if (!parsed.length) {
        setOcrIssue('商品名と金額が同じ行にある候補がありません。認識テキストと現在の候補・金額入力は保持しました。')
        return
      }
      if ((candidates.length || hasReceiptAmountDrafts) &&
          !window.confirm('現在の認識候補とレシートから反映した未保存の金額を破棄し、新しい候補に置き換えますか？'+(newPurchaseDraftLines.size?' 新規購入の未保存入力（食材・数量・金額・選択状態）も消去します。':''))) return
      setCandidates(parsed)
      setNewPurchaseDraftLines(new Set())
      clearReceiptAmountDrafts()
      setAnalysedText(ocrText)
      replaceOcrText('')
    } catch (error) { setOcrIssue(error instanceof Error ? error.message : '認識テキストを確認してください。') }
  }
  const { records, spent, missingAmountCount } = useMemo(() => weeklyPurchaseHistory(state.lots, week), [state.lots, week])
  // Reuse matching until the analysed receipt or saved purchases change.
  // Draft reservations remain a separate, up-to-date eligibility check.
  const receiptMatches = useMemo(() => uniqueReceiptMatches(candidates, records.map(lot => ({
    id: lot.id, foodId: lot.foodId, missingAmount: lot.purchase?.spent == null,
  }))), [candidates, records])
  const reservedLines = useMemo(() => new Set(Object.values(drafts).flatMap(d => d.line === undefined ? [] : [d.line])), [drafts])
  const suggestions = receiptMatches.filter(({ targetId, candidate }) =>
    !newPurchaseDraftLines.has(candidate.line) && !drafts[targetId] && !reservedLines.has(candidate.line))

  function fillSuggestions() {
    for(const {targetId} of suggestions){
      const lot=records.find(row=>row.id===targetId)
      if(lot)remember(lot)
    }
    setDrafts(old => {
      const next = { ...old }
      for (const { targetId, candidate } of suggestions) {
        if (!next[targetId] && !Object.values(next).some(d => d.line === candidate.line)) {
          next[targetId] = { amount: String(candidate.amount), line: candidate.line }
        }
      }
      return next
    })
  }
  const stores = state.stores ?? []
  return <section className="panel">
    <h2>週の購入履歴</h2>
    <p>入力済みの食材支出 {spent.toLocaleString('ja-JP')}円 ／ 金額未入力 {missingAmountCount}件</p>
    {savingPurchase && <p role="status">購入実績を保存中です。</p>}
    <div inert={savingPurchase} aria-busy={savingPurchase}>
    <details>
      <summary>レシートの認識テキストから金額を入力</summary>
      <p>iPhoneの写真・カメラのテキスト認識表示で、商品名と金額をコピーして貼り付けます。画像の直接認識も試験利用できます。写真・元テキストは保存・外部送信しません。</p>
      <p><a href="https://support.apple.com/ja-jp/120004" target="_blank" rel="noreferrer">Apple公式の操作方法</a></p>
      <ReceiptImageOcr key={imageReset} currentText={ocrText} onDraftChange={setImageDirty} focusText={() => textInput.current?.focus()} getCurrentText={() => ocrTextRef.current} onText={text => { replaceOcrText(text); setOcrIssue('') }} />
      <label>商品名と金額の認識テキスト<textarea ref={textInput} rows={5} maxLength={20000} value={ocrText} onChange={e => replaceOcrText(e.currentTarget.value)} placeholder={'鶏むね肉 298\n豆腐 98円'} /></label>
      <button type="button" disabled={!ocrText.trim() || ocrText === analysedText} onClick={analyse}>金額候補を抽出</button>
      {!ocrText && analysedText && <button type="button" onClick={()=>{replaceOcrText(analysedText);setOcrIssue('')}}>抽出した文字を修正</button>}
      {ocrText !== '' && ocrText === analysedText && <p className="muted">認識テキストを修正すると、もう一度抽出できます。</p>}
      <button type="button" onClick={clearOcr}>認識内容・レシートから反映した金額を消去</button>
      {ocrIssue && <p role="alert">{ocrIssue}</p>}
      {candidates.length > 0 && <><p>{candidates.length}件の候補。税抜・税込、値引き、数量は自動判定しません。食材の一致は候補にすぎません。元のレシートを見て確認してください。</p>
        <ul>{candidates.map(c => {
          const food = receiptFood(c.name)
          return <li key={c.line}>{c.name} ／ {c.amount.toLocaleString('ja-JP')}円（候補）／ {food ? foods[food].name + 'と一致候補' : '食材未照合'}</li>
        })}</ul>
        <button type="button" disabled={!suggestions.length} onClick={fillSuggestions}>一意に一致した{suggestions.length}件の金額を入力欄に反映</button>
        {newPurchaseDraftLines.size > 0 && <p className="muted">新規登録の入力中は、その候補を既存の購入履歴に使えません。切り替えるには該当行の新規登録入力を取り消してください。</p>}
        <p>同じ食材が複数ある場合や金額登録済みの場合は自動入力しません。反映しても保存されません。</p>
        <p>既存購入は下の購入履歴で修正・保存し、今日の未登録購入は次の一括登録を使えます。</p>
        <ReceiptStockImport key={week + ':' + analysedText} state={state} commit={commit} candidates={candidates} reservedLines={reservedLines} draftLines={newPurchaseDraftLines} onDraftLineChange={markNewPurchaseDraft} onSaved={lines => {
          setCandidates(old => old.filter(c => !lines.includes(c.line)))
          for (const line of lines) markNewPurchaseDraft(line, false)
        }} />
      </>}
    </details>
    <BudgetReceiptHandoff key={week} state={state} records={records} week={week} onDraftChange={onDraftChange} />
    {records.length === 0 && <p>この週の購入記録はありません。</p>}
    {records.map((lot) => {
      const original=baselines[lot.id]??lot
      const changed=JSON.stringify(original.purchase)!==JSON.stringify(lot.purchase)
      return <details key={lot.id}>
      <summary>{purchaseDate(lot)} {foods[lot.foodId].name}{lot.purchase?.spent != null ? ` ／ ${lot.purchase.spent}円` : ''}</summary>
      {changed&&<div role="alert"><p>共有データの購入実績が更新されました。未保存の入力を保持しています。現在の入力では保存できません。</p><button type="button" onClick={()=>reloadPurchase(lot.id)}>最新の購入実績を読み込む</button></div>}
      <form key={JSON.stringify(original.purchase)} className="stacked-form" onSubmit={(event) => {if(changed){event.preventDefault();return}void save(event, original)}}>
        <label>購入時の正味量（g）<input type="number" name="grams" onChange={()=>markEdited(lot)} min="0.25" max="1000000" step=".25" required defaultValue={original.purchase?.grams} /></label>
        {candidates.length > 0 && <label>認識した金額候補<select value={drafts[lot.id]?.line ?? ''} onChange={e => {
          const c = e.currentTarget.value===''?undefined:candidates.find(item => item.line === Number(e.currentTarget.value))
          if (c && newPurchaseDraftLines.has(c.line)) return
          const manual = drafts[lot.id]
          if (c && manual && manual.line === undefined && manual.amount !== String(c.amount) &&
              !window.confirm(`手入力した税込金額（${manual.amount === '' ? '空欄' : manual.amount + '円'}）を認識候補の${c.amount}円に置き換えますか？`)) return
          if(c)remember(lot)
          else if(!editedForms.includes(lot.id))forget(lot.id)
          setDrafts(old => {
            if (c) return { ...old, [lot.id]: { amount: String(c.amount), line: c.line } }
            const next = { ...old }; delete next[lot.id]; return next
          })
        }}>
          <option value="">選択しない</option>
          {candidates.map(c => <option key={c.line} value={c.line} disabled={newPurchaseDraftLines.has(c.line) || Object.entries(drafts).some(([id, draft]) => id !== lot.id && draft.line === c.line)}>{c.name} ／ {c.amount}円{receiptFood(c.name) === lot.foodId ? '（食材一致候補）' : ''}</option>)}
        </select></label>}
        <label>実際に支払った商品代（税込円）<input type="number" name="spent" min="0" max="1000000" step="1" value={drafts[lot.id]?.amount ?? original.purchase?.spent ?? ''} onChange={e => {
          const amount = e.currentTarget.value
          remember(lot)
          setDrafts(old => ({ ...old, [lot.id]: { ...old[lot.id], amount } }))
        }} /></label>
        {drafts[lot.id]?.line !== undefined && <p className="muted">認識候補です。税込の実支払額を確認・修正してから保存してください。</p>}
        <label>購入先<select name="store" onChange={()=>markEdited(lot)} defaultValue={original.purchase?.storeId ?? ''}>
          <option value="">未記録</option>
          {stores.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        {lot.purchase?.spent != null && <p>購入実績 {(lot.purchase.spent * 100 / lot.purchase.grams).toLocaleString('ja-JP', { maximumFractionDigits: 1 })} 円／100 g</p>}
        {!changed&&saveIssues.has(lot.id)&&<p role="alert" className="notice error">この購入実績を保存できませんでした。入力は残っています。もう一度保存してください。</p>}
        <button type="submit" disabled={changed}>購入実績を保存</button>
      </form>
    </details>})}
    </div>
  </section>

  async function save(event: FormEvent<HTMLFormElement>, original: Lot) {
    event.preventDefault()
    if (pendingPurchase.current) return
    const fields = new FormData(event.currentTarget)
    const used = drafts[original.id]?.line
    pendingPurchase.current = true
    setSavingPurchase(true)
    try {
    const spent = String(fields.get('spent') ?? '')
    markSaveIssue(original.id,false)
    const saved = await commit((latest) => {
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
    if (!saved) {markSaveIssue(original.id,true);return}
    setEditedForms(old=>old.filter(id=>id!==original.id))
    forget(original.id)
    if (used !== undefined) setCandidates(old => old.filter(c => c.line !== used))
    setDrafts(old => { const next = { ...old }; delete next[original.id]; return next })
    } finally { pendingPurchase.current = false; setSavingPurchase(false) }
  }
}
