import { useEffect, useRef, useState } from 'react'
import { validCookingMinutes } from '../planner/cookingTime'

export function CookingCompletion({onComplete,onDraftChange}:{onComplete:(minutes?:number)=>Promise<string>;onDraftChange:(dirty:boolean)=>void}){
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
 return <>
  <label>実際の調理時間（任意・分）<input ref={duration} type="number" min="1" max="480" step="1" inputMode="numeric" value={raw} disabled={saving} placeholder="未入力でも記録できます" onInput={event=>{
   const field=event.currentTarget
   setBadInput(field.validity.badInput)
   setSaveIssue('')
   onDraftChange(field.validity.badInput||Boolean(field.value.trim()))
  }} onChange={event=>setRaw(event.currentTarget.value)}/></label>
  <p className="muted">献立全体の下ごしらえから完成まで。長い中断を除いた時間の目安で構いません。世帯内で共有されます。</p>
  {!valid&&<p role="alert">1〜480分の整数で入力してください。</p>}
  <button type="button" className="primary" disabled={!valid||saving} aria-busy={saving} onClick={async()=>{
   if(inFlight.current||!valid||duration.current?.validity.badInput)return
   inFlight.current=true
   setSaving(true)
   setSaveIssue('')
   try {
    const issue=await onComplete(minutes)
    setSaveIssue(issue ? (issue.startsWith('在庫不足です') ? issue+' 調理は未記録で、在庫は変更していません。' : issue) : '')
   } catch {
    setSaveIssue('調理完了の保存を確認できませんでした。同期状態を確認して再試行してください。')
   } finally {
    inFlight.current=false
    setSaving(false)
   }
  }}>調理完了・在庫を減らす</button>
  {saving&&<p role="status">調理完了を保存中…</p>}
  {saveIssue&&<p ref={feedback} tabIndex={-1} className="notice" role="alert">{saveIssue}</p>}
 </>
}
