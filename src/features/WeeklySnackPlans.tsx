import { useEffect, useId, useState, type FormEvent } from 'react'
import { foods, type FoodId } from '../domain/catalog'
import { addDays, formatDay, weekDates } from '../domain/dates'
import { addSnackPlans, canUseSnack, easyFoods, removeSnackPlan, repeatSnackDates, cancelFutureSnackPlans } from '../domain/snackPlans'
import type { Member, State } from '../domain/state'
import type { Commit } from '../data/useHousehold'
import type { HouseholdMember } from '../data/sharedState'

export function WeeklySnackPlans({state,commit,week,today,cloudMember,onDraftChange}:{state:State;commit:Commit;week:string;today:string;cloudMember?:HouseholdMember;onDraftChange:(key:string,dirty:boolean)=>void}){
 const members=state.members.filter(m=>m.active)
 const [selected,setSelected]=useState<Member['id']|undefined>(cloudMember??members[0]?.id)
 const member=members.find(m=>m.id===(cloudMember??selected))??members[0]
 const dates=weekDates(week)
 const draftKey='snack-plan:'+week
 const [dirtyKey,setDirtyKey]=useState<string|null>(null)
 const dirty=dirtyKey===draftKey
 const [cancelIssue,setCancelIssue]=useState<string|null>(null)
 const cancellationMessage='取り消しを確認できませんでした。予定と画面上部のエラーを確認してから、必要なら再試行してください。'
 async function cancel(key:string,question:string,update:Parameters<Commit>[0]){
  if(!window.confirm(question))return
  setCancelIssue(null)
  if(!await commit(update))setCancelIssue(key)
 }
 useEffect(()=>()=>onDraftChange(draftKey,false),[draftKey,onDraftChange])
 function markDirty(value:boolean){
  setDirtyKey(value?draftKey:null)
  onDraftChange(draftKey,value)
 }
 return <details id="snack-plans" className="panel"><summary>補食・主食の追加購入予定</summary>
  <p>通常の献立とは別に用意する量だけ登録します。2人の予定は共有され、通常の献立と同じ在庫から不足分を計算します。栄養目標や実食記録は共有しません。</p>
  {!cloudMember&&<label>対象者<select value={member?.id??''} onChange={e=>{
    const next=e.currentTarget.value as Member['id']
    if(dirty&&!window.confirm('未保存の追加購入予定があります。破棄して対象者を変更しますか？'))return
    markDirty(false);setSelected(next)
  }}>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
  {member&&<SnackPlanForm key={member.id+week} member={member} dates={dates} today={today} commit={commit} onDirtyChange={markDirty}/>}
  {members.map(m=><section key={m.id}><h3>{m.name}の追加予定</h3>
   {(m.snackPlans??[]).filter(row=>dates.includes(row.date)).sort((a,b)=>a.date.localeCompare(b.date)).map(row=>{
    const key=JSON.stringify([m.id,row.foodId,row.date])
    return <div key={key} className="button-row">
      <span>{formatDay(row.date,true)} {foods[row.foodId].name} {row.grams}g{row.date<today?'（過去・買い物対象外）':!canUseSnack(m,row.foodId)?'（食事制約により対象外）':''}</span>
      {m.id===member?.id&&<button type="button" onClick={()=>void cancel(key,'この追加予定を取り消しますか？',latest=>({state:removeSnackPlan(latest,m.id,row)}))}>取消</button>}
      {cancelIssue===key&&<p className="notice error" role="alert">{cancellationMessage}</p>}
    </div>
   })}
   {!(m.snackPlans??[]).some(row=>dates.includes(row.date))&&<p>追加予定なし</p>}
   {m.id===member?.id&&easyFoods.filter(id=>(m.snackPlans??[]).some(r=>r.foodId===id&&r.date>=today)).map(id=>{
    const expected=(m.snackPlans??[]).filter(r=>r.foodId===id&&r.date>=today)
    const key=JSON.stringify([m.id,id,'all',week])
    return <div key={id}>
     <button type="button" onClick={()=>void cancel(key,foods[id].name+'の今日以降の予定'+expected.length+'件をすべて取り消しますか？',latest=>({state:cancelFutureSnackPlans(latest,m.id,id,today,expected)}))}>{foods[id].name}の今後の予定を一括取消（{expected.length}件）</button>
     {cancelIssue===key&&<p className="notice error" role="alert">{cancellationMessage}</p>}
    </div>
   })}
  </section>)}
 </details>
}

function SnackPlanForm({member,dates,today,commit,onDirtyChange}:{member:Member;dates:string[];today:string;commit:Commit;onDirtyChange:(dirty:boolean)=>void}){
 const conflictId=useId()
 const [food,setFood]=useState<FoodId|''>('')
 const [grams,setGrams]=useState('100')
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const [weeks,setWeeks]=useState(1)
 const lastDay=addDays(today,90)
 const selectableDays=dates.filter(date=>date>=today&&date<=lastDay)
 // An untouched form follows the current date; freeze selected days on the first edit.
 const [selectedDates,setSelectedDates]=useState<string[]|null>(null)
 const checked=selectedDates??selectableDays
 const pastSelection=checked.filter(date=>date<today).length
 const choices=easyFoods.filter(id=>canUseSnack(member,id))
 const amount=Number(grams)
 const validAmount=Number.isFinite(amount)&&amount>=10&&amount<=250&&Number.isInteger(amount*4)
 const validFood=!!food&&choices.some(id=>id===food)
 let expanded:string[]=[]
 try{expanded=repeatSnackDates(checked,weeks,today)}catch{/* invalid range */}
 const selectedDays=new Set(expanded)
 const conflicts=(member.snackPlans??[]).filter(row=>row.foodId===food&&selectedDays.has(row.date)).map(row=>row.date).sort()
 const firstConflicts=conflicts.slice(0,3).map(date=>formatDay(date,true)).join('、')
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||!food||!validFood||!validAmount||!expanded.length||conflicts.length>0)return
  setIssue('')
  if(!window.confirm('選択した曜日・期間の追加購入予定を共有しますか？'))return
  setBusy(true)
  try{
   const ok=await commit(latest=>({state:addSnackPlans(latest,member.id,food,amount,checked,today,weeks),message:'追加購入予定を登録しました。'}))
   if(ok){setSelectedDates([]);onDirtyChange(false);setIssue('登録しました。')}else setIssue('登録できませんでした。重複や入力値を確認してください。')
  }finally{setBusy(false)}
 }
 return <form className="stacked-form" onChangeCapture={()=>{setSelectedDates(old=>old??selectableDays);onDirtyChange(true)}} onSubmit={save}>
  <label>追加する食材<select value={food} disabled={busy} onChange={e=>setFood(e.currentTarget.value as FoodId|'')} required><option value="">選択する</option>{choices.map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
  <label>1日当たりの可食部（g）<input type="number" required min={10} max={250} step={0.25} value={grams} disabled={busy} onChange={e=>setGrams(e.currentTarget.value)}/></label>
  <fieldset disabled={busy}><legend>追加する日</legend>
   {selectableDays.length>0?<div className="button-row">
    <button type="button" disabled={!pastSelection&&checked.length===selectableDays.length} onClick={()=>{setSelectedDates(selectableDays);onDirtyChange(true)}}>この週をすべて選択</button>
    <button type="button" disabled={checked.length===0} onClick={()=>{setSelectedDates([]);onDirtyChange(true)}}>選択をすべて解除</button>
   </div>:<p>この週に追加できる日はありません。今日から90日以内の週を選んでください。</p>}
   {pastSelection>0&&<div className="notice">
    <p role="status">選択した日付のうち、過ぎた日が{pastSelection}件あります。取り除いてから登録してください。</p>
    <button type="button" onClick={()=>{setSelectedDates(checked.filter(date=>date>=today));onDirtyChange(true)}}>過ぎた日を選択から外す</button>
   </div>}
   {selectableDays.map(date=><label key={date} className="check"><input type="checkbox" checked={checked.includes(date)} onChange={e=>{const selected=e.currentTarget.checked;setSelectedDates(old=>{const days=old??selectableDays;return selected?[...days,date]:days.filter(d=>d!==date)})}}/>{formatDay(date,true)}</label>)}
  </fieldset>
  <label>繰り返し期間<select value={weeks} aria-describedby={conflicts.length>0?conflictId:undefined} disabled={busy} onChange={e=>setWeeks(Number(e.currentTarget.value))}>{[1,2,4,8,12].map(n=><option key={n} value={n}>{n}週間</option>)}</select></label>
  {checked.length>0&&!pastSelection&&!expanded.length&&<p>今日から90日以内に収まる期間を選択してください。</p>}
  {food&&!validFood&&<p role="status">食事制約が変わりました。追加する食材を選び直してください。</p>}
  {!validAmount&&<p role="status">1日当たりの可食部は10〜250gの範囲で、0.25g刻みで入力してください。</p>}
  <p>合計 {expanded.length}日 ／ {validAmount?expanded.length*amount+"g":"数量未確定"}。期間終了後は自動延長しません。予定登録では在庫・実食記録を変更しません。</p>
  {conflicts.length>0&&<p id={conflictId} role="status">重複する日：{firstConflicts}{conflicts.length>3?' ほか'+(conflicts.length-3)+'日':''}。既存の予定を残すには、追加する日や繰り返し期間を調整してください。</p>}
  <button type="submit" disabled={busy||!validFood||!validAmount||!expanded.length||conflicts.length>0}>追加購入予定を登録</button>
  {issue&&<p role="status">{issue}</p>}
 </form>
}
