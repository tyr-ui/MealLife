import { useMemo, useState } from 'react'
import { foods, mealLabels } from '../domain/catalog'
import { formatDay, todayJst } from '../domain/dates'
import { expiryForecast } from '../domain/inventory'
import { useUpPreview } from '../planner/useUpPreview'
import type { ScreenProps } from './context'

type Preview=ReturnType<typeof useUpPreview>['preview']

export function UseUpPlanner({state,today,commit}:Pick<ScreenProps,'state'|'today'|'commit'>){
 const [expanded,setExpanded]=useState(false)
 const targets=useMemo(()=>expanded?expiryForecast(state,today).filter(row=>!row.passed&&row.left!==null&&row.left>0):[],[expanded,state,today])
 const [selected,setSelected]=useState('')
 const [avoidTargetPurchase,setAvoidTargetPurchase]=useState(true)
 const [snapshot,setSnapshot]=useState<{source:typeof state;today:string;avoidTargetPurchase:boolean;preview:Preview}|null>(null)
 const [issue,setIssue]=useState('')
 const [saveFeedback,setSaveFeedback]=useState<{kind:'error'|'success';text:string}|null>(null)
 const [busy,setBusy]=useState(false)
 const unavailable=Boolean(selected&&!targets.some(row=>row.lot.id===selected))
 const lotId=unavailable?'':selected||targets[0]?.lot.id||''
 const preview=snapshot?.source===state&&snapshot.today===today&&snapshot.avoidTargetPurchase===avoidTargetPurchase&&snapshot.preview.lotId===lotId?snapshot.preview:null
 function calculate(){
  if(!lotId)return
  setSelected(lotId);setIssue('');setSaveFeedback(null)
  try{setSnapshot({source:state,today,avoidTargetPurchase,preview:useUpPreview(state,today,lotId,today,avoidTargetPurchase?0:Infinity).preview})}
  catch(error){setSnapshot(null);setIssue(error instanceof Error?error.message:'提案を作れませんでした。')}
 }
 async function apply(){
  if(!preview||!preview.proposed.length||busy)return
  if(!window.confirm('表示された空き食事枠へ献立を登録します。追加で不足する食材も確認しましたか？'))return
  setBusy(true);setIssue('');setSaveFeedback(null)
  try{
   let failure=''
   const saved=await commit(latest=>{
    if(todayJst()!==today)throw Error('日付が変わりました。再試算してください。')
    const result=useUpPreview(latest,today,lotId,today,avoidTargetPurchase?0:Infinity)
    if(JSON.stringify(result.preview)!==JSON.stringify(preview))throw Error('在庫・献立・食事条件が変わりました。再試算してください。')
    return {state:result.state,message:'使い切り献立を空き枠へ登録しました。'}
   },undefined,message=>{failure=message})
   if(saved){
    setSnapshot(null)
    setSaveFeedback({kind:'success',text:'使い切り献立を登録しました。'})
   }else{
    const recheck=failure==='日付が変わりました。再試算してください。'||failure==='在庫・献立・食事条件が変わりました。再試算してください。'
    setSaveFeedback({kind:'error',text:'使い切り献立を保存できませんでした。'+(recheck?failure:'試算内容は保持しています。内容を確認してから再試行してください。')})
   }
  }finally{setBusy(false)}
 }
 return <details onToggle={event=>{if(event.target===event.currentTarget)setExpanded(event.currentTarget.open)}}>
  <summary>期限が近い食材を使い切る献立</summary>
  {expanded&&<>
  <p className="muted">今日から7日以内に期限を迎える、予定後も数量が残る食材を対象に、期限までの空き食事枠へ最大3食を試算します。既存献立は変更せず、食事制約と栄養上限を考慮します。主料理のみを提案します。</p>
  {unavailable&&<p role="status">選んだ食材は使い切り対象から外れました。候補がある場合は選び直してください。</p>}
  {targets.length===0?<p>対象となる数量・期限が分かる食材はありません。</p>:<>
   <label>使い切りたい食材<select value={lotId} disabled={busy} onChange={event=>{setSelected(event.currentTarget.value);setSnapshot(null);setIssue('');setSaveFeedback(null)}}>{unavailable&&<option value="" disabled>食材を選び直す</option>}{targets.map(row=><option key={row.lot.id} value={row.lot.id}>{foods[row.lot.foodId].name} ／ {formatDay(row.lot.expiry!.date)} ／ 残り見込み {row.left}g</option>)}</select></label>
   <label className="check"><input type="checkbox" checked={avoidTargetPurchase} disabled={busy} onChange={event=>{setAvoidTargetPurchase(event.currentTarget.checked);setSnapshot(null);setIssue('');setSaveFeedback(null)}}/>対象食材の買い足しを増やさない</label>
   <p className="muted">初期設定では対象食材の追加不足量を増やさない献立だけを提案します。他の食材は買い足しが必要な場合があります。少量の残りで候補がない場合は、チェックを外して試算し直せます。</p>
   <button type="button" disabled={busy||!lotId} onClick={calculate}>使い切り献立を試算</button>
   {snapshot&&!preview&&!unavailable&&<p>データが変わりました。再試算してください。</p>}
   {preview&&<>
    <p>期限までの残り見込み：{preview.before}g → {preview.after}g</p>
    {!preview.proposed.length?<p>現在の空き枠・食事条件・買い足し条件では、残量を減らせる主料理が見つかりませんでした。</p>:<>
     <ul>{preview.proposed.map(row=><li key={row.date+row.meal}>{formatDay(row.date)} {mealLabels[row.meal]}：{row.name}（対象ロットの残量を{row.used}g減らす見込み）</li>)}</ul>
     <h3>追加で不足する食材（今後7日間の概算）</h3>
     {preview.extra.length?<ul>{preview.extra.map(row=><li key={row.foodId}>{foods[row.foodId].name} {row.grams}g</li>)}</ul>:<p>登録済みの在庫・予定に対して、新たな不足量はありません。</p>}
     {busy&&<p role="status">使い切り献立を保存中です。</p>}
     {saveFeedback?.kind==='error'&&<p role="alert" className="notice error">{saveFeedback.text}</p>}
     <button type="button" disabled={busy} onClick={()=>void apply()}>確認して空き枠へ登録</button>
    </>}
   </>}
  </>}
  {saveFeedback?.kind==='success'&&<p role="status" className="notice success">{saveFeedback.text}</p>}
  {saveFeedback?.kind==='error'&&!preview&&<p role="alert" className="notice error">{saveFeedback.text}</p>}
  {issue&&<p role="alert">{issue}</p>}
  <p className="muted">試算は登録された期限と数量に基づきます。食材の安全性を保証するものではありません。商品表示と保存状態を確認してください。実際の在庫減算は調理記録時に行います。</p>
  </>}
 </details>
}
