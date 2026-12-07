import { useEffect, useRef, useState } from 'react'
import { validCookingMinutes } from '../planner/cookingTime'

export function CookingCompletion({onComplete,onDraftChange}:{onComplete:(minutes?:number)=>void;onDraftChange:(dirty:boolean)=>void}){
 const [raw,setRaw]=useState('')
 const [badInput,setBadInput]=useState(false)
 const duration=useRef<HTMLInputElement>(null)
 useEffect(()=>()=>onDraftChange(false),[onDraftChange])
 const minutes=raw.trim()?Number(raw):undefined
 const valid=!badInput&&validCookingMinutes(minutes)
 return <>
  <label>実際の調理時間（任意・分）<input ref={duration} type="number" min="1" max="480" step="1" inputMode="numeric" value={raw} placeholder="未入力でも記録できます" onInput={event=>{
   const field=event.currentTarget
   setBadInput(field.validity.badInput)
   onDraftChange(field.validity.badInput||Boolean(field.value.trim()))
  }} onChange={event=>setRaw(event.currentTarget.value)}/></label>
  <p className="muted">献立全体の下ごしらえから完成まで。長い中断を除いた時間の目安で構いません。世帯内で共有されます。</p>
  {!valid&&<p role="alert">1〜480分の整数で入力してください。</p>}
  <button type="button" className="primary" disabled={!valid} onClick={()=>{
   if(valid&&!duration.current?.validity.badInput)onComplete(minutes)
  }}>調理完了・在庫を減らす</button>
 </>
}
