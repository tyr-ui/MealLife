import { useId, useState } from 'react'
import { foods, mealLabels, type FoodId } from '../domain/catalog'
import { addDays, formatDay, todayJst, weekStarting } from '../domain/dates'
import type { shoppingList } from '../domain/inventory'
import { packDeadlineMessage, packSurpluses, packUseUpPreview, validPackDeadline } from '../planner/packUseUpPreview'
import type { ScreenProps } from './context'

type Preview=ReturnType<typeof packUseUpPreview>['preview']
export function PackUseUpPlanner({state,today,week,commit,items}:Pick<ScreenProps,'state'|'today'|'week'|'commit'>&{items:Readonly<ReturnType<typeof shoppingList>>}){
 const deadlineHint=useId()
 const [selected,setSelected]=useState<FoodId|null>(null)
 const [deadline,setDeadline]=useState(addDays(weekStarting(today),6))
 const [snapshot,setSnapshot]=useState<{source:typeof state;today:string;preview:Preview}|null>(null)
 const [issue,setIssue]=useState('')
 const [saveFeedback,setSaveFeedback]=useState<{kind:'error'|'success';text:string}|null>(null)
 const [busy,setBusy]=useState(false)
 if(week!==weekStarting(today))return null
 const options=packSurpluses(items)
 const validDeadline=validPackDeadline(today,deadline)
 const unavailable=selected!==null&&!options.some(row=>row.foodId===selected)
 const foodId=unavailable?null:selected??options[0]?.foodId
 const preview=snapshot?.source===state&&snapshot.today===today&&snapshot.preview.foodId===foodId&&snapshot.preview.deadline===deadline?snapshot.preview:null
 function calculate(){
  if(!foodId||!validDeadline)return
  setSelected(foodId);setIssue('');setSaveFeedback(null)
  try{setSnapshot({source:state,today,preview:packUseUpPreview(state,today,foodId,deadline).preview})}
  catch(error){setSnapshot(null);setIssue(error instanceof Error?error.message:'試算できませんでした。')}
 }
 async function apply(){
  if(!foodId||!preview?.proposed.length||busy)return
  if(!window.confirm('購入予定の食材を使う献立を登録します。購入済みにはなりません。追加不足量と使い切り予定日を確認しましたか？'))return
  setBusy(true);setIssue('');setSaveFeedback(null)
  try{
   let failure=''
   const saved=await commit(latest=>{
    if(todayJst()!==today)throw Error('日付が変わりました。再試算してください。')
    const result=packUseUpPreview(latest,today,foodId,deadline)
    if(JSON.stringify(result.preview)!==JSON.stringify(preview))throw Error('在庫や予定が変わりました。再試算してください。')
    return {state:result.state,message:'購入予定分の使い切り献立を登録しました。購入は別途記録してください。'}
   },undefined,message=>{failure=message})
   if(saved){
    setSnapshot(null)
    setSaveFeedback({kind:'success',text:'使い切り献立を登録しました。購入は別途記録してください。'})
   }else{
    const recheck=failure==='日付が変わりました。再試算してください。'||failure==='在庫や予定が変わりました。再試算してください。'
    setSaveFeedback({kind:'error',text:'使い切り献立を保存できませんでした。'+(recheck?failure:'試算内容は保持しています。内容を確認してから再試行してください。')})
   }
  }finally{setBusy(false)}
 }
 return <section className="panel"><details>
  <summary>購入パックの余りを使う献立</summary>
  <p>今日購入すると仮定し、今週の不足量と購入パック量の差を空き食事枠で使う試算です。購入前の仮定であり、実在庫を増やしません。</p>
  {unavailable&&<p role="status">選んだ食材（{selected&&foods[selected].name}）は試算対象から外れました。ほかの食材に自動で切り替えません。</p>}
  {!options.length?<p>数量が分かる購入予定にパックの余りはありません。</p>:<>
   <label>食材<select value={foodId??''} disabled={busy} onChange={e=>{setSelected(options.find(r=>r.foodId===e.currentTarget.value)?.foodId??null);setSnapshot(null);setIssue('');setSaveFeedback(null)}}>{unavailable&&<option value="" disabled>食材を選び直す</option>}{options.map(row=><option key={row.foodId} value={row.foodId}>{foods[row.foodId].name}：購入予定 {row.grams}g ／ 余り {row.grams-row.needed}g</option>)}</select></label>
   <label>使い切り予定日（購入時に商品表示を確認）<input type="date" value={deadline} min={today} max={addDays(weekStarting(today),6)} disabled={busy} aria-invalid={!validDeadline||undefined} aria-describedby={validDeadline?undefined:deadlineHint} onChange={e=>{setDeadline(e.currentTarget.value);setSnapshot(null);setIssue('');setSaveFeedback(null)}}/></label>
   {!validDeadline&&<p id={deadlineHint} className="muted">{packDeadlineMessage}</p>}
   <button type="button" disabled={busy||!foodId||!validDeadline} onClick={calculate}>購入前の使い切りを試算</button>
   {snapshot&&!preview&&!unavailable&&<p>在庫や予定が更新されました。再試算してください。</p>}
   {preview&&<>
    <p>{foods[preview.foodId].name}：購入予定 {preview.pack}g × {preview.packs}、余り {preview.before}g → {preview.after}g</p>
    {preview.proposed.length?<><ul>{preview.proposed.map(row=><li key={row.date+row.meal}>{formatDay(row.date)} {mealLabels[row.meal]}：{row.name}（余りを{row.used}g減らす見込み）</li>)}</ul>
    <h3>追加で不足する食材（今後7日間）</h3>
    {preview.extra.length?<ul>{preview.extra.map(row=><li key={row.foodId}>{foods[row.foodId].name} {row.grams}g</li>)}</ul>:<p>追加の不足量なし</p>}
    {busy&&<p role="status">使い切り献立を保存中です。</p>}
     {saveFeedback?.kind==='error'&&<p role="alert" className="notice error">{saveFeedback.text}</p>}
     <button type="button" disabled={busy} onClick={()=>void apply()}>確認して献立だけ登録</button></>:<p>購入量を増やさずに余りを減らせる空き枠・主料理が見つかりませんでした。</p>}
   </>}
  </>}
  {saveFeedback?.kind==='success'&&<p role="status" className="notice success">{saveFeedback.text}</p>}
  {saveFeedback?.kind==='error'&&!preview&&<p role="alert" className="notice error">{saveFeedback.text}</p>}
  {issue&&<p role="alert">{issue}</p>}
  <p className="muted">使い切り予定日は食品の保存期限を示すものではありません。購入日、実際の容量、期限、保存状態を確認してください。既存献立は変更せず、追加食材の購入が必要な場合があります。今週の概算パック量で試算し、店舗ごとの実売パックや価格は別途比較してください。</p>
 </details></section>
}
