import {useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {activityKinds,activityLabels,activityDaySchema,activityTarget,type ActivityDay} from '../domain/activity'
import {targetText} from '../domain/targets'
import {addDays,formatDay} from '../domain/dates'
import type {Member} from '../domain/state'
import type {Commit} from '../data/useHousehold'
import { HealthActivityImport } from './HealthActivityImport'
const activityInput=(row?:ActivityDay)=>({kind:row?.kind??'usual',extra:String(row?.extraKcal??0)})
export function Activity({member,today,week,commit,onDraftChange}:{member:Member;today:string;week:string;commit:Commit;onDraftChange:(dirty:boolean)=>void}){
 const [date,setDate]=useState(today)
 const [baselineRow,setBaselineRow]=useState(()=>member.activityDays?.find(r=>r.date===today))
 const baseline=activityInput(baselineRow)
 const [kind,setKind]=useState(baseline.kind)
 const [extra,setExtra]=useState(baseline.extra)
 const dirty=kind!==baseline.kind||extra!==baseline.extra
 const [healthDraft,setHealthDraft]=useState(false)
 // Publish the draft guard before the browser can process another interaction.
 useLayoutEffect(()=>{onDraftChange(dirty||healthDraft)},[dirty,healthDraft,onDraftChange])
 useLayoutEffect(()=>()=>onDraftChange(false),[onDraftChange])
 const [busy,setBusy]=useState(false)
 const pending=useRef(false)
 const [error,setError]=useState('')
 const rows=member.activityDays??[]
 const base=member.nutritionTargets?.kcal
 const canAdjust=!!base&&base.kind!=='max'
 const current=rows.find(r=>r.date===date)
 const stale=JSON.stringify(current)!==JSON.stringify(baselineRow)
 function openDate(day:string){
  const row=rows.find(r=>r.date===day),input=activityInput(row)
  setDate(day);setKind(input.kind);setExtra(input.extra);setBaselineRow(row);setError('')
 }
 function selectDate(day:string,reopen=false){
  if(pending.current)return false
  if(day===date&&!reopen)return true
  if(dirty&&!window.confirm('未保存の活動入力があります。破棄して対象日を開きますか？'))return false
  openDate(day)
  return true
 }
 async function write(row:ActivityDay|null){
  if(pending.current||stale)return
  // The form was populated from this record, not from the latest render.
  const previous=baselineRow
  pending.current=true;setBusy(true);setError('')
  try{
   const ok=await commit(state=>{
    const own=state.members.find(m=>m.id===member.id)
    if(!own)throw Error('メンバーが見つかりません。')
    const old=own.activityDays??[]
    if(JSON.stringify(old.find(r=>r.date===date))!==JSON.stringify(previous))throw Error('別の端末で変更されました。日付を選び直してください。')
    if(row&&!previous&&old.length>=365)throw Error('活動記録の上限365件です。不要な記録を整理してください。')
    if(row&&row.extraKcal>0&&(!own.nutritionTargets?.kcal||own.nutritionTargets.kcal.kind==='max'))throw Error('エネルギーの下限または範囲目標を設定してください。')
    const updated=[...old.filter(r=>r.date!==date),...(row?[row]:[])].sort((a,b)=>a.date.localeCompare(b.date))
    return {state:{...state,members:state.members.map(m=>m.id===member.id?{...m,activityDays:updated}:m)}}
   })
   if(!ok)setError('保存できませんでした。画面のエラーを確認してください。')
   else{
    const input=activityInput(row??undefined)
    setKind(input.kind);setExtra(input.extra);setBaselineRow(row??undefined)
   }
  }finally{pending.current=false;setBusy(false)}
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const parsed=activityDaySchema.safeParse({date,kind,extraKcal:canAdjust?Number(extra):0})
  if(!parsed.success){setError('日付・活動区分・追加エネルギー（0〜1000の整数）を確認してください。');return}
  void write(parsed.data)
 }
 const adjusted=activityTarget(member,'kcal',date)
 return <section>
 <h3>活動量と日別エネルギー目標</h3>
 <p className="muted">通常日の目標に、自分で設定した追加摂取目標を上乗せします。消費カロリーそのものではありません。活動データから本人指定の条件で試算できますが、目標は自動変更しません。上限のみの目標は変更しません。</p>
 <HealthActivityImport onDraftChange={setHealthDraft} today={today} onDate={selectDate} target={base} goal={member.wellness?.goal??'unspecified'} onScenario={(day,value)=>{
  if(!canAdjust||pending.current)return
  if(!window.confirm('活動フォームの未保存入力を試算値で置き換えますか？ 保存は別操作です。'))return
  openDate(day);setExtra(String(value))
 }}/>
 <form className="stacked-form" onSubmit={submit}>
 {stale&&<div className="notice">
  <p role="alert">この日の活動記録が別の画面で変更されました。編集中の入力は保持しています。</p>
  <button type="button" disabled={busy} onClick={()=>selectDate(date,true)}>最新の活動記録を読み込む</button>
 </div>}
 <label>対象日<input type="date" required disabled={busy} value={date} onChange={e=>{if(!selectDate(e.currentTarget.value))e.currentTarget.value=date}}/></label>
 <label>活動区分<select disabled={busy} value={kind} onChange={e=>setKind(e.currentTarget.value as ActivityDay['kind'])}>{activityKinds.map(k=><option key={k} value={k}>{activityLabels[k]}</option>)}</select></label>
 <label>通常日からの追加摂取目標（kcal）<input type="number" min={0} max={1000} step={1} required disabled={busy||!canAdjust} value={canAdjust?extra:'0'} onChange={e=>setExtra(e.currentTarget.value)}/></label>
 <p>通常日の設定：{base?targetText(base,'kcal'):'未設定'} ／ 保存済みの日別目標：{adjusted?targetText(adjusted,'kcal'):'未設定'}</p>
 {!canAdjust&&<p className="muted">上乗せには設定でエネルギーの下限または範囲目標を登録してください。</p>}
 {busy&&<p role="status">活動記録を保存中です。</p>}
 <div className="button-row"><button type="submit" className="primary" disabled={busy||stale}>活動記録を保存</button>{current&&<button type="button" disabled={busy||stale} onClick={()=>{if(window.confirm('この日の活動記録を削除しますか？'))void write(null)}}>削除</button>}</div>
 </form>
 {error&&<p className="notice error" role="alert">{error}</p>}
 <p className="muted">週の活動記録（本人専用・最大365日）。共有献立の候補選択に反映しますが、記録自体は相手に共有しません。分量は自動変更しません。</p>
 {rows.filter(r=>r.date>=week&&r.date<=addDays(week,6)).map(r=><div key={r.date} className="button-row"><span>{formatDay(r.date)} {activityLabels[r.kind]} ／ 設定 +{r.extraKcal} kcal</span><button type="button" disabled={busy} onClick={()=>selectDate(r.date,true)}>編集</button></div>)}
 </section>
}
