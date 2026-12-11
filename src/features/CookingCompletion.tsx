import { useEffect, useRef, useState } from 'react'
import { validCookingMinutes } from '../planner/cookingTime'

type PartialStock={token:string;shortages:string[];deductions:string[]}
export function CookingCompletion({onComplete,onDraftChange,partial,reviewDemo=false,shared=false}:{onComplete:(minutes?:number,confirmedPartial?:string)=>Promise<string>;onDraftChange:(dirty:boolean)=>void;partial?:PartialStock;reviewDemo?:boolean;shared?:boolean}){
 const [raw,setRaw]=useState('')
 const [badInput,setBadInput]=useState(false)
 const [saveIssue,setSaveIssue]=useState('')
 const duration=useRef<HTMLInputElement>(null)
 const inFlight=useRef(false)
 const [saving,setSaving]=useState(false)
 const feedback=useRef<HTMLParagraphElement>(null)
 useEffect(()=>{if(saveIssue){feedback.current?.focus({preventScroll:true});feedback.current?.scrollIntoView({block:'center',inline:'nearest'})}},[saveIssue])
 useEffect(()=>()=>onDraftChange(false),[onDraftChange])
 const minutes=raw.trim()?Number(raw):undefined
 const valid=!badInput&&validCookingMinutes(minutes)
 async function save(confirmedPartial?:string){
   if(inFlight.current||!valid||duration.current?.validity.badInput)return
   inFlight.current=true
   setSaving(true)
   setSaveIssue('')
   try {
    const issue=await onComplete(minutes,confirmedPartial)
    setSaveIssue(issue ? (issue.startsWith('在庫不足です') ? issue+' 調理は未記録で、在庫は変更していません。' : issue) : '')
   } catch {
    setSaveIssue('調理完了の保存を確認できませんでした。同期状態を確認して再試行してください。')
   } finally {
    inFlight.current=false
    setSaving(false)
   }
 }
 return <>
  <label>実際の調理時間（任意・分）<input ref={duration} type="number" min="1" max="480" step="1" inputMode="numeric" value={raw} disabled={saving} placeholder="未入力でも記録できます" onInput={event=>{
   const field=event.currentTarget
   setBadInput(field.validity.badInput)
   setSaveIssue('')
   onDraftChange(field.validity.badInput||Boolean(field.value.trim()))
  }} onChange={event=>setRaw(event.currentTarget.value)}/></label>
  <p className="muted">献立全体の下ごしらえから完成まで。長い中断を除いた時間の目安で構いません。{shared?'世帯内で共有されます。':'この端末に保存されます。'}</p>
  {!valid&&<p role="alert">1〜480分の整数で入力してください。</p>}
  <button type="button" className="primary" disabled={!valid||saving} aria-busy={saving} onClick={()=>void save()}>調理完了・在庫を減らす</button>
  {partial&&<details className="panel">
   <summary>{reviewDemo?'不足がある場合の調理完了（デモ試作）':'不足がある場合の調理完了'}</summary>
   {!reviewDemo&&<p className="muted">端末内モードの記録です。古いアプリではこの記録を読み込めないため、別タブで古い画面を開いている場合は再読み込みしてください。</p>}
   <p>登録済みの在庫から減らす量：{partial.deductions.length?partial.deductions.join('、'):'なし（在庫を変更しない）'}</p>
   <p>不足・未登録：{partial.shortages.join('、')}</p>
   <p className="muted">実際に調理した場合だけ記録してください。不足分を購入済み・在庫ありとは扱いません。取り消すと実際に減らした登録在庫だけを戻します。</p>
   <button type="button" disabled={!valid||saving} onClick={()=>void save(partial.token)}>{partial.deductions.length?'確認して登録済み在庫だけ減らす':'確認して在庫を減らさず記録する'}</button>
  </details>}
  {saving&&<p role="status">調理完了を保存中…</p>}
  {saveIssue&&<p ref={feedback} tabIndex={-1} className="notice" role="alert">{saveIssue}</p>}
 </>
}
