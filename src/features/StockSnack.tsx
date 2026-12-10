import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { foods, type FoodId } from '../domain/catalog'
import { easyFoods } from '../domain/personalMealOptions'
import { nutrientAmount } from '../domain/composition'
import { canUseSnack, recordStockSnack, snackAvailable } from '../domain/snackConsumption'
import { formatDay, todayJst } from '../domain/dates'
import type { State, Member } from '../domain/state'
import type { Commit } from '../data/useHousehold'

export function StockSnack({state,member,today,commit,onDraftChange}:{state:State;member:Member;today:string;commit:Commit;onDraftChange:(dirty:boolean)=>void}){
 const [food,setFood]=useState<FoodId|''>('')
 const [grams,setGrams]=useState('')
 const [draftDate,setDraftDate]=useState<string|null>(null)
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const pending=useRef(false)
 const amountInput=useRef<HTMLInputElement>(null)
 const savedFood=useRef<FoodId|''>('')
 useEffect(()=>()=>onDraftChange(false),[onDraftChange])
 const attempt=useRef<{key:string;id:string}|null>(null)
 const choices=easyFoods.filter(id=>canUseSnack(member,id))
 const amountHintId=useId()
 const amount=Number(grams)
 const validAmount=Number.isFinite(amount)&&amount>=10&&amount<=250&&Number.isInteger(amount*4)
 const showAmountHint=grams!==''&&!validAmount
 const dateChanged=draftDate!==null&&draftDate!==today
 const valid=!!food&&choices.some(id=>id===food)&&validAmount
 const available=food?snackAvailable(state,food,today):0
 const planned=member.snackPlans?.find(row=>row.date===today&&row.foodId===food)?.grams??0
 const energy=food&&valid?nutrientAmount(food,'kcal',amount):null
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(pending.current||!food||!valid||dateChanged)return
  if(today!==todayJst()){setIssue('日付が変わりました。画面の日付が切り替わってから確認してください。');return}
  if(!window.confirm('実際に食べた補食を記録し、共有在庫を減らしますか？ 同日の同じ食材の追加予定があれば実食量分を差し引きます。記録の削除だけでは在庫は戻りません。'))return
  const key=JSON.stringify([member.id,food,amount,today])
  if(attempt.current?.key!==key)attempt.current={key,id:crypto.randomUUID()}
  const id=attempt.current.id
  pending.current=true;setBusy(true);setIssue('')
  try{
   const ok=await commit(latest=>{
    if(today!==todayJst())throw Error('日付が変わりました。記録する日付を確認してください。')
    return {state:recordStockSnack(latest,member.id,food,amount,today,id),message:'補食と在庫の使用量を記録しました。'}
   })
   if(ok){setGrams('');setDraftDate(null);savedFood.current=food;onDraftChange(false);attempt.current=null;setIssue('補食を記録しました。')}
   else setIssue('保存結果を確認してください。同じ入力で再試行すると同一の記録IDを使用します。')
  }finally{pending.current=false;setBusy(false)}
 }
 return <details><summary>在庫から食べた補食を記録</summary>
  <p>今日実際に食べた分のみ対象です。個人の栄養記録と共有在庫を同時に更新します。同日の同じ食材の追加予定から実食量を差し引きます。予定の自動摂取は行いません。</p>
  <form className="stacked-form" onSubmit={save}>
   <label>補食の食材<select value={food} disabled={busy} onChange={e=>{
    const next=e.currentTarget.value as FoodId|''
    if(next===food)return
    const input=amountInput.current
    if((grams!==''||input?.validity.badInput)&&!window.confirm('食材を変えると、入力した可食部の量が空欄になります。食材を変更しますか？')){
     e.currentTarget.value=food
     return
    }
    if(input)input.value=''
    setFood(next);setGrams('');setDraftDate(null);setIssue('');onDraftChange(next!==savedFood.current)
   }}><option value="">選択する</option>{choices.map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
   <label>実際に食べた可食部（g）<input ref={amountInput} type="number" min={10} max={250} step={0.25} required disabled={busy} value={grams} aria-invalid={showAmountHint||undefined} aria-describedby={showAmountHint?amountHintId:undefined} onChange={e=>{
    const next=e.currentTarget.value
    const hasAmount=next!==''||e.currentTarget.validity.badInput
    setGrams(next);setDraftDate(old=>hasAmount?old??today:null);onDraftChange(food!==savedFood.current||hasAmount)
   }}/></label>
   {showAmountHint&&<p id={amountHintId} role="status">可食部の量は10〜250gの範囲で、0.25g刻みで入力してください。</p>}
   {food&&<p>数量既知の期限内・期限未登録在庫：{available} g ／ {foods[food].basis}</p>}
   {planned>0&&<p>本日の残り追加予定：{planned}g。今回の実食記録後：{valid?Math.max(0,planned-amount):planned}g。</p>}
   {energy!==null&&<p>エネルギー：約{Math.round(energy)} kcal（概算）</p>}
   {valid&&amount>available&&<p>在庫が不足しています。冷蔵庫を確認してください。</p>}
   <p className="muted">商品表示・保存状態・期限を確認してください。記録の削除は栄養記録だけに作用し、消費済み在庫を自動で戻しません。</p>
   {dateChanged&&<div className="notice">
    <p role="alert">入力時の日付：{formatDay(draftDate)} ／ 現在：{formatDay(today)}。入力した量は保持しています。今日食べた分の場合だけ日付を確認してください。</p>
    <button type="button" disabled={busy} onClick={()=>{setDraftDate(today);setIssue('')}}>{formatDay(today)}分として確認する</button>
   </div>}
   <button type="submit" disabled={busy||!valid||amount>available||dateChanged}>補食を記録して在庫を減らす</button>
  </form>
  {issue&&<p role="status">{issue}</p>}
 </details>
}
