import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useHousehold } from '../data/useHousehold'
import { storageCapacity } from '../data/storageCapacity'
import type { HouseholdMember } from '../data/sharedState'
import type { Meal } from '../domain/catalog'
import { addDays, todayJst, weekStarting } from '../domain/dates'
import { Home, Plan, WeekNavigation } from './Plan'
import { Shopping, Stock } from './Stock'
import { Settings } from './Settings'
import { Nutrition } from './Nutrition'

import {tabs,readLayout,writeLayout,normalizeLayout,type Layout,type Tab} from './layoutPreferences'
import { LayoutSettings } from './LayoutSettings'

interface AppOptions {
  controller: ReturnType<typeof useHousehold>
  cloudMember?: HouseholdMember
  cloudConnected?: boolean
  logout?: () => void
  returnToBeta?: () => void
  openArchiveHistory?:()=>void
  dailyCutoff?:string
  reviewDemo?:boolean
}

export function App(options: Partial<AppOptions>) {
  return options.controller ? <AppInterface {...options} controller={options.controller} /> : <LocalApp />
}

function LocalApp() {
  return <AppInterface controller={useHousehold()} />
}

function AppInterface({ controller, cloudMember, cloudConnected, logout, returnToBeta, openArchiveHistory,dailyCutoff,reviewDemo=false }: AppOptions) {
  const { saved, commit, busy, message, error, dismissSavedMessage } = controller
  const layoutScope=cloudMember??'local'
  const [layoutState,setLayoutState]=useState(()=>({scope:layoutScope,layout:reviewDemo?normalizeLayout(null):readLayout(layoutScope)}))
  const [layoutNotice,setLayoutNotice]=useState('')
  const layout=layoutState.scope===layoutScope?layoutState.layout:reviewDemo?normalizeLayout(null):readLayout(layoutScope)
  function applyLayout(next:Layout){setLayoutState({scope:layoutScope,layout:next});setLayoutNotice(reviewDemo?'デモの表示順を変更しました。':writeLayout(layoutScope,next)?'この端末の表示順を保存しました。':'端末に保存できないため、今回の表示だけ変更しました。')}
  const capacity=useMemo(()=>saved?storageCapacity(saved.state,cloudMember):null,[saved,cloudMember])
  const [screen, setScreen] = useState<Tab | 'settings'>(() => window.location.hash === '#health-import' ? 'nutrition' : 'home')
  const [today, setToday] = useState(todayJst)
  const [date, setDate] = useState(today)
  const [meal, setMeal] = useState<Meal>('dinner')
  const [jump, setJump] = useState<'recipe-instructions' | 'meal-record' | 'daily-plan' | 'stock-expiry' | 'stock-expiry-upcoming' | 'snack-plans' | null>(null)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [workerFailed, setWorkerFailed] = useState(false)
  const [workerWaiting, setWorkerWaiting] = useState(false)
  const [stockDirty,setStockDirty]=useState(false)
  const [shoppingDirty,setShoppingDirty]=useState(false)
  const [pricingDirty,setPricingDirty]=useState(false)
  const [externalDirty,setExternalDirty]=useState(false)
  const [recipeDirty,setRecipeDirty]=useState(false)
  const [recipeReferenceDirty,setRecipeReferenceDirty]=useState(false)
  const [externalPlanDirty,setExternalPlanDirty]=useState(false)
  const [cookingDirty,setCookingDirty]=useState(false)
  const [activityDirty,setActivityDirty]=useState(false)
  const [wellnessDirty,setWellnessDirty]=useState(false)
  const [householdDirty,setHouseholdDirty]=useState(false)
  const [mealPreferencesDirty,setMealPreferencesDirty]=useState(false)
  const dirtyMessage=stockDirty?'未保存の在庫入力があります。':shoppingDirty?'未保存の購入量・金額・追加購入予定、または家計簿連携入力があります。':pricingDirty?'未保存の店舗条件・販売価格・特売JSONがあります。':externalDirty?'未保存の食事入力があります。':activityDirty?'未保存の活動入力があります。':wellnessDirty?'未保存の体重・生活目標があります。':cookingDirty?'未保存の調理時間があります。':externalPlanDirty?(recipeDirty?'未保存の外部レシピの材料メモ・調理条件があります。':'未登録の外部レシピの調理条件があります。'):recipeDirty?'未保存のレシピ入力があります。':recipeReferenceDirty?'未保存のレシピの参照先があります。':householdDirty?'未保存の世帯設定があります。':mealPreferencesDirty?'未保存の食事設定があります。':''
  const allowLeavingDraft=()=>!dirtyMessage||window.confirm(dirtyMessage+'破棄して移動しますか？')
  // Inform only. Never activate a waiting worker or reload a tab with drafts.
  useEffect(()=>{
    if(reviewDemo||!('serviceWorker' in navigator))return
    let disposed=false
    let registration:ServiceWorkerRegistration|undefined
    let observed:ServiceWorker|null=null
    const refresh=()=>{if(!disposed)setWorkerWaiting(Boolean(registration?.waiting))}
    function watchInstalling(){
      observed?.removeEventListener('statechange',refresh)
      observed=registration?.installing??null
      observed?.addEventListener('statechange',refresh)
      refresh()
    }
    void navigator.serviceWorker.ready.then(reg=>{
      if(disposed)return
      registration=reg
      reg.addEventListener('updatefound',watchInstalling)
      watchInstalling()
    }).catch(()=>{/* Existing offline warning handles registration failures. */})
    navigator.serviceWorker.addEventListener('controllerchange',refresh)
    return ()=>{
      disposed=true
      registration?.removeEventListener('updatefound',watchInstalling)
      observed?.removeEventListener('statechange',refresh)
      navigator.serviceWorker.removeEventListener('controllerchange',refresh)
    }
  },[reviewDemo])
  const scrollPositions=useRef<Partial<Record<Tab|'settings',number>>>({})
  const pendingScroll=useRef<number|null>(null)
  useLayoutEffect(()=>{if(pendingScroll.current!==null){window.scrollTo(0,pendingScroll.current);pendingScroll.current=null}},[screen])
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

  useEffect(()=>{
    const handleShortcut=(event:HashChangeEvent)=>{
      if(window.location.hash!=='#health-import'||screen==='nutrition')return
      if(busy||(dirtyMessage&&!window.confirm(dirtyMessage+'破棄して移動しますか？'))){
        // Keep the same shortcut actionable if the user declines this visit.
        window.history.replaceState(window.history.state,'',event.oldURL)
        return
      }
      setStockDirty(false);setShoppingDirty(false);setPricingDirty(false);setExternalDirty(false);setActivityDirty(false);setWellnessDirty(false);setRecipeDirty(false);setRecipeReferenceDirty(false);setExternalPlanDirty(false);setCookingDirty(false);setHouseholdDirty(false);setMealPreferencesDirty(false);dismissSavedMessage();setScreen('nutrition')
    }
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('hashchange',handleShortcut)
    if(dirtyMessage||busy)window.addEventListener('beforeunload',warn)
    return ()=>{window.removeEventListener('hashchange',handleShortcut);window.removeEventListener('beforeunload',warn)}
  },[dirtyMessage,screen,dismissSavedMessage,busy])

  useEffect(() => {
    if(!jump||screen!==((jump==='stock-expiry'||jump==='stock-expiry-upcoming')?'stock':jump==='snack-plans'?'shopping':'plan'))return
    const target=document.getElementById(jump)??(screen==='plan'?document.getElementById('daily-plan'):jump==='stock-expiry-upcoming'?document.getElementById('stock-expiry'):null)
    if(!target)return
    const details=target.closest('details')
    if(details)details.open=true
    const focus=target instanceof HTMLDetailsElement?target.querySelector<HTMLElement>('summary'):target
    focus?.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
    setJump(null)
  },[screen,jump,date,meal])

  function navigate(next: Tab | 'settings', reset=false, target?: 'stock-expiry' | 'stock-expiry-upcoming' | 'snack-plans') {
    if(busy||(next!==screen&&!allowLeavingDraft()))return
    if(next!==screen){setStockDirty(false);setShoppingDirty(false);setPricingDirty(false);setExternalDirty(false);setActivityDirty(false);setWellnessDirty(false);setRecipeDirty(false);setRecipeReferenceDirty(false);setExternalPlanDirty(false);setCookingDirty(false);setHouseholdDirty(false);setMealPreferencesDirty(false)}
    setJump(target??null)
    if(next===screen){if(reset)window.scrollTo(0,0);return}
    if(screen==='nutrition'&&window.location.hash==='#health-import'){
      const url=new URL(window.location.href)
      url.hash=''
      window.history.replaceState(window.history.state,'',url)
    }
    dismissSavedMessage()
    scrollPositions.current[screen]=window.scrollY
    pendingScroll.current=reset?0:(scrollPositions.current[next]??0)
    setScreen(next)
    document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true })
  }

  function openPlan(meal: Meal = 'dinner', target?: 'recipe-instructions' | 'meal-record' | 'daily-plan', day=today) {
    setDate(day)
    setMeal(meal)
    navigate('plan',true)
    if(target)setJump(target)
  }

  function selectPlanSlot(nextDate: string, nextMeal: Meal) {
    if(nextDate===date&&nextMeal===meal)return true
    const slotDraft=(externalPlanDirty?'未登録の外部レシピの調理条件があります。':'')+(cookingDirty?'未保存の調理時間があります。':'')
    if(slotDraft&&!window.confirm(slotDraft+'破棄して別の食事予定を表示しますか？'))return false
    setExternalPlanDirty(false)
    setCookingDirty(false)
    setDate(nextDate)
    setMeal(nextMeal)
    return true
  }

  const week = weekStarting(date)
  const shiftWeek = (delta: number) => setDate((previous) => addDays(previous, delta))
  const context = saved && { state: saved.state, commit, today, week, cloudMember }
  const sharedReadOnly = !reviewDemo && Boolean(cloudMember && (offline || !cloudConnected))
  const cachedWeekTitle = sharedReadOnly ? (screen === 'shopping' ? '買い物リスト' : screen === 'nutrition' ? '栄養記録' : screen === 'plan' ? '献立' : null) : null
  return <>
    <header className="app-header">
      <div className="app-header-inner">
        <button type="button" className="brand" disabled={busy} aria-label="MealLifeのホーム" onClick={() => navigate('home')}>MealLife<span>食事ノート</span></button>
        <button type="button" className="settings-link" disabled={busy} aria-current={screen === 'settings' ? 'page' : undefined}
          onClick={() => navigate('settings')}>設定</button>
      </div>
    </header>
    <main id="main" tabIndex={-1}>
      {reviewDemo&&<p className="notice" role="status">レビュー用デモ（架空データ・再読み込みで初期化）。本番・端末内データには接続しません。実データは入力しないでください。<span data-review-build> ／ ビルド元：{__APP_BUILD_SHA__||'開発・識別子なし'}</span></p>}
      {cloudMember && <div className="top-row"><p>{reviewDemo?'架空データで操作できます':'世帯共有モード'}</p><button type="button" disabled={busy} onClick={()=>{if(allowLeavingDraft())logout?.()}}>{reviewDemo?'デモを終了':'ログアウト'}</button></div>}
      {dailyCutoff&&<p className="notice">分割保存（試験版）：{dailyCutoff}以降の日常記録を操作できます。過去の記録は月別履歴から確認してください。集計・バックアップは全期間を含みません。</p>}
      {returnToBeta && <div className="top-row"><button type="button" disabled={busy} aria-describedby="shared-open-help" onClick={()=>{if(allowLeavingDraft())returnToBeta()}}>世帯共有を開く</button><p id="shared-open-help">開くだけで端末内の献立が相手に共有されることはありません。</p></div>}
      {sharedReadOnly && <p className="notice" role="status">接続を待っています。共有データは閲覧でき、編集は接続後に行えます。</p>}
      {offline && !cloudMember && <p className="notice" role="status">オフラインです。端末内で引き続き使えます。</p>}
      {workerFailed && <p className="notice" role="status">オフライン起動の準備に失敗しました。オンラインで再読み込みしてください。</p>}
      {workerWaiting && <p className="notice" role="status">アプリの更新が準備できました。入力・保存を終えてから、このアプリを開いている画面をすべて閉じ、オンラインで開き直してください。自動では再読み込みしません。</p>}
      <div className="feedback">
        {error && <p className="notice error" role="alert">{error}</p>}
        <div role="status">{busy ? (cloudMember ? '世帯に保存中…' : '端末に保存中…') : message && <p className="notice success">{message}{reviewDemo&&<> <button type="button" onClick={dismissSavedMessage} aria-label="保存通知を閉じる">閉じる</button></>}</p>}</div>
      </div>
      {capacity&&(capacity.alerts.length>0||capacity.cloudIssue)&&screen!=='settings'&&<div className="notice">{capacity.alerts.length>0&&<p>保存上限に近い記録があります（{capacity.alerts.length}項目）。</p>}{capacity.cloudIssue&&<p>共有データの保存容量を確認できませんでした。</p>}<button type="button" disabled={busy} onClick={()=>navigate('settings')}>保存容量・バックアップを確認</button></div>}
      {!context && !error && <p role="status">端末内データを読み込んでいます…</p>}
      {context&&screen==='settings'&&<LayoutSettings layout={layout} apply={applyLayout} notice={layoutNotice}/>}
      {context && cachedWeekTitle && <section className="panel" aria-label={`同期済みの${cachedWeekTitle}の週`}>
        <p className="muted">最後に同期した{cachedWeekTitle}の表示週を切り替えられます。最新の変更は接続後に反映されます。</p>
        {dirtyMessage && <p role="status">未保存の入力を保持しています。週を切り替えるには接続の回復をお待ちください。</p>}
        <WeekNavigation week={week} shiftWeek={shiftWeek} disabled={busy || Boolean(dirtyMessage)} />
        {(screen === 'plan' ? date !== today : week !== weekStarting(today)) && <button type="button" disabled={busy || Boolean(dirtyMessage)} onClick={()=>setDate(today)}>{screen === 'plan' ? '今日に戻る' : '今週に戻る'}</button>}
      </section>}
      {context && <fieldset className="screen-content" disabled={busy || (sharedReadOnly && screen!=='stock')}>
        {screen === 'home' && <Home {...context} reviewDemo={reviewDemo} order={layout.home} openPlan={openPlan} openStock={target => navigate('stock',Boolean(target),target)} openShopping={endingDate => {
          setDate(endingDate??today)
          navigate('shopping',true,endingDate?'snack-plans':undefined)
        }} />}
        {screen === 'plan' && <Plan {...context} reviewDemo={reviewDemo} date={date} meal={meal} showWeekControls={!cachedWeekTitle} selectSlot={selectPlanSlot} onRecipeDraftChange={setRecipeDirty} onRecipeReferenceDraftChange={setRecipeReferenceDirty} onExternalPlanDraftChange={setExternalPlanDirty} onCookingDraftChange={setCookingDirty} openShopping={()=>navigate('shopping')} />}
        {screen === 'shopping' && <Shopping {...context} shiftWeek={shiftWeek} showWeekControls={!cachedWeekTitle} onPurchaseDirtyChange={setShoppingDirty} onPricingDirtyChange={setPricingDirty} />}
        {screen === 'stock' && <Stock {...context} readOnly={sharedReadOnly} dirty={stockDirty} onDirtyChange={setStockDirty} />}
        {screen === 'nutrition' && <Nutrition {...context} shiftWeek={shiftWeek} showWeekControls={!cachedWeekTitle} externalDirty={externalDirty} onExternalDirtyChange={setExternalDirty} activityDirty={activityDirty} onActivityDirtyChange={setActivityDirty} wellnessDirty={wellnessDirty} onWellnessDirtyChange={setWellnessDirty} />}
        {screen==='settings'&&openArchiveHistory&&<button type="button" disabled={busy} onClick={()=>{if(!busy&&allowLeavingDraft())openArchiveHistory()}}>月別履歴（試験版）を開く</button>}
        {screen === 'settings' && capacity && <Settings {...context} revision={saved.revision} capacity={capacity} onHouseholdDraftChange={setHouseholdDirty} onMealPreferencesDraftChange={setMealPreferencesDirty} dailyCutoff={dailyCutoff} archiveTrial={Boolean(openArchiveHistory)} />}
      </fieldset>}
    </main>
    <nav className="bottom-nav" aria-label="メインナビゲーション">
      <div>{layout.tabs.map((tab) => <button key={tab} type="button" disabled={busy} aria-current={screen === tab ? 'page' : undefined} onClick={() => navigate(tab)}>
        <span aria-hidden="true">{tabs[tab][1]}</span>{tabs[tab][0]}
      </button>)}</div>
    </nav>
  </>
}
