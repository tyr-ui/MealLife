import { useEffect, useRef, useState } from 'react'
import { checkReceiptImage, hasReceiptCandidates, receiptImageAccept, recognizeReceiptImage } from '../domain/receiptImageOcr'

export function ReceiptImageOcr({ getCurrentText, onText, onDraftChange }: { getCurrentText: () => string; onText: (text: string) => void; onDraftChange: (dirty: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const controller = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => { onDraftChange(Boolean(file || busy)) }, [file, busy, onDraftChange])

  async function recognize() {
    if (!file || controller.current) return
    const originalText = getCurrentText()
    if (originalText.trim() && !window.confirm('入力済みの認識テキストを新しい画像の読み取り結果に置き換えますか？')) return
    const task = new AbortController()
    controller.current = task
    setBusy(true); setIssue('')
    try {
      const text = await recognizeReceiptImage(file, task.signal)
      if (!task.signal.aborted) {
        if (getCurrentText() !== originalText) {
          setIssue('読み取り中にテキストが変更されたため、入力を保持しました。画像から置き換える場合は、もう一度読み取ってください。')
          return
        }
        onText(text)
        if (hasReceiptCandidates(text)) {
          setFile(null)
          if (input.current) input.current.value = ''
        } else {
          setIssue('商品名と金額の候補を特定できませんでした。認識テキストを保持しました。同じ画像をもう一度読み取るか、テキストを修正してください。')
        }
      }
    } catch (error) {
      if (!task.signal.aborted) setIssue(error instanceof Error ? error.message : '画像を読み取れませんでした。')
    } finally {
      if (controller.current === task) {
        controller.current = null
        setBusy(false)
      }
    }
  }

  return <details>
    <summary>レシート画像を端末内で読み取る（試験機能）</summary>
    <p>JPEG・PNG・WebP、12MB以下。日本語の文字認識を端末内で行います。初回は同じ配信元からOCR資材を取得するため通信が必要です。画像・認識原文を外部サービスへ送信しません。</p>
    <label>レシート画像<input ref={input} type="file" accept={receiptImageAccept} disabled={busy} onChange={e => {
      setIssue(''); setFile(null)
      const selected = e.currentTarget.files?.[0]
      if (!selected) return
      try { checkReceiptImage(selected); setFile(selected) }
      catch (error) { setIssue(error instanceof Error ? error.message : '画像を確認してください。'); e.currentTarget.value = '' }
    }} /></label>
    <button type="button" disabled={!file || busy} onClick={() => void recognize()}>画像の文字を読み取る</button>
    {file && !busy && <button type="button" onClick={() => { setFile(null); setIssue(''); if(input.current)input.current.value='' }}>画像の選択を解除</button>}
    {busy && <><p role="status">文字認識中。端末や通信状況によって時間がかかります。</p><button type="button" onClick={() => { controller.current?.abort(); setIssue('読み取りを中止しました。') }}>中止</button></>}
    {issue && <p role="alert">{issue}</p>}
    <p>認識後は下のテキストを確認・修正してから候補抽出してください。HEICや読み取り失敗時は従来のテキスト貼り付けを利用できます。</p>
  </details>
}
