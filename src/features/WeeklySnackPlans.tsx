import { useState, type FormEvent } from 'react'
import { foods, type FoodId } from '../domain/catalog'
import { formatDay, weekDates } from '../domain/dates'
import { addSnackPlans, canUseSnack, easyFoods, removeSnackPlan, type SnackPlan } from '../domain/snackPlans'
import type { Member, State } from '../domain/state'
import type { Commit } from '../data/useHousehold'
import type { HouseholdMember } from '../data/sharedState'

export function WeeklySnackPlans({state,commit,week,today,cloudMember}:{state:State;commit:Commit;week:string;today:string;cloudMember?:HouseholdMember}){
 const members=state.members.filter(m=>m.active)
 const [selected,setSelected]=useState<Member['id']|undefined>(cloudMember??members[0]?.id)
 const member=members.find(m=>m.id===(cloudMember??selected))??members[0]
 const dates=weekDates(week)
 return <details className="panel"><summary>補食・主食の追加購入予定</summary>
  <p>通常の献立とは別に用意する量だけ登録します。2人の予定は共有され、通常の献立と同じ在庫から不足分を計算します。栄養目標や実食記録は共有しません。</p>
  {!cloudMember&&<label>対象者<select value={member?.id??''} onChange={e=>setSelected(e.currentTarget.value as Member['id'])}>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
  {member&&<SnackPlanForm key={member.id+week+today} member={member} dates={dates} today={today} commit={commit}/>}
  {members.map(m=><section key={m.id}><h3>{m.name}の追加予定</h3>
   {(m.snackPlans??[]).filter(row=>dates.includes(row.date)).sort((a,b)=>a.date.localeCompare(b.date)).map(row=><div className="button-row" key={row.date+row.foodId}>
    <span>{formatDay(row.date,true)} {foods[row.foodId].name} {row.grams}g{row.date<today?'（過去・買い物対象外）':!canUseSnack(m,row.foodId)?'（食事制約により対象外）':''}</span>
    {m.id===member?.id&&<button type="button" onClick={()=>{if(window.confirm('この追加予定を取り消しますか？'))void commit(latest=>({state:removeSnackPlan(latest,m.id,row)}))}}>取消</button>}
   </div>)}
   {!(m.snackPlans??[]).some(row=>dates.includes(row.date))&&<p>追加予定なし</p>}
  </section>)}
 </details>
}

function SnackPlanForm({member,dates,today,commit}:{member:Member;dates:string[];today:string;commit:Commit}){
 const [food,setFood]=useState<FoodId|''>('')
 const [grams,setGrams]=useState('100')
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const [checked,setChecked]=useState(dates.filter(date=>date>=today))
 const choices=easyFoods.filter(id=>canUseSnack(member,id))
 const existing=(row:SnackPlan)=>row.foodId===food&&checked.includes(row.date)
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||!food)return
  setIssue('')
  if(!window.confirm('選択した日の追加購入予定を共有しますか？'))return
  setBusy(true)
  try{
   const ok=await commit(latest=>({state:addSnackPlans(latest,member.id,food,Number(grams),checked,today),message:'追加購入予定を登録しました。'}))
   if(ok){setChecked([]);setIssue('登録しました。')}else setIssue('登録できませんでした。重複や入力値を確認してください。')
  }finally{setBusy(false)}
 }
 return <form className="stacked-form" onSubmit={save}>
  <label>追加する食材<select value={food} disabled={busy} onChange={e=>setFood(e.currentTarget.value as FoodId|'')} required><option value="">選択する</option>{choices.map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
  <label>1日当たりの可食部（g）<input type="number" required min={10} max={250} step={0.25} value={grams} disabled={busy} onChange={e=>setGrams(e.currentTarget.value)}/></label>
  <fieldset disabled={busy}><legend>追加する日</legend>{dates.filter(date=>date>=today).map(date=><label key={date} className="check"><input type="checkbox" checked={checked.includes(date)} onChange={e=>{const selected=e.currentTarget.checked;setChecked(old=>selected?[...old,date]:old.filter(d=>d!==date))}}/>{formatDay(date,true)}</label>)}</fieldset>
  <p>選択 {checked.length}日 ／ 合計 {checked.length*(Number(grams)||0)}g。予定登録では在庫・実食記録を変更しません。</p>
  {(member.snackPlans??[]).some(existing)&&<p>同じ日・食材の予定が存在します。変更は既存予定を取り消してから登録してください。</p>}
  <button type="submit" disabled={busy||!food||!checked.length||(member.snackPlans??[]).some(existing)}>追加購入予定を登録</button>
  {issue&&<p role="status">{issue}</p>}
 </form>
}
