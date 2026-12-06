import {useRef,useState,type FormEvent} from 'react'
import {goalKinds,goalLabels,wellnessSchema,weightRecordSchema,putWeight,weightSummary,type Wellness} from '../domain/wellness'
import {formatDay} from '../domain/dates'
import type {Member} from '../domain/state'
import type {Commit} from '../data/useHousehold'

const empty=():Wellness=>({goal:'unspecified',weights:[]})
export function WellnessSettings({member,today,commit,onDraftChange}:{member:Member;today:string;commit:Commit;onDraftChange:(dirty:boolean)=>void}){
 const profile=member.wellness??empty()
 const [date,setDate]=useState(today)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const summary=weightSummary(profile.weights,today)
 const selected=profile.weights.find(r=>r.date===date)
 const [goalBase,setGoalBase]=useState<Pick<Wellness,'goal'|'targetKg'>|null>(null)
 const [weightBase,setWeightBase]=useState<{kg:number|undefined}|null>(null)
 const shownGoal=goalBase??profile
 const shownKg=weightBase?weightBase.kg:selected?.kg
 const goalConflict=Boolean(goalBase&&(goalBase.goal!==profile.goal||goalBase.targetKg!==profile.targetKg))
 const weightConflict=Boolean(weightBase&&weightBase.kg!==selected?.kg)
 const drafts=useRef({goal:false,weight:false})
 function markDraft(kind:'goal'|'weight',dirty:boolean){
  drafts.current[kind]=dirty
  if(kind==='goal')setGoalBase(base=>dirty?(base??{goal:profile.goal,targetKg:profile.targetKg}):null)
  else setWeightBase(base=>dirty?(base??{kg:selected?.kg}):null)
  onDraftChange(drafts.current.goal||drafts.current.weight)
 }
 function changedNumber(form:HTMLFormElement,name:string,saved:number|undefined){
  const field=form.elements.namedItem(name)
  return field instanceof HTMLInputElement&&(field.validity.badInput||(field.value===''?saved!==undefined:Number(field.value)!==saved))
 }
 function selectDate(next:string){
  if(!next||next===date)return false
  if(drafts.current.weight&&!window.confirm('入力中の体重を破棄して測定日を切り替えますか？'))return false
  markDraft('weight',false)
  setDate(next)
  return true
 }
 async function save(next:Wellness,kind:'goal'|'weight'){
  if(busy||(kind==='goal'?goalConflict:weightConflict))return
  setBusy(true);setError('')
  try{
   const valid=wellnessSchema.safeParse(next)
   if(!valid.success){setError('目標または記録の入力を確認してください。');return}
   const ok=await commit(state=>{
    const own=state.members.find(m=>m.id===member.id)
    if(!own||JSON.stringify(own.wellness??empty())!==JSON.stringify(profile))throw Error('別の端末で変更されました。最新の記録を確認してください。')
    return {state:{...state,members:state.members.map(m=>m.id===member.id?{...m,wellness:valid.data}:m)}}
   })
   if(!ok)setError('保存できませんでした。画面のエラーを確認してください。')
   else markDraft(kind,false)
  }finally{setBusy(false)}
 }
 function goalSubmit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=new FormData(e.currentTarget),value=String(f.get('targetKg')??'').trim()
  const parsed=wellnessSchema.safeParse({...profile,goal:f.get('goal'),targetKg:value?Number(value):undefined})
  if(goalConflict)return
  if(!parsed.success){setError('目標体重は1〜500kg、0.1kg単位で入力してください。');return}
  void save(parsed.data,'goal')
 }
 function weightSubmit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  const parsed=weightRecordSchema.safeParse({date,kg:Number(f.get('kg'))})
  if(weightConflict)return
  if(!parsed.success||date>today){setError('体重と日付を確認してください。未来の体重は登録できません。');return}
  if(!selected&&profile.weights.length>=365){setError('365件の上限に達しました。必要な記録をバックアップしてから整理してください。');return}
  void save(putWeight(profile,parsed.data),'weight')
 }
 function loadLatest(kind:'goal'|'weight'){
  if(!window.confirm('入力を破棄し、最新の保存内容を読み込みますか？'))return
  setError('')
  markDraft(kind,false)
 }
 const fmt=(n:number|null)=>n===null?'記録不足':n.toFixed(1)+' kg'
 return <section>
  <h3>体重と生活目標（本人専用）</h3>
  <p className="muted">記録と目標の管理用です。体重や目標から摂取量を自動で増減させません。必要な栄養目標は設定画面で確認して登録してください。</p>
  <form className="stacked-form" key={JSON.stringify([shownGoal.goal,shownGoal.targetKg])} onSubmit={goalSubmit} onChange={e=>{const form=e.currentTarget;markDraft('goal',new FormData(form).get('goal')!==shownGoal.goal||changedNumber(form,'targetKg',shownGoal.targetKg))}}>
   <label>生活目標<select name="goal" defaultValue={shownGoal.goal}>{goalKinds.map(k=><option key={k} value={k}>{goalLabels[k]}</option>)}</select></label>
   <label>目標体重（kg・任意）<input name="targetKg" type="number" min={1} max={500} step={0.1} defaultValue={shownGoal.targetKg??''}/></label>
   {goalConflict&&<p role="status" className="notice">別の画面で生活目標が更新されました。入力は残っています。最新の内容を確認してください。</p>}
   <button type="submit" disabled={busy||goalConflict}>生活目標を保存</button>
   {goalConflict&&<button type="button" disabled={busy} onClick={()=>loadLatest('goal')}>最新の生活目標を読み込む</button>}
  </form>
  <p>最新体重：{summary.latest?summary.latest.kg.toFixed(1)+' kg（'+formatDay(summary.latest.date)+'）':'未記録'}</p>
  <p>直近7日平均：{fmt(summary.current)} ／ 前の7日平均：{fmt(summary.previous)} ／ 変化：{summary.change===null?'記録不足':(summary.change>0?'+':'')+summary.change.toFixed(1)+' kg'}</p>
  <p className="muted">それぞれの期間に3日以上の記録がある場合だけ平均・変化を表示します。</p>
  <form className="stacked-form" onSubmit={weightSubmit} onChange={e=>{if(e.target instanceof HTMLInputElement&&e.target.name==='kg')markDraft('weight',changedNumber(e.currentTarget,'kg',shownKg))}}>
   <label>測定日<input type="date" required max={today} value={date} onChange={e=>{if(!selectDate(e.currentTarget.value))e.currentTarget.value=date}}/></label>
   <label>測定体重（kg）<input key={date+':'+(shownKg??'')} name="kg" type="number" min={1} max={500} step={0.1} required defaultValue={shownKg??''}/></label>
   {weightConflict&&<p role="status" className="notice">別の画面でこの日の体重が更新されました。入力は残っています。最新の内容を確認してください。</p>}
   <div className="button-row"><button type="submit" disabled={busy||weightConflict}>体重を保存</button>
   {weightConflict&&<button type="button" disabled={busy} onClick={()=>loadLatest('weight')}>最新の体重を読み込む</button>}{selected&&<button type="button" disabled={busy||weightConflict} onClick={()=>{if(window.confirm('この日の体重記録を削除しますか？'+(drafts.current.weight?' 入力中の体重も破棄します。':'')))void save({...profile,weights:profile.weights.filter(r=>r.date!==date)},'weight')}}>記録を削除</button>}</div>
  </form>
  {error&&<p className="notice error" role="alert">{error}</p>}
  <details><summary>体重の記録（{profile.weights.length}件・最大365件）</summary>{[...profile.weights].sort((a,b)=>b.date.localeCompare(a.date)).map(r=><div key={r.date} className="button-row"><span>{formatDay(r.date)} {r.kg.toFixed(1)} kg</span><button type="button" disabled={busy} onClick={()=>selectDate(r.date)}>編集</button></div>)}</details>
 </section>
}
