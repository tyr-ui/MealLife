import { useEffect, useState } from 'react'
import { offerTextToJson } from '../domain/offerText'

type Props = { storeId: string; today: string; onText: (text: string) => boolean; onDraftChange: (dirty: boolean) => void }

export function OfferTextImport({ storeId, today, onText, onDraftChange }: Props) {
  const [raw, setRaw] = useState('')
  const [initialUntil] = useState(today)
  const [until, setUntil] = useState(today)
  const [source, setSource] = useState('')
  const [issue, setIssue] = useState('')
  const [allowed, setAllowed] = useState(false)
  const [converted,setConverted]=useState('')
  const signature=JSON.stringify([raw,until,source])
  const dirty=Boolean(raw.trim()||source.trim()||until!==initialUntil)&&signature!==converted
  useEffect(()=>{onDraftChange(dirty)},[dirty,onDraftChange])
  useEffect(()=>()=>onDraftChange(false),[onDraftChange])
  return <details>
    <summary>メール・公式ページの商品情報をテキストで取り込む</summary>
    <p>利用許可のある情報をコピーし、1商品1行の形式に整えてください。メールやサイトに自動接続する機能ではありません。</p>
    <p>形式例（架空）：鶏ムネ 300g 税込298円。販売単位の可食部重量と税込総額が明確な商品だけを対象とします。</p>
    <label>商品情報<textarea aria-label="商品情報" rows={5} maxLength={10000} value={raw} onChange={e => { setRaw(e.currentTarget.value); setIssue('') }} /></label>
    <label>共通の販売期限<input type="date" min={today} value={until} onChange={e => setUntil(e.currentTarget.value)} /></label>
    <label>共通の出典URL<input type="url" maxLength={2048} value={source} onChange={e => setSource(e.currentTarget.value)} /></label>
    <label className="check"><input type="checkbox" checked={allowed} onChange={e => setAllowed(e.currentTarget.checked)} />利用許可・販売店・販売単位・販売条件を確認した</label>
    <button type="button" disabled={!storeId || !raw.trim() || !until || !source.trim() || !allowed} onClick={() => {
      try {
        const text = offerTextToJson(raw, storeId, today, until, source)
        const applied=onText(text)
        if(applied)setConverted(signature)
        setIssue(applied
          ? 'JSON入力欄へ反映しました。取込内容を確認してください。'
          : '入力済みのJSONを残しました。変換結果は反映していません。')
      } catch (e) {
        setIssue(e instanceof Error ? e.message : '変換に失敗しました。')
      }
    }}>価格データへ変換</button>
    {issue && <p role="status">{issue}</p>}
  </details>
}
