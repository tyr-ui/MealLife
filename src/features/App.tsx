import { useEffect, useState } from 'react'
import { useHousehold } from '../data/useHousehold'
import type { Meal } from '../domain/catalog'
import { addDays, todayJst, weekStarting } from '../domain/dates'
import { Home, Plan } from './Plan'
import { Shopping, Stock } from './Stock'
import { Settings } from './Settings'
import { Nutrition } from './Nutrition'

const tabs = {
  home: ['ホーム', '⌂'],
  plan: ['献立', '▤'],
  shopping: ['買い物', '◇'],
  stock: ['冷蔵庫', '▥'],
  nutrition: ['栄養', '◔'],
} as const
type Tab = keyof typeof tabs
const tabIds = Object.keys(tabs) as Tab[]

export function App() {
  const { saved, commit, busy, message, error } = useHousehold()
  const [screen, setScreen] = useState<Tab | 'settings'>('home')
  const [today, setToday] = useState(todayJst)
  const [date, setDate] = useState(today)
  const [meal, setMeal] = useState<Meal>('dinner')
  const [offline, setOffline] = useState(!navigator.onLine)
  const [workerFailed, setWorkerFailed] = useState(false)
  useEffect(() => {
    function updateConnection() { setOffline(!navigator.onLine) }
    function updateDay() { setToday(todayJst()) }
    function workerError() { setWorkerFailed(true) }
    const clock = window.setInterval(updateDay, 30_000)
    window.addEventListener('focus', updateDay)
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    window.addEventListener('meallife-offline-unavailable', workerError)
    return () => {
      window.clearInterval(clock)
      window.removeEventListener('focus', updateDay)
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
      window.removeEventListener('meallife-offline-unavailable', workerError)
    }
  }, [])

  function navigate(next: Tab | 'settings') {
    setScreen(next)
    window.scrollTo(0, 0)
    document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true })
  }

  function openPlan(meal: Meal = 'dinner') {
    setDate(today)
    setMeal(meal)
    navigate('plan')
  }

  const week = weekStarting(date)
  const shiftWeek = (delta: number) => setDate((previous) => addDays(previous, delta))
  const context = saved && { state: saved.state, commit, today, week }
  return <>
    <header className="app-header">
      <div className="app-header-inner">
        <button type="button" className="brand" aria-label="MealLifeのホーム" onClick={() => navigate('home')}>MealLife<span>食事ノート</span></button>
        <button type="button" className="settings-link" aria-current={screen === 'settings' ? 'page' : undefined}
          onClick={() => navigate('settings')}>設定</button>
      </div>
    </header>
    <main id="main" tabIndex={-1}>
      {offline && <p className="notice" role="status">オフラインです。端末内で引き続き使えます。</p>}
      {workerFailed && <p className="notice" role="status">オフライン起動の準備に失敗しました。オンラインで再読み込みしてください。</p>}
      <div className="feedback">
        {error && <p className="notice error" role="alert">{error}</p>}
        <div role="status">{busy ? '端末に保存中…' : message && <p className="notice success">{message}</p>}</div>
      </div>
      {!context && !error && <p role="status">端末内データを読み込んでいます…</p>}
      {context && <fieldset className="screen-content" disabled={busy}>
        {screen === 'home' && <Home {...context} openPlan={openPlan} openShopping={() => {
          setDate(today)
          navigate('shopping')
        }} />}
        {screen === 'plan' && <Plan {...context} date={date} meal={meal} selectDate={setDate} selectMeal={setMeal} shiftWeek={shiftWeek} />}
        {screen === 'shopping' && <Shopping {...context} shiftWeek={shiftWeek} />}
        {screen === 'stock' && <Stock {...context} />}
        {screen === 'nutrition' && <Nutrition {...context} shiftWeek={shiftWeek} />}
        {screen === 'settings' && <Settings {...context} revision={saved.revision} />}
      </fieldset>}
    </main>
    <nav className="bottom-nav" aria-label="メインナビゲーション">
      <div>{tabIds.map((tab) => <button key={tab} type="button" aria-current={screen === tab ? 'page' : undefined} onClick={() => navigate(tab)}>
        <span aria-hidden="true">{tabs[tab][1]}</span>{tabs[tab][0]}
      </button>)}</div>
    </nav>
  </>
}
