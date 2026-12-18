import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { foodIds, foods, locations, type FoodId } from '../domain/catalog'
import { foodNameMatches } from '../domain/recipeQuery'
import { formatDay, weekStarting } from '../domain/dates'
import { recordPurchase, shoppingList, shoppingListText, earlierShoppingShortfall, expiryForecast, validPurchasedGrams, validPurchaseSpent } from '../domain/inventory'
import { stockGrams, stockUnits, type StockUnit } from '../domain/units'
import { lotSchema, type Lot } from '../domain/state'
import type { ScreenProps } from './context'
import { PriceComparison } from './PriceComparison'
import { PurchaseHistory } from './PurchaseHistory'
import { WeekNavigation } from './Plan'
import { UsageInsights } from './UsageInsights'
import { PackUseUpPlanner } from './PackUseUpPlanner'
import { WeeklySnackPlans } from './WeeklySnackPlans'
import { beginClipboardWrite, useClipboardState } from './clipboard'

export function Shopping({ state, commit, week, today, cloudMember, shiftWeek, showWeekControls = true, onPurchaseDirtyChange, onPricingDirtyChange }: ScreenProps & { shiftWeek: (days: number) => void; showWeekControls?: boolean; onPurchaseDirtyChange: (dirty: boolean) => void; onPricingDirtyChange: (dirty: boolean) => void }) {
  const currentWeek = weekStarting(today)
  const { items, text } = useMemo(() => {
    const items = shoppingList(state, week, today)
    return {
      items,
      text: shoppingListText(items, week, today),
    }
  }, [state, week, today])
  const [copyResult, setCopyResult] = useState<{ text: string; message: string; generation:number } | null>(null)
  const copyDetails = useRef<HTMLDetailsElement>(null)
  const copyAttempt = useRef<symbol|null>(null)
  const {pending:clipboardPending,generation:clipboardGeneration}=useClipboardState()
  useLayoutEffect(() => () => { copyAttempt.current = null }, [text])
  const purchaseDrafts = useRef(new Set<string>())
  const [retained,setRetained]=useState<Record<string,ReturnType<typeof shoppingList>[number]>>({})
  const retainActualDraft=useCallback((key:string,item:ReturnType<typeof shoppingList>[number]|null)=>{
    setRetained(old=>{
      if(item){if(old[key])return old;return {...old,[key]:item}}
      if(!old[key])return old
      const next={...old};delete next[key];return next
    })
  },[])
  const missingItems=Object.entries(retained).filter(([key,item])=>key===week+':'+item.foodId&&!items.some(row=>row.foodId===item.foodId)).map(([,item])=>item)
  const displayedItems=[...items,...missingItems]
  const markPurchaseDraft = useCallback((key: string, dirty: boolean) => {
    if(dirty)purchaseDrafts.current.add(key)
    else purchaseDrafts.current.delete(key)
    onPurchaseDirtyChange(purchaseDrafts.current.size>0)
  }, [onPurchaseDirtyChange])
  function changeShoppingWeek(days: number) {
    const handoff=[...purchaseDrafts.current].some(key=>key.startsWith('receipt-handoff:'))
    const snackPlan=[...purchaseDrafts.current].some(key=>key.startsWith('snack-plan:'))
    if(purchaseDrafts.current.size && !window.confirm((handoff?'未完了の家計簿連携入力があります。':snackPlan?'未保存の追加購入予定があります。':'未保存の購入量・金額があります。')+'破棄して別の週を表示しますか？'))return
    shiftWeek(days)
  }
  function returnToCurrentWeek() {
    const days = (Date.parse(currentWeek) - Date.parse(week)) / 86_400_000
    changeShoppingWeek(days)
  }
  async function copyList() {
    const write=beginClipboardWrite()
    if(!write)return
    setCopyResult(null)
    const attempt = Symbol()
    copyAttempt.current = attempt
    try {
      await navigator.clipboard.writeText(text)
      if (copyAttempt.current !== attempt) return
      setCopyResult({ text, generation:write.generation, message: '買い物リストをコピーしました。' })
    } catch {
      if (copyAttempt.current !== attempt) return
      setCopyResult({ text, generation:write.generation, message: 'コピーできませんでした。下の欄から手動でコピーしてください。' })
      if(copyDetails.current){
        copyDetails.current.open=true
        const field=copyDetails.current.querySelector('textarea')
        field?.focus({preventScroll:true})
        field?.scrollIntoView({block:'center'})
      }
    } finally {
      write.release()
    }
  }

  return <>
    <header className="screen-title shopping-title"><h1>買い物</h1></header>
    <section className="panel shopping-panel">
      {showWeekControls && <>
        <WeekNavigation week={week} shiftWeek={changeShoppingWeek} />
        {week !== currentWeek && <button type="button" onClick={returnToCurrentWeek}>今週に戻る</button>}
      </>}
      <div className="shopping-list-heading">
        <h2>買い物リスト（{items.length}品目）</h2>
        {items.length > 0 && <button type="button" className="shopping-copy" disabled={clipboardPending} onClick={()=>void copyList()}>買い物リストをコピー（{items.length}品目）</button>}
      </div>
      {clipboardPending&&items.length>0&&<p role="status">コピー処理中です。</p>}
      {!clipboardPending&&copyResult?.generation===clipboardGeneration&&copyResult.text === text && items.length>0 && <p role="status">{copyResult.message}</p>}
      <p className="muted shopping-help">購入済みで目安量を在庫に追加。</p>
      {items.length === 0 && <p>この週の献立・追加予定に不足食材はありません。</p>}
      <ul className="clean-list shopping-items">{displayedItems.map((item) => {const missing=missingItems.some(row=>row.foodId===item.foodId);return <li className="summary-row shopping-item" key={item.foodId}>
        <div><span className="eyebrow">{foods[item.foodId].aisle}</span><strong>{foods[item.foodId].name}</strong>
          {missing?<p className="notice">現在の買い物リストにありません。未保存入力だけを表示しています。</p>:<p>不足 {item.needed} g{item.previous > 0 && `（${earlierShoppingShortfall(item.previous)}）`} ／ {item.pack} g × {item.packs} パック</p>}
          {item.unknown && <p className="notice">数量不明の在庫あり。購入前に確認してください。</p>}
        </div>
        <ActualPurchase key={week} item={item} missing={missing} week={week} today={today} commit={commit} onDraftChange={markPurchaseDraft} onRetain={retainActualDraft}/>
      </li>})}</ul>
      {items.length > 0 && <>
        <details ref={copyDetails}>
          <summary>コピー用テキストを表示</summary>
          <label>コピー用買い物リスト<textarea readOnly rows={Math.min(10, items.length+4)} value={text}/></label>
          <p className="muted">コピー時点の内容です。購入済みの登録や他アプリへの自動送信は行いません。</p>
        </details>
      </>}
    </section>
    <PriceComparison state={state} commit={commit} week={week} today={today} needs={items} onPricingDirtyChange={onPricingDirtyChange} />
    <PackUseUpPlanner state={state} today={today} week={week} commit={commit} items={items}/>
    <WeeklySnackPlans state={state} commit={commit} week={week} today={today} cloudMember={cloudMember} onDraftChange={markPurchaseDraft}/>
    <PurchaseHistory key={week} state={state} commit={commit} week={week} onDraftChange={markPurchaseDraft} />
    <UsageInsights state={state} today={today}/>
  </>
}

function ActualPurchase({item,missing,week,today,commit,onDraftChange,onRetain}:{item:ReturnType<typeof shoppingList>[number];missing:boolean;week:string;today:string;commit:ScreenProps['commit'];onDraftChange:(key:string,dirty:boolean)=>void;onRetain:(key:string,item:ReturnType<typeof shoppingList>[number]|null)=>void}){
  const [busy,setBusy]=useState(false)
  const [saveIssue,setSaveIssue]=useState<'estimate'|'actual'|null>(null)
  const [open,setOpen]=useState(false)
  const [dirty,setDirty]=useState(false)
  const [draft,setDraft]=useState<{expectedGrams:number;expectedNeeded:number;grams:string;spent:string}|null>(null)
  const currentDraft={expectedGrams:item.grams,expectedNeeded:item.needed,grams:String(item.grams),spent:''}
  const activeDraft=dirty&&draft?draft:currentDraft
  const gramsHint=useId(),spentHint=useId()
  const validGrams=validPurchasedGrams(Number(activeDraft.grams))
  const validSpent=validPurchaseSpent(activeDraft.spent.trim()===''?null:Number(activeDraft.spent))
  const showGramsHint=activeDraft.grams!==''&&!validGrams
  const stale=missing||(dirty&&(activeDraft.expectedGrams!==item.grams||activeDraft.expectedNeeded!==item.needed))
  const running=useRef(false)
  const details=useRef<HTMLDetailsElement>(null)
  const draftKey=week+':'+item.foodId
  useEffect(()=>()=>{onDraftChange(draftKey,false);onRetain(draftKey,null)},[draftKey,onDraftChange,onRetain])
  function changeDirty(value: boolean) {
    setDirty(value)
    onDraftChange(draftKey,value)
    onRetain(draftKey,value?item:null)
  }
  async function save(grams?:number,spent?:number|null){
    if(running.current||missing||(grams!==undefined&&stale))return false
    const expected=grams===undefined?currentDraft:activeDraft
    running.current=true;setBusy(true);setSaveIssue(null)
    const id=crypto.randomUUID(),at=new Date().toISOString()
    try{
      const saved=await commit(latest=>({
        state:recordPurchase(latest,week,today,item.foodId,expected.expectedGrams,id,at,expected.expectedNeeded,grams===undefined?undefined:{grams,spent:spent??null}),
        message:grams===undefined?'購入分を概算の在庫として登録しました。':'実際の購入量・金額を登録しました。',
      }))
      if(!saved)setSaveIssue(grams===undefined?'estimate':'actual')
      return saved
    }finally{running.current=false;setBusy(false)}
  }
  function clear(){
    setSaveIssue(null)
    setDraft(null)
    changeDirty(false)
    if(details.current)details.current.open=false
  }
  function toggle(opened:boolean){
    setOpen(opened)
    if(!opened&&!dirty)setDraft(null)
  }
  function editDraft(key:'grams'|'spent',value:string){
    setSaveIssue(null)
    const next={...activeDraft,[key]:value}
    setDraft(next)
    changeDirty(next.grams!==String(next.expectedGrams)||next.spent!=='')
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=event.currentTarget,fields=new FormData(form)
    const grams=Number(fields.get('grams')),raw=String(fields.get('spent')??'').trim(),spent=raw===''?null:Number(raw)
    if(await save(grams,spent))clear()
  }
  return <>
    <button type="button" aria-label={foods[item.foodId].name + 'を購入済みにする'} aria-describedby={'purchase-estimate-'+item.foodId}
      disabled={busy||open||dirty||missing} onClick={()=>{
        if(details.current?.open||dirty||missing)return
        void save()
      }}>購入済み<span className="purchase-estimate" id={'purchase-estimate-'+item.foodId}>目安 {item.grams} g</span></button>
    {saveIssue==='estimate'&&<p className="notice error" role="alert">購入登録を確認できませんでした。不足量と画面上部の案内を確認して、もう一度お試しください。</p>}
    <details className="actual-purchase" ref={details} onToggle={event=>toggle(event.currentTarget.open)}>
      <summary>実際の購入量・金額を入力{dirty&&!open?'（未保存）':''}</summary>
      <form className="stacked-form" onSubmit={event=>void submit(event)}>
        {stale&&<p role="alert">買い物リストの不足量が変わりました。入力内容を控え、取り消して最新の不足量を確認してください。</p>}
        <fieldset disabled={busy}>
          <label>購入した可食部の量（g）<input name="grams" type="number" min="0.25" max="1000000" step="0.25" required inputMode="decimal" aria-invalid={showGramsHint||undefined} aria-describedby={showGramsHint?gramsHint:undefined} value={activeDraft.grams} onChange={event=>editDraft('grams',event.currentTarget.value)}/></label>
          {showGramsHint&&<p id={gramsHint} className="notice">購入量は0.25〜1,000,000gの範囲で、0.25g刻みで入力してください。</p>}
          <label>支払った商品代（税込円・任意）<input name="spent" type="number" min="0" max="1000000" step="1" inputMode="numeric" aria-invalid={!validSpent||undefined} aria-describedby={!validSpent?spentHint:undefined} value={activeDraft.spent} onChange={event=>editDraft('spent',event.currentTarget.value)}/></label>
          {!validSpent&&<p id={spentHint} className="notice">商品代は0〜1,000,000円の整数で入力してください。不明なら空欄にできます。</p>}
          <p className="muted">購入量だけ在庫に加えます。不足が残る場合は買い物リストに残ります。商品代が不明なら空欄にしてください。</p>
          {saveIssue==='actual'&&!stale&&<p className="notice error" role="alert">購入登録を確認できませんでした。入力は保持しています。画面上部の案内を確認してください。</p>}
          <button type="submit" disabled={stale||!validGrams||!validSpent}>{busy?'登録中…':'入力した購入量で登録'}</button>
          {(dirty||stale)&&<button type="button" onClick={clear}>入力を取り消す</button>}
        </fieldset>
      </form>
    </details>
  </>
}

function LotForm({ initial, packs, commit, done, cancel, dirty, stale, readOnly, onDirtyChange }: { initial?: Lot; stale:boolean; readOnly:boolean; packs: ScreenProps['state']['settings']['packs']; commit: ScreenProps['commit']; done: (lot:Lot) => void; cancel: () => void; dirty: boolean; onDirtyChange: (dirty:boolean)=>void }) {
  const [issue, setIssue] = useState('')
  const [foodId, setFood] = useState(initial?.foodId ?? 'rice')
  const [foodSearch,setFoodSearch]=useState('')
  const matchingFoods=foodIds().filter(id=>foodNameMatches(id,foodSearch))
  const [chosenLocation, setChosenLocation] = useState<string>()
  const location = chosenLocation ?? initial?.location ?? foods[foodId].location
  const [unit, setUnit] = useState<StockUnit>('g')
  const quantityInput=useRef<HTMLInputElement>(null)
  const conversionInput=useRef<HTMLInputElement>(null)
  const unitDrafts=useRef<Partial<Record<StockUnit,{quantity:string;conversion:string}>>>({})
  const measuredInput=useRef<HTMLInputElement>(null)
  const packPreset=useRef(false)
  const pack= packs[foodId] ?? foods[foodId].pack

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(readOnly||stale)return
    setIssue('')
    const fields = new FormData(event.currentTarget)
    const rawGrams = String(fields.get('grams') ?? '').trim()
    const rawExpiry = fields.get('expiry')
    let conversion: ReturnType<typeof stockGrams> | undefined
    try {
      if (rawGrams) conversion = stockGrams(foodId, Number(rawGrams), unit, Number(fields.get('gramsPerUnit')))
    } catch (error) {
      return setIssue(error instanceof Error ? error.message : '数量の換算を確認してください。')
    }
    const grams = conversion?.grams ?? null
    const lot = lotSchema.safeParse({
      id: initial?.id ?? crypto.randomUUID(),
      foodId, grams,
      measured: Boolean(rawGrams) && unit === 'g' && fields.get('measured') === 'on',
      location,
      expiry: rawExpiry ? { date: rawExpiry, kind: fields.get('kind') } : null,
      opened: fields.get('opened') || null,
      source: initial?.source ?? 'manual',
      purchase: initial?.purchase,
      measurement: conversion?.measurement ?? (grams === initial?.grams ? initial?.measurement : undefined),
      countId: initial && initial.grams !== grams
        ? crypto.randomUUID() : initial?.countId,
      at: initial?.at ?? new Date().toISOString(),
    })
    if (!lot.success) {
      setIssue('食材、数量、日付を確認してください。数量は0〜1,000,000 gを0.25 g刻みで入力できます。')
      return
    }
    const saved = await commit((latest) => {
      const current = latest.lots.find((item) => item.id === lot.data.id)
      if (initial && JSON.stringify(current) !== JSON.stringify(initial)) {
        throw new Error('在庫が更新されました。編集を閉じて、最新の数量を確認してください。')
      }
      if (lot.data.grams === null && latest.slots.some((slot) => slot.preparation?.uses.some((use) => use.lotId === lot.data.id))) {
        throw new Error('調理履歴がある在庫は数量を入力してください。')
      }
      const lots = initial ? latest.lots.map((item) => item.id === lot.data.id ? lot.data : item) : [...latest.lots, lot.data]
      return { state: { ...latest, lots } }
    })
    if (saved) done(lot.data)
    else setIssue('在庫の保存を確認できませんでした。入力は保持しています。画面上部の案内を確認して再試行してください。')
  }

  return <form className="stacked-form" onChangeCapture={event=>{if(!(event.target instanceof HTMLInputElement&&event.target.name==='foodSearch'))onDirtyChange(true)}} onSubmit={(event) => void save(event)}>
    {dirty&&<p className="muted" role="status">未保存の在庫入力があります。</p>}
    <fieldset className="stacked-form stock-editor-controls" disabled={readOnly}>
    {!initial&&<>
      <label>追加する食材を検索<input type="search" name="foodSearch" value={foodSearch} placeholder="例：とうふ、たまご"
        onChange={event=>setFoodSearch(event.currentTarget.value)}
        onKeyDown={event=>{
          if(event.key==='Enter'&&!event.nativeEvent.isComposing)event.preventDefault()
        }}/></label>
      {foodSearch.trim()&&<p role="status">{matchingFoods.length}件一致。食材を選択してください。</p>}
      {foodSearch.trim()&&<button type="button" onClick={()=>setFoodSearch('')}>食材検索をクリア</button>}
    </>}
    <label>食材<select value={foodId} disabled={!!initial} onChange={(event) => {
      const next = foodIds().find((food) => food === event.currentTarget.value)
      if (next && next!==foodId) {
        const enteredQuantity=Boolean(quantityInput.current?.value)&&!(unit==='g'&&packPreset.current)
        const enteredConversion=Boolean(conversionInput.current?.value)
        const hiddenDraft=Object.entries(unitDrafts.current).some(([key,value])=>key!==unit&&Boolean(value.conversion||(value.quantity&&!(key==='g'&&packPreset.current))))
        if((enteredQuantity||enteredConversion||hiddenDraft||measuredInput.current?.checked)&&!window.confirm('食材を変更すると、別の単位に保持した入力を含む数量・換算値と実測の印を消去します。食材を変更しますか？')){
          event.currentTarget.value=foodId
          return
        }
        if(quantityInput.current)quantityInput.current.value=''
        if(measuredInput.current)measuredInput.current.checked=false
        packPreset.current=false
        unitDrafts.current={}
        if(conversionInput.current)conversionInput.current.value=''
        setFood(next)
      }
    }}>{!matchingFoods.includes(foodId)&&<option value={foodId}>{foods[foodId].name}（現在の選択）</option>}{matchingFoods.map((food) => <option key={food} value={food}>{foods[food].name}</option>)}</select></label>
    <p className="muted">{foods[foodId].basis}。数量が分からない場合は空欄にします。</p>
    <label>数量の単位<select value={unit} onChange={(event) => {
      const next = stockUnits.find((value) => value === event.currentTarget.value)
      if(next&&next!==unit){
        unitDrafts.current[unit]={quantity:quantityInput.current?.value??'',conversion:conversionInput.current?.value??''}
        setUnit(next)
      }
    }}>{stockUnits.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>正味の数量（{unit}）<input ref={quantityInput} onChange={()=>{if(unit==='g')packPreset.current=false}} key={unit} type="number" name="grams" min="0" max="1000000"
      step={unit === 'g' ? '0.25' : 'any'} inputMode="decimal" defaultValue={unitDrafts.current[unit]?.quantity ?? (unit === 'g' ? initial?.grams ?? '' : '')} /></label>
    {!initial&&unit==='g'&&<button type="button" onClick={()=>{
      if(!quantityInput.current)return
      quantityInput.current.value=String(pack)
      if(measuredInput.current)measuredInput.current.checked=false
      packPreset.current=true
      onDirtyChange(true)
    }}>1パックの目安を入力（{pack} g）</button>}
    {unit === 'ml' && foodId === 'oil' ? <p className="muted">オリーブ油100 mlを91 gとして換算します（文部科学省成分表）。</p> :
      unit !== 'g' && <label>1 {unit}当たりの可食部（g）<input ref={conversionInput} key={unit} type="number" name="gramsPerUnit" min="0.01" max="1000000" step="any" inputMode="decimal" defaultValue={unitDrafts.current[unit]?.conversion??''} /></label>}
    <label className="check" hidden={unit!=='g'} style={unit!=='g'?{display:'none'}:undefined}><input ref={measuredInput} type="checkbox" name="measured" disabled={unit!=='g'} defaultChecked={initial?.measured} /> 実測した量</label>
    {unit!=='g'&&<p className="muted">単位から換算した数量は概算として保存します。実測した重量は g で入力してください。</p>}
    <label>保存場所<select value={location} onChange={(event) => setChosenLocation(event.currentTarget.value)}>
      {locations.map((place) => <option key={place}>{place}</option>)}
    </select></label>
    <div className="two-columns">
      <label>期限の種類<select name="kind" defaultValue={initial?.expiry?.kind ?? '目安'}>
        <option>目安</option><option>消費期限</option><option>賞味期限</option>
      </select></label>
      <label>期限<input type="date" name="expiry" defaultValue={initial?.expiry?.date} /></label>
    </div>
    <label>開封日<input type="date" name="opened" defaultValue={initial?.opened ?? ''} /></label>
    </fieldset>
    {issue && <p role="alert">{issue}</p>}
    <div className="button-row">
      <button type="submit" className="primary" disabled={readOnly||stale}>在庫を保存</button>
      <button type="button" onClick={cancel}>閉じる</button>
    </div>
  </form>
}

export function Stock({ state, commit, today, dirty, onDirtyChange, readOnly = false }: ScreenProps & {dirty:boolean;onDirtyChange:(dirty:boolean)=>void;readOnly?:boolean}) {
  const [location, setLocation] = useState<typeof locations[number]>('冷蔵')
  const [edit, setEdit] = useState<'new' | Lot | null>(null)
  const [editGeneration,setEditGeneration]=useState(0)
  const latestEdit=edit&&edit!=='new'?state.lots.find(lot=>lot.id===edit.id):undefined
  const staleEdit=Boolean(edit&&edit!=='new'&&JSON.stringify(latestEdit)!==JSON.stringify(edit))
  function reloadEdit(){
    if(!latestEdit||!staleEdit)return
    if(dirty&&!window.confirm('未保存の在庫入力を破棄して最新の在庫を読み込みますか？'))return
    onDirtyChange(false);setEdit(latestEdit);setEditGeneration(n=>n+1)
  }
  const [showEmpty, setShowEmpty] = useState(false)
  const [search, setSearch] = useState('')
  const [savedNotice,setSavedNotice]=useState<{text:string;quickZero?:boolean}|null>(null)
  const [quickSaving,setQuickSaving]=useState(false)
  const [quickIssue,setQuickIssue]=useState<{id:string;message:string}|null>(null)
  const quickLock=useRef(false)
  async function adjustStock(lot:Lot,fraction:number|null){
    if(readOnly||quickLock.current||(edit&&edit!=='new'&&edit.id===lot.id))return
    quickLock.current=true;setQuickSaving(true);setSavedNotice(null);setQuickIssue(null)
    const shownPack=state.settings.packs[lot.foodId]??foods[lot.foodId].pack
    const grams=fraction===null?null:shownPack*fraction
    let failure=''
    try{
      const saved=await commit(latest=>{
        const current=latest.lots.find(({id})=>id===lot.id)
        if(JSON.stringify(current)!==JSON.stringify(lot))throw new Error('在庫が更新されました。')
        const currentPack=latest.settings.packs[lot.foodId]??foods[lot.foodId].pack
        if(fraction&&currentPack!==shownPack)throw new Error('1パック量が更新されました。最新の量を確認してから再試行してください。')
        if(grams===null&&latest.slots.some(slot=>slot.preparation?.uses.some(({lotId})=>lotId===lot.id))){
          throw new Error('調理の履歴がある在庫には数量を入力してください。')
        }
        return {state:{...latest,lots:latest.lots.map(item=>item.id!==lot.id?item:
          {...item,grams,measured:false,measurement:undefined,countId:crypto.randomUUID()})}}
      },undefined,message=>{failure=message})
      if(saved)setSavedNotice({
        text:foods[lot.foodId].name+'（'+lot.location+'）の在庫を'+(grams===null?'数量不明':grams+' g（概算）')+'に更新しました。',
        quickZero:grams===0,
      })
      else setQuickIssue({id:lot.id,message:failure||'現在の数量と同期状態を確認して再試行してください。'})
    }finally{quickLock.current=false;setQuickSaving(false)}
  }
  const stockTitle=useRef<HTMLHeadingElement>(null)
  const addButton=useRef<HTMLButtonElement>(null)
  const saveResult=useRef<HTMLParagraphElement>(null)
  useLayoutEffect(()=>{
    // The quick action disappears with its row. Do not take focus from another control during a slow save.
    if(!savedNotice?.quickZero||showEmpty||document.activeElement!==document.body)return
    saveResult.current?.scrollIntoView({block:'center'})
    saveResult.current?.focus({preventScroll:true})
  },[savedNotice,showEmpty])
  const editButtons=useRef(new Map<string,HTMLButtonElement>())
  const editorOrigin=useRef<HTMLButtonElement|null>(null)
  const returnTarget=useRef<{kind:'cancel'}|{kind:'saved';id:string}|null>(null)
  useLayoutEffect(()=>{
    if(edit||!returnTarget.current)return
    const request=returnTarget.current
    returnTarget.current=null
    const target=request.kind==='saved'
      ? editButtons.current.get(request.id)??saveResult.current
      : editorOrigin.current
    const visibleTarget=target?.isConnected&&target.getClientRects().length&&!target.matches(':disabled')
      ? target : addButton.current?.disabled ? stockTitle.current : addButton.current
    visibleTarget?.scrollIntoView({block:'center'})
    visibleTarget?.focus({preventScroll:true})
  },[edit])
  function openEditor(next:'new'|Lot, trigger:HTMLButtonElement, place?:typeof locations[number]) {
    if(readOnly||quickLock.current||edit===next || (typeof edit==='object'&&edit&&typeof next==='object'&&edit.id===next.id))return
    if(dirty&&!window.confirm('未保存の在庫入力があります。破棄して編集対象を変更しますか？'))return
    editorOrigin.current=trigger
    onDirtyChange(false);if(place)setLocation(place);setEdit(next)
  }
  function closeEditor(){onDirtyChange(false);setEdit(null)}
  function finishEditor(lot:Lot){
    setQuickIssue(old=>old?.id===lot.id?null:old)
    const hiddenByQuery=Boolean(query)&&!foodNameMatches(lot.foodId,query)
    if(hiddenByQuery)setSearch('')
    if(!query||hiddenByQuery)setLocation(lot.location)
    setSavedNotice({text:`${foods[lot.foodId].name}を${lot.location}の在庫に保存しました。${lot.grams===0&&!showEmpty?'0 gのため通常の一覧には表示されません。':''}`})
    returnTarget.current={kind:'saved',id:lot.id}
    closeEditor()
  }
  function cancelEditor(){
    if(dirty&&!window.confirm('未保存の在庫入力があります。破棄して閉じますか？'))return
    returnTarget.current={kind:'cancel'}
    closeEditor()
  }
  const editPanel=useRef<HTMLElement>(null)
  useEffect(()=>{if(edit){editPanel.current?.scrollIntoView({block:'start'});editPanel.current?.focus({preventScroll:true})}},[edit])
  const query = useMemo(()=>search.normalize('NFKC').replace(/[\s・]/g, ''),[search])
  const selectedPlace=useRef<HTMLButtonElement>(null)
  const focusPlace=useRef(false)
  // Both controls disappear on activation. Typing and saves keep their own focus.
  function revealPlace(place:typeof locations[number]){
    focusPlace.current=true
    setSearch('')
    setSavedNotice(null)
    setLocation(place)
  }
  useLayoutEffect(()=>{
    if(!focusPlace.current)return
    focusPlace.current=false
    selectedPlace.current?.focus({preventScroll:true})
    selectedPlace.current?.scrollIntoView({block:'nearest'})
  },[location,query])
  const matchingFoods = useMemo(()=>{
    const result=new Map<FoodId,boolean>()
    if(query)for(const {foodId} of state.lots){
      if(!result.has(foodId))result.set(foodId,foodNameMatches(foodId,query))
    }
    return result
  },[state.lots,query])
  const lots = useMemo(()=>state.lots.filter((lot)=>(showEmpty||lot.grams!==0)&&
    (query?matchingFoods.get(lot.foodId):lot.location===location)),[state.lots,showEmpty,query,matchingFoods,location])
  const locationCounts=useMemo(()=>{const counts=new Map<string,number>();for(const lot of state.lots){if(showEmpty||lot.grams!==0)counts.set(lot.location,(counts.get(lot.location)??0)+1)}return counts},[state.lots,showEmpty])
  const forecast=useMemo(()=>expiryForecast(state,today),[state,today])
  const firstUpcoming=forecast.find(({lot})=>lot.expiry!.date>today)?.lot.id
  const atRisk=forecast.filter(r=>!r.passed&&(r.left===null||r.left>0))
  return <>
    <header className="screen-title stock-title"><h1 ref={stockTitle} tabIndex={-1}>冷蔵庫</h1><p>食材を保存場所とロットで管理</p></header>
    <section className="panel stock-list-panel">
      <div className="top-row stock-location-row">
        {!query && <div className="segmented" role="group" aria-label="保存場所">{locations.map((place) =>
          <button type="button" key={place} ref={place===location?selectedPlace:undefined} aria-label={place+' '+(locationCounts.get(place)??0)+'件'} aria-pressed={place === location} onClick={() => {setLocation(place);setSavedNotice(null)}}>{place} {locationCounts.get(place)??0}</button>)}</div>}
      </div>
      {lots.length === 0 && <div className="stock-empty-state"><p>{query ? '一致する在庫はありません。' : `${location}の在庫はありません。`}</p>{!query&&locations.some(place=>place!==location&&(locationCounts.get(place)??0)>0)&&<div className="button-row" role="group" aria-label="在庫のある保存場所">{locations.filter(place=>place!==location&&(locationCounts.get(place)??0)>0).map(place=><button type="button" key={place} onClick={()=>revealPlace(place)}>{place}に{locationCounts.get(place)}件あります ›</button>)}</div>}</div>}
      <button type="button" className="primary" disabled={readOnly} ref={addButton} onClick={event => openEditor('new',event.currentTarget)}>＋ 在庫追加</button>
      {savedNotice&&<p ref={saveResult} tabIndex={-1} role="status">{savedNotice.text}{savedNotice.quickZero&&!showEmpty&&'一覧で確認するには「0 gのロットを表示」を選んでください。'}</p>}
      <label>在庫の食材名を検索<input type="search" value={search} placeholder="すべての保存場所から探す"
        onChange={(event) => {setSearch(event.currentTarget.value);setSavedNotice(null)}} /></label>
      {query && <div className="button-row">
        <p role="status">すべての保存場所で {lots.length} 件</p>
        <button type="button" onClick={() => revealPlace(location)}>在庫検索をクリア</button>
      </div>}
      <p className="muted">件数は表示対象の在庫ロット数です。期限は商品表示と保存状態を確認してください。日付を過ぎた在庫は献立に割り当てません。</p>
      <label className="check"><input type="checkbox" checked={showEmpty} onChange={(event) => {setShowEmpty(event.currentTarget.checked);setSavedNotice(null)}} /> 0 gのロットを表示</label>
      <ul className="clean-list">{lots.map((lot) => <li className="summary-row" key={lot.id}>
        <div>
          <strong>{foods[lot.foodId].name}</strong>
          <p>{query && `${lot.location} ／ `}{lot.grams === null ? '数量不明' : `${lot.grams} g（${lot.measured ? '実測' : '概算'}）`}</p>
          <p>{lot.expiry ? `${lot.expiry.kind} ${formatDay(lot.expiry.date)}` : '期限未入力'}{lot.opened && ' ／ 開封 ' + formatDay(lot.opened)}</p>
          {lot.measurement && <p>登録時 {lot.measurement.amount} {lot.measurement.unit}（{lot.measurement.gramsPerUnit} g/{lot.measurement.unit}）</p>}
          <details>
            <summary>在庫の目安を変更</summary>
            <p className="muted">1パック {state.settings.packs[lot.foodId]??foods[lot.foodId].pack} gを基準に、現在量を下の目安に置き換えます。</p>
            <div className="button-row">{[
              { name: '十分', fraction: 1 }, { name: '半分', fraction: 0.5 },
              { name: '少ない', fraction: 0.25 }, { name: 'なし', fraction: 0 },
              { name: '不明', fraction: null },
            ].map(({ name, fraction }) => {
              const id='stock-quick-'+lot.id+'-'+name
              const grams=fraction===null?null:(state.settings.packs[lot.foodId]??foods[lot.foodId].pack)*fraction
              return <button key={name} type="button" aria-label={name} aria-describedby={id} disabled={readOnly||quickSaving||Boolean(edit&&edit!=='new'&&edit.id===lot.id)} onClick={() => void adjustStock(lot,fraction)}>
                {name}<small className="purchase-estimate" id={id}>{grams===null?'数量不明に変更':grams+' gに変更'}</small>
              </button>
            })}</div>
            {quickIssue?.id===lot.id&&<p className="notice error" role="alert">在庫の変更を確認できませんでした。{quickIssue.message}</p>}
            {edit&&edit!=='new'&&edit.id===lot.id&&<p className="muted">この在庫は編集中です。数量は編集欄で変更してください。</p>}
          </details>
          {lot.expiry && lot.expiry.date < today && <p className="notice">表示日を経過</p>}
          {lot.expiry?.date === today && <p className="notice">表示日は今日</p>}
        </div>
        <button type="button" disabled={readOnly} ref={button=>{
          if(button)editButtons.current.set(lot.id,button)
          else editButtons.current.delete(lot.id)
        }} onClick={event => openEditor(lot,event.currentTarget)} aria-label={foods[lot.foodId].name + 'の在庫を編集'}>編集</button>
      </li>)}</ul>
    </section>
    <section className="panel">
      <h2>期限と使い切りの確認</h2>
      <p>今後7日以内に表示期限を迎え、予定後も残る可能性：{atRisk.length} ロット ／ 表示日経過：{forecast.filter(r=>r.passed).length} ロット</p>
      <p className="muted">全保存場所を対象に、登録済みの未調理献立・追加購入予定へ期限順に割り当てた試算です。実際の在庫は変更しません。期限未登録の食材は対象外です。開封・保存状態によっては表示日より前でも食べられない場合があります。</p>
      {forecast.length===0&&<p>この期間に表示期限のある残存在庫はありません。</p>}
      <details id="stock-expiry"><summary>期限別の内訳（{forecast.length}件）</summary>
      <ul className="clean-list">{forecast.map(({lot,left,assigned,passed})=><li className="summary-row" key={lot.id} id={lot.id===firstUpcoming?'stock-expiry-upcoming':undefined} tabIndex={lot.id===firstUpcoming?-1:undefined}>
        <div><strong>{foods[lot.foodId].name}</strong><p>{lot.location} ／ {lot.expiry!.kind} {formatDay(lot.expiry!.date)}</p>
        {passed?<p className="notice">表示日経過・献立割当対象外</p>:left===null?<p>数量不明・要確認</p>:<p>予定割当 {assigned} g ／ 期限までの残り見込み {left} g{left===0?'（予定上は使い切り）':''}</p>}
        </div><button type="button" disabled={readOnly} onClick={event=>openEditor(lot,event.currentTarget,lot.location)}>数量・期限を確認</button>
      </li>)}</ul></details>
      <p className="muted">期限が近い食材は献立の「冷蔵庫・食材から料理を探す」で優先表示できます。消費期限を過ぎた食品の使用は勧めません。</p>
    </section>
    {edit && <section className="panel" ref={editPanel} tabIndex={-1}>
      <h2>{edit === 'new' ? '在庫を追加' : '在庫を編集'}</h2>
      {readOnly&&<p role="status">接続が回復するまで在庫は保存できません。画面を閉じない限り編集中の内容は保持します。</p>}
      {staleEdit&&<div className="notice"><p role="alert">{latestEdit?'共有データの在庫が更新されました。入力内容は保持しています。':'編集中の在庫が見つかりません。入力内容を控えて閉じてください。'}</p>
        {latestEdit&&<button type="button" disabled={readOnly} onClick={reloadEdit}>最新の在庫を読み込む</button>}</div>}
      <LotForm key={(edit === 'new' ? edit : edit.id)+':'+editGeneration} initial={edit === 'new' ? undefined : edit} stale={staleEdit} readOnly={readOnly}
        packs={state.settings.packs} commit={commit} dirty={dirty} onDirtyChange={onDirtyChange} done={finishEditor} cancel={cancelEditor} />
    </section>}
  </>
}
