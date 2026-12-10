import { useEffect, useRef, useState } from 'react'
import { imageWithKnownType, hasReceiptCandidates, receiptImageAccept, recognizeReceiptImage } from '../domain/receiptImageOcr'

export function ReceiptImageOcr({ currentText, getCurrentText, onText, onDraftChange, focusText }: { currentText: string; getCurrentText: () => string; onText: (text: string) => void; onDraftChange: (dirty: boolean) => void; focusText: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const selection = useRef<AbortController | null>(null)
  const [issue, setIssue] = useState('')
  const [recognizedText, setRecognizedText] = useState<string | null>(null)
  const canReview = !busy && !checking && recognizedText !== null && recognizedText === currentText
  const controller = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => () => { controller.current?.abort(); selection.current?.abort() }, [])
  useEffect(() => { onDraftChange(Boolean(file || busy || checking)) }, [file, busy, checking, onDraftChange])

  async function chooseImage(selected: File) {
    if (controller.current || selection.current) return
    const task = new AbortController()
    selection.current = task
    setChecking(true); setIssue(''); setRecognizedText(null)
    try {
      await imageWithKnownType(selected, task.signal)
      if (task.signal.aborted) return
      if (file && !window.confirm('選択中の画像を破棄して、新しい画像に置き換えますか？')) {
        if (input.current) input.current.value = ''
        return
      }
      setFile(selected)
    } catch (error) {
      if (!task.signal.aborted) {
        if (input.current) input.current.value = ''
        setIssue((error instanceof Error ? error.message : '画像を確認してください。') + (file ? ' 以前の画像は保持しました。' : ''))
      }
    } finally {
      if (selection.current === task && !task.signal.aborted) { selection.current = null; setChecking(false) }
    }
  }

  async function recognize() {
    if (!file || controller.current || selection.current) return
    const originalText = getCurrentText()
    if (originalText.trim() && !window.confirm('商品名と金額の候補が見つかった場合、入力済みの認識テキストを画像の読み取り結果に置き換えますか？')) return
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
        const hasCandidates = hasReceiptCandidates(text)
        if (!hasCandidates && originalText.trim()) {
          setIssue('商品名と金額の候補を特定できなかったため、入力済みのテキストを保持しました。画像を再読込するか、入力を確認してください。')
          return
        }
        onText(text)
        if (hasCandidates) {
          setRecognizedText(text)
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
    <label>レシート画像<input ref={input} type="file" accept={receiptImageAccept} disabled={busy || checking} onChange={e => {
      const selected = e.currentTarget.files?.[0]
      if (selected) void chooseImage(selected)
    }} /></label>
    {file && <p className="muted">読み取り対象の画像：{file.name}</p>}
    {checking && <p role="status">画像の形式を確認中…</p>}
    <button type="button" disabled={!file || busy || checking} onClick={() => void recognize()}>画像の文字を読み取る</button>
    {file && !busy && !checking && <button type="button" onClick={() => { setFile(null); setIssue(''); if(input.current)input.current.value='' }}>画像の選択を解除</button>}
    {busy && <><p role="status">文字認識中。端末や通信状況によって時間がかかります。</p><button type="button" onClick={() => { controller.current?.abort(); setIssue('読み取りを中止しました。') }}>中止</button></>}
    {canReview && <>
      <p role="status" className="notice success">読み取りが完了しました。商品名と金額を確認してください。</p>
      <button type="button" onClick={focusText}>読み取った文字を確認する</button>
    </>}
    {issue && <p role="alert">{issue}</p>}
    {issue && !busy && !checking && <button type="button" onClick={focusText}>文字の貼り付け欄へ移動</button>}
    <p>認識後は下のテキストを確認・修正してから候補抽出してください。HEICや読み取り失敗時は従来のテキスト貼り付けを利用できます。</p>
  </details>
}
