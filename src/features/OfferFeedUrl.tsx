import { useEffect, useRef, useState } from 'react'
import { fetchOfferFeed } from '../domain/offerFeedUrl'

export function OfferFeedUrl({ onText, onDraftChange, onLoadingChange }: { onText: (text: string) => boolean; onDraftChange: (dirty: boolean) => void; onLoadingChange: (loading: boolean) => void }) {
  const [url, setUrl] = useState('')
  const [allowed, setAllowed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [loadedUrl,setLoadedUrl]=useState('')
  const dirty=busy||Boolean(url.trim()&&url!==loadedUrl)
  useEffect(()=>{onDraftChange(dirty)},[dirty,onDraftChange])
  useEffect(()=>()=>onDraftChange(false),[onDraftChange])
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => { controller.current?.abort(); controller.current = null; onLoadingChange(false) }, [onLoadingChange])

  async function load() {
    if (!allowed || !url.trim() || controller.current) return
    const task = new AbortController()
    controller.current = task
    setBusy(true); onLoadingChange(true); setIssue('')
    try {
      const text = await fetchOfferFeed(url, task.signal)
      if (!task.signal.aborted) {
        const applied=onText(text)
        if(applied)setLoadedUrl(url)
        setIssue(applied
          ? '取得しました。内容を確認してから登録してください。'
          : '入力済みのJSONを残しました。取得結果は反映していません。')
      }
    } catch (error) {
      if (!task.signal.aborted) setIssue(error instanceof Error ? error.message : '取得できませんでした。')
    } finally {
      if (controller.current === task) {
        controller.current = null
        setBusy(false); onLoadingChange(false)
      }
    }
  }

  return <details>
    <summary>利用許可のある公開JSONフィードから直接取得</summary>
    <p>公開APIなど、提供元がこの用途での取得を許可したJSON専用です。通常のチラシ閲覧ページ、認証が必要なAPI、トクバイ等の非公開APIには対応しません。</p>
    <label>公開JSONフィードURL<input type="url" value={url} disabled={busy} maxLength={2048} onChange={e => { setUrl(e.currentTarget.value); setAllowed(false); setIssue('') }} /></label>
    <label className="check"><input type="checkbox" checked={allowed} disabled={busy} onChange={e => setAllowed(e.currentTarget.checked)} />取得・個人アプリへの取込が提供元から許可されていることを確認した</label>
    <button type="button" disabled={busy || !allowed || !url.trim()} onClick={() => void load()}>JSONを取得して入力欄へ反映</button>
    {busy && <button type="button" onClick={() => { controller.current?.abort(); setIssue('取得を中止しました。') }}>中止</button>}
    {issue && <p role="status">{issue}</p>}
    <p>取得先に通常の接続情報が伝わりますが、献立・在庫・認証情報は送信しません。通信制限や形式が合わない場合は手入力を利用できます。URLは保存せず、自動巡回も行いません。</p>
  </details>
}
