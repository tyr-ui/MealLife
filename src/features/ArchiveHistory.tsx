import { useRef,useState } from 'react'
import { todayJst } from '../domain/dates'
import { findRecipe,foods,mealLabels } from '../domain/catalog'
import { externalLabels } from '../domain/externalMeals'
import { activityLabels } from '../domain/activity'
import { readBrowserHistory } from '../data/browserHistory'
import { cloudError } from '../data/useCloudHousehold'
import type { CloudSession } from '../data/cloud'

type History=Awaited<ReturnType<typeof readBrowserHistory>>
export function ArchiveHistory({session,back}:{session:CloudSession;back:()=>void}){
 const [month,setMonth]=useState(todayJst().slice(0,7))
 const [loaded,setLoaded]=useState<{month:string;history:History}>()
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const running=useRef(false)
 const result=loaded?.month===month?loaded.history:undefined
 async function read(){
  if(running.current)return
  running.current=true
  setBusy(true);setIssue('');setLoaded(undefined)
  try{setLoaded({month,history:await readBrowserHistory(session,month)})}
  catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 return <main id="main" tabIndex={-1}>
  <section className="panel">
   <h1>月別履歴（分割保存・試験版）</h1>
   <p>試験環境の閲覧専用です。過去の献立と購入、本人の個人記録を表示します。現在の在庫や原価、過去の栄養目標の確定値を表示するものではありません。</p>
   <label>履歴の年月<input type="month" value={month} disabled={busy} onChange={event=>{setMonth(event.target.value);setLoaded(undefined);setIssue('')}}/></label>
   <div className="button-row">
    <button type="button" className="primary" disabled={busy||!month} onClick={()=>void read()}>履歴を読み込む</button>
    <button type="button" disabled={busy} onClick={back}>通常画面に戻る</button>
   </div>
   {busy&&<p role="status">履歴を取得中…</p>}
   {issue&&<p className="notice error" role="alert">{issue}</p>}
  </section>
  {result&&<>
   <section className="panel">
    <h2>{month}の献立・調理履歴</h2>
    {result.shared.slots.length===0?<p>記録なし</p>:<ul className="clean-list">{result.shared.slots.map(slot=><li key={slot.date+'/'+slot.meal}>
     <strong>{slot.date} {mealLabels[slot.meal]}</strong>
     <p>{slot.externalPlan?.draft.title??(slot.recipeId?findRecipe(slot.recipeId)?.name??'レシピ記録':'献立未選択')} ／ {slot.preparation?'調理済み':'調理記録なし'}{slot.preparation&&result.personal.eaten.includes(slot.preparation.id)?' ／ 本人食事確認済み':''}</p>
    </li>)}</ul>}
   </section>
   <section className="panel">
    <h2>購入履歴</h2>
    {result.shared.lots.filter(l=>l.purchase&&new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(l.at)).startsWith(month)).length===0?<p>記録なし</p>:<ul className="clean-list">{result.shared.lots.filter(l=>l.purchase&&new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(l.at)).startsWith(month)).map(l=><li key={l.id}>{foods[l.foodId].name} ／ {l.purchase!.grams}g ／ {l.purchase!.spent===null?'購入金額未記録':l.purchase!.spent.toLocaleString('ja-JP')+'円'}</li>)}</ul>}
   </section>
   <section className="panel">
    <h2>本人の個人履歴</h2>
    <h3>外食・補食</h3>
    {result.personal.externalMeals?.length?<ul className="clean-list">{result.personal.externalMeals.map(row=><li key={row.id}>{row.date} {externalLabels[row.kind]}：{row.title}</li>)}</ul>:<p>記録なし</p>}
    <h3>活動</h3>
    {result.personal.activityDays?.length?<ul className="clean-list">{result.personal.activityDays.map(row=><li key={row.date}>{row.date} {activityLabels[row.kind]} ／ {row.extraKcal} kcal（設定値）</li>)}</ul>:<p>記録なし</p>}
    <h3>体重</h3>
    {result.personal.wellness?.weights.length?<ul className="clean-list">{result.personal.wellness.weights.map(row=><li key={row.date}>{row.date} {row.kg} kg</li>)}</ul>:<p>記録なし</p>}
   </section>
  </>}
 </main>
}
