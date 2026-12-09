import {useEffect,useState,type ChangeEvent,type FormEvent} from 'react'
import {tools,type Meal} from '../domain/catalog'
import {externalPlanSchema,type ExternalPlan} from '../domain/externalPlan'
import type {State} from '../domain/state'
export function ExternalPlanPicker({state,meal,onDraftChange,apply}:{state:State;meal:Meal;onDraftChange:(dirty:boolean)=>void;apply:(snapshot:ExternalPlan)=>Promise<boolean>}){
 const [selected,setSelected]=useState('')
 const [issue,setIssue]=useState('')
 const [usedTools,setUsedTools]=useState<(typeof tools[number])[]>([])
 const [minutes,setMinutes]=useState('')
 const [confirmedSignature,setConfirmedSignature]=useState('')
 const [appliedConditions,setAppliedConditions]=useState('')
 const conditions=JSON.stringify([selected,minutes,usedTools])
 const dirty=(minutes!==''||usedTools.length>0)&&conditions!==appliedConditions
 useEffect(()=>{onDraftChange(dirty)},[dirty,onDraftChange])
 useEffect(()=>()=>onDraftChange(false),[onDraftChange])
 const drafts=state.externalRecipeDrafts??[]
 const draft=drafts.find(d=>d.id===selected)
 const missing=Boolean(selected&&!draft)
 const validMinutes=Number.isInteger(Number(minutes))&&Number(minutes)>=1&&Number(minutes)<=240
 const signature=draft&&validMinutes?JSON.stringify([draft,meal,Number(minutes),usedTools]):''
 const confirmed=signature!==''&&confirmedSignature===signature
 if(!drafts.length&&!missing)return null
 function resetSelection(id:string){
  setSelected(id);setConfirmedSignature('');setAppliedConditions('');setMinutes('');setUsedTools([]);setIssue('')
 }
 function select(e:ChangeEvent<HTMLSelectElement>){
  const input=e.currentTarget
  if(input.value===selected)return
  if(dirty&&
     !window.confirm('未登録の外部レシピの調理条件があります。破棄して別のレシピを選びますか？')){
   input.value=selected
   return
  }
  resetSelection(input.value)
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setIssue('')
  if(!draft||!confirmed)return
  const parsed=externalPlanSchema.safeParse({id:'external-'+crypto.randomUUID(),draft,minutes:Number(minutes),tools:usedTools,meal})
  if(!parsed.success){setIssue('調理時間を確認してください。1人前の各材料が整数gになるよう材料メモを調整する必要があります。');return}
  if(window.confirm('この献立の料理・副菜等を置き換えますか？材料は登録時点の値を保存します。')&&await apply(parsed.data))setAppliedConditions(conditions)
 }
 return <details><summary>登録した外部レシピを献立へ</summary>
 <form className="stacked-form" onSubmit={e=>void submit(e)}>
 <label>登録レシピ<select value={selected} required onChange={select}><option value="">選択してください</option>{missing&&<option value={selected}>選択中のレシピ（削除済み）</option>}{drafts.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label>
 {missing&&<div className="notice">
  <p role="alert">選択中のレシピが削除されました。調理条件は確認できますが、献立には登録できません。</p>
  <button type="button" onClick={()=>{if(!dirty||window.confirm('未登録の調理条件を破棄しますか？'))resetSelection('')}}>この調理条件を破棄</button>
 </div>}
 {(draft||missing)&&<>
 {draft&&<p><a href={draft.url} target="_blank" rel="noreferrer noopener">元のレシピを確認</a></p>}
 <p className="muted">食材を省略すると栄養・買い物・アレルギー判定が不正確になります。全材料と商品表示を確認し、未対応食材を含む場合は登録しないでください。調理時間と必要な加熱器具も確認してください。</p>
 <label>調理時間（分）<input key={selected} name="minutes" readOnly={missing} type="number" min={1} max={240} step={1} value={minutes} onChange={e=>{setMinutes(e.currentTarget.value);setConfirmedSignature('')}} required/></label>
 <fieldset disabled={missing}><legend>必要な加熱器具（不要なら未選択）</legend>{tools.map(t=><label className="check" key={t}><input type="checkbox" checked={usedTools.includes(t)} onChange={e=>{const checked=e.currentTarget.checked;setUsedTools(old=>checked?[...old,t]:old.filter(x=>x!==t));setConfirmedSignature('')}}/>{t}</label>)}</fieldset>
 <label className="check"><input type="checkbox" required disabled={!signature} checked={confirmed} onChange={e=>setConfirmedSignature(e.currentTarget.checked?signature:'')}/>全材料・正味量・原材料表示・調理条件を確認した</label>
 <button type="submit" disabled={!confirmed}>選択中の献立に登録</button>
 </>}
 {issue&&<p role="alert">{issue}</p>}
 </form></details>
}
