import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { activeEnergyDifference, parseHealthActivity, type HealthActivity } from '../domain/healthActivity'
import { activityEnergyScenario, scenarioRates, type ScenarioRate } from '../domain/activityEnergyScenario'
import { targetText, type Target } from '../domain/targets'
import { goalLabels, type Wellness } from '../domain/wellness'

export function HealthActivityImport({ today, onDate, target, goal, onScenario, onDraftChange }: { today: string; onDate: (date: string) => void; target: Target | undefined; goal: Wellness['goal']; onScenario: (date: string, extra: number) => void; onDraftChange: (dirty: boolean) => void }) {
  const [text, setText] = useState('')
  const [row, setRow] = useState<HealthActivity | null>(null)
  const [usual, setUsual] = useState('')
  const [issue, setIssue] = useState('')
  const [complete, setComplete] = useState(false)
  const [rate, setRate] = useState<ScenarioRate>(0)
  const panel = useRef<HTMLDetailsElement>(null)
  const mounted = useRef(false)
  const pending = useRef(false)
  const readEpoch = useRef(0)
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
    return () => { mounted.current = false; readEpoch.current += 1; pending.current = false; window.removeEventListener('hashchange', openFromShortcut) }
  }, [])
  function review(raw: string) {
    setIssue('')
    try {
      const next = parseHealthActivity(raw, today)
      setRow(next); setText(''); setComplete(false); setRate(0)
    }
    catch (e) { setIssue(e instanceof Error ? e.message : '集計を確認してください。') }
  }
  async function readClipboard() {
    if (pending.current) return
    if (text.trim() && !window.confirm('未確認の手入力があります。クリップボードの読み取りに成功した場合だけ置き換えますか？')) return
    pending.current = true
    const epoch = ++readEpoch.current
    const isCurrent = () => mounted.current && readEpoch.current === epoch
    setReading(true); setIssue('')
    try {
      if (!navigator.clipboard?.readText) throw Error('Clipboard API unavailable')
      const raw = await navigator.clipboard.readText()
      if (isCurrent()) review(raw)
    } catch {
      if (isCurrent()) setIssue('クリップボードを読み取れませんでした。下の入力欄へ手動でペーストしてください。')
    } finally {
      if (isCurrent()) { pending.current = false; setReading(false) }
    }
  }
  function cancelRead() {
    readEpoch.current += 1; pending.current = false; setReading(false); setIssue('読み取りを中止しました。再試行するか手動で貼り付けてください。')
  }
  const unreviewed = Boolean(text.trim())
  // Keep the parent navigation guard current before paint, including WebKit.
  useLayoutEffect(() => { onDraftChange(unreviewed || reading) }, [unreviewed, reading, onDraftChange])
  useLayoutEffect(() => () => onDraftChange(false), [onDraftChange])
  const difference = row ? activeEnergyDifference(row, usual) : null
  const scenario = row ? activityEnergyScenario(row, usual, target, rate, complete) : null
  return <details ref={panel} id="health-import-panel">
    <summary>Appleヘルスケアの日別集計を参照</summary>
    <p>本人のデータだけを使用してください。ショートカット等で作った日別集計JSONを貼り付けます。PWAからヘルスケアへ直接アクセスする機能ではありません。</p>
    <p>形式例（架空）：<code>{JSON.stringify({ version: 1, date: today, steps: 8500, activeKcal: 420 })}</code>。不明な値は null、エネルギーは kcal。複数端末・データ源の重複を合算せず、ヘルスケア表示の集計値を確認してください。</p>
    <p><a href="https://support.apple.com/ja-jp/guide/shortcuts/-apd3c845e881/ios" target="_blank" rel="noreferrer">Appleのショートカット検索アクション</a></p>
    <p>ショートカットで集計をクリップボードにコピーしてから、下のボタンを押します。iPhoneの貼り付け確認が出た場合は許可してください。URLに健康情報を含めないでください。</p>
    <button type="button" disabled={reading} onClick={() => void readClipboard()}>クリップボードから活動データを確認</button>
    {reading && <div className="button-row"><p role="status">クリップボードの応答を待っています。</p><button type="button" onClick={cancelRead}>読み取りを中止</button></div>}
    <label>日別活動集計JSON<textarea disabled={reading} rows={4} maxLength={4000} value={text} onChange={e => { setText(e.currentTarget.value); setIssue('') }} /></label>
    <button type="button" disabled={reading || !text.trim()} onClick={() => review(text)}>活動データを確認</button>
    {row && <>
      {unreviewed && <p className="notice">上の入力は未確認です。前に確認した集計を残しています。新しい入力を確認するか、入力欄を空にすると活動フォームへ反映できます。</p>}
      <p>{row.date}：歩数 {row.steps === null ? '不明' : row.steps.toLocaleString('ja-JP') + '歩'} ／ アクティブエネルギー {row.activeKcal === null ? '不明' : row.activeKcal + ' kcal'}</p>
      <label>普段のアクティブエネルギー（kcal・任意）<input type="number" min="0" max="20000" step="any" value={usual} onChange={e => setUsual(e.currentTarget.value)} /></label>
      {difference !== null && <p>普段との差：{difference > 0 ? '+' : ''}{difference} kcal（参考値）</p>}
      <p>消費量と追加摂取量は同じではありません。普段の活動は通常日の摂取目標に含まれている可能性があります。今日が途中の場合も比較に注意してください。追加目標は本人が決め、下の活動フォームから保存してください。</p>
      <p>生活目標：{goalLabels[goal]} ／ 通常日のエネルギー目標：{target ? targetText(target, 'kcal') : '未設定'}</p>
      <label className="check"><input type="checkbox" checked={complete} onChange={e => setComplete(e.currentTarget.checked)} />同じ条件で比較できる1日分の集計であることを確認した</label>
      {complete && target && target.kind !== 'max' && difference !== null && <>
        <label>普段を超えた活動消費のうち試算に使う割合<select value={rate} onChange={e => setRate(Number(e.currentTarget.value) as ScenarioRate)}>{scenarioRates.map(r => <option key={r} value={r}>{r}%</option>)}</select></label>
        <p>割合は本人が選ぶ試算条件で、生活目標別の推奨値ではありません。負の差では摂取目標を自動減額しません。</p>
        {scenario && <><p>追加 {scenario.extra} kcal ／ 試算後 {targetText(scenario.adjusted, 'kcal')}{scenario.capped ? '（追加量の入力上限1000 kcal）' : ''}</p>
          <button type="button" disabled={reading || unreviewed} onClick={() => onScenario(row.date, scenario.extra)}>試算値を活動フォームへ反映（未保存）</button></>}
      </>}
      <button type="button" disabled={reading || unreviewed} onClick={() => onDate(row.date)}>この日付を活動フォームで開く</button>
    </>}
    <button type="button" disabled={reading} onClick={() => { setText(''); setRow(null); setUsual(''); setIssue(''); setComplete(false); setRate(0) }}>取込データを消去</button>
    {issue && <p role="alert">{issue}{row && ' 前に確認した集計を表示しています。'}</p>}
    <p className="muted">歩数・消費量・原文はこの画面の一時表示のみで保存・送信しません。活動フォームで保存する日別調整値は従来どおり本人の個人記録です。</p>
  </details>
}
