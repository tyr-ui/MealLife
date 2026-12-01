import { useEffect, useRef, useState } from 'react'
import { activeEnergyDifference, parseHealthActivity, type HealthActivity } from '../domain/healthActivity'

export function HealthActivityImport({ today, onDate }: { today: string; onDate: (date: string) => void }) {
  const [text, setText] = useState('')
  const [row, setRow] = useState<HealthActivity | null>(null)
  const [usual, setUsual] = useState('')
  const [issue, setIssue] = useState('')
  const panel = useRef<HTMLDetailsElement>(null)
  const mounted = useRef(false)
  const pending = useRef(false)
  const [reading, setReading] = useState(false)
  useEffect(() => {
    mounted.current = true
    function openFromShortcut() {
      if (window.location.hash !== '#health-import' || !panel.current) return
      panel.current.open = true
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      panel.current.scrollIntoView({ block: 'start' })
    }
    openFromShortcut()
    window.addEventListener('hashchange', openFromShortcut)
    return () => { mounted.current = false; window.removeEventListener('hashchange', openFromShortcut) }
  }, [])
  function review(raw: string) {
    setIssue(''); setRow(null)
    try { setRow(parseHealthActivity(raw, today)); setText('') }
    catch (e) { setIssue(e instanceof Error ? e.message : '集計を確認してください。') }
  }
  async function readClipboard() {
    if (pending.current) return
    pending.current = true
    setReading(true); setIssue(''); setRow(null)
    try {
      if (!navigator.clipboard?.readText) throw Error('Clipboard API unavailable')
      const raw = await navigator.clipboard.readText()
      if (mounted.current) review(raw)
    } catch {
      if (mounted.current) setIssue('クリップボードを読み取れませんでした。下の入力欄へ手動でペーストしてください。')
    } finally {
      pending.current = false
      if (mounted.current) setReading(false)
    }
  }
  const difference = row ? activeEnergyDifference(row, usual) : null
  return <details ref={panel} id="health-import-panel">
    <summary>Appleヘルスケアの日別集計を参照</summary>
    <p>本人のデータだけを使用してください。ショートカット等で作った日別集計JSONを貼り付けます。PWAからヘルスケアへ直接アクセスする機能ではありません。</p>
    <p>形式例（架空）：<code>{JSON.stringify({ version: 1, date: today, steps: 8500, activeKcal: 420 })}</code>。不明な値は null、エネルギーは kcal。複数端末・データ源の重複を合算せず、ヘルスケア表示の集計値を確認してください。</p>
    <p><a href="https://support.apple.com/ja-jp/guide/shortcuts/-apd3c845e881/ios" target="_blank" rel="noreferrer">Appleのショートカット検索アクション</a></p>
    <p>ショートカットで集計をクリップボードにコピーしてから、下のボタンを押します。iPhoneの貼り付け確認が出た場合は許可してください。URLに健康情報を含めないでください。</p>
    <button type="button" disabled={reading} onClick={() => void readClipboard()}>クリップボードから活動データを確認</button>
    <label>日別活動集計JSON<textarea disabled={reading} rows={4} maxLength={4000} value={text} onChange={e => { setText(e.currentTarget.value); setRow(null); setIssue('') }} /></label>
    <button type="button" disabled={reading || !text.trim()} onClick={() => review(text)}>活動データを確認</button>
    {row && <>
      <p>{row.date}：歩数 {row.steps === null ? '不明' : row.steps.toLocaleString('ja-JP') + '歩'} ／ アクティブエネルギー {row.activeKcal === null ? '不明' : row.activeKcal + ' kcal'}</p>
      <label>普段のアクティブエネルギー（kcal・任意）<input type="number" min="0" max="20000" step="any" value={usual} onChange={e => setUsual(e.currentTarget.value)} /></label>
      {difference !== null && <p>普段との差：{difference > 0 ? '+' : ''}{difference} kcal（参考値）</p>}
      <p>消費量と追加摂取量は同じではありません。普段の活動は通常日の摂取目標に含まれている可能性があります。今日が途中の場合も比較に注意してください。追加目標は本人が決め、下の活動フォームから保存してください。</p>
      <button type="button" onClick={() => onDate(row.date)}>この日付を活動フォームで開く</button>
    </>}
    <button type="button" disabled={reading} onClick={() => { setText(''); setRow(null); setUsual(''); setIssue('') }}>取込データを消去</button>
    {issue && <p role="alert">{issue}</p>}
    <p className="muted">歩数・消費量・原文はこの画面の一時表示のみで保存・送信しません。活動フォームで保存する日別調整値は従来どおり本人の個人記録です。</p>
  </details>
}
