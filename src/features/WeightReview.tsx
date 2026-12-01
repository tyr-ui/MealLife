import { useState } from 'react'
import { todayJst } from '../domain/dates'
import { scoreKeys } from '../planner/score'
import { reviewProfiles, weightReview, type ReviewProfile } from '../planner/weightReview'
import type { ScreenProps } from './context'

const labels={nutrition:'栄養',price:'価格',preference:'好み',stock:'在庫・期限',time:'調理時間',variety:'多様性'}
const fmt=(value:number|null,digits=0)=>value===null?'不明':value.toFixed(digits)
type Report=ReturnType<typeof weightReview>

export function WeightReview({state,today,commit}:Pick<ScreenProps,'state'|'today'|'commit'>){
 const [profile,setProfile]=useState<ReviewProfile>('price')
 const [snapshot,setSnapshot]=useState<{source:typeof state;today:string;report:Report}|null>(null)
 const [busy,setBusy]=useState(false)
 const [issue,setIssue]=useState('')
 const report=snapshot?.source===state&&snapshot.today===today?snapshot.report:null
 const trial=report?.trial
 function calculate(){
  setIssue('')
  try{setSnapshot({source:state,today,report:weightReview(state,today,profile)})}
  catch{setSnapshot(null);setIssue('比較できませんでした。設定と献立を確認してください。')}
 }
 async function apply(){
  if(!report?.weights||!trial?.eligible||busy)return
  if(!window.confirm('比較した重みを世帯共通設定に反映します。既存献立は変更しません。続けますか？'))return
  setBusy(true)
  try{
   const saved=await commit(latest=>{
    if(todayJst()!==today)throw Error('日付が変わりました。再比較してください。')
    const current=weightReview(latest,today,profile)
    if(!current.weights||!current.trial?.eligible||JSON.stringify(current)!==JSON.stringify(report))throw Error('比較条件が変わりました。再比較してください。')
    return {state:{...latest,settings:{...latest.settings,plannerWeights:current.weights}},message:'比較した献立評価の重みを保存しました。'}
   })
   if(saved)setSnapshot(null)
  }finally{setBusy(false)}
 }
 return <details>
  <summary>献立評価の重みを見直す</summary>
  <p>過去の調理・評価記録が十分にある場合に、現在の重みから価格・在庫・時間の間で5ポイントだけ移動し、今週の空き枠を試算します。栄養・好み・多様性の重みは維持します。</p>
  <label>重視する項目<select value={profile} disabled={busy} onChange={e=>{const value=reviewProfiles.find(p=>p===e.currentTarget.value);if(value){setProfile(value);setSnapshot(null);setIssue('')}}}>{reviewProfiles.map(p=><option key={p} value={p}>{labels[p]}</option>)}</select></label>
  <button type="button" disabled={busy} onClick={calculate}>現行の重みと比較</button>
  {issue&&<p role="alert">{issue}</p>}
  {snapshot&&!report&&<p>設定またはデータが変わりました。再比較してください。</p>}
  {report&&<>
   {report.weights&&<div className="table-scroll"><table><caption>重みの変更候補（ポイント）</caption><thead><tr><th>項目</th><th>現行</th><th>候補</th></tr></thead><tbody>{scoreKeys.map(key=><tr key={key}><th scope="row">{labels[key]}</th><td>{report.current[key]}</td><td>{report.weights![key]}</td></tr>)}</tbody></table></div>}
   {report.blockers.length>0&&<ul>{report.blockers.map(reason=><li key={reason}>{reason}</li>)}</ul>}
   {trial&&<>
    <div className="table-scroll"><table><caption>同じ条件で試算した指標</caption><thead><tr><th>指標</th><th>現行</th><th>候補</th></tr></thead><tbody>{[
     ['購入費（円）',fmt(trial.baseline.cost),fmt(trial.candidate.cost)],
     ['推定調理時間（分）',fmt(trial.baseline.estimatedMinutes),fmt(trial.candidate.estimatedMinutes)],
     ['期限残量（g）',fmt(trial.baseline.expiringRemaining,1),fmt(trial.candidate.expiringRemaining,1)],
     ['在庫充足率（%）',fmt(trial.baseline.stockCoverage===null?null:trial.baseline.stockCoverage*100,1),fmt(trial.candidate.stockCoverage===null?null:trial.candidate.stockCoverage*100,1)],
     ['栄養偏差',fmt(trial.baseline.nutritionDeviation,3),fmt(trial.candidate.nutritionDeviation,3)],
     ['主料理の種類',String(trial.baseline.distinct),String(trial.candidate.distinct)],
     ['平均評価',fmt(trial.baseline.meanRating,2),fmt(trial.candidate.meanRating,2)]
    ].map(([label,a,b])=><tr key={label}><th scope="row">{label}</th><td>{a}</td><td>{b}</td></tr>)}</tbody></table></div>
    <p>{trial.eligible?'試算上の改善候補です。':'現行設定の維持を推奨します。'}</p>
    {trial.reasons.length>0&&<ul>{trial.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>}
    {trial.eligible&&<button type="button" disabled={busy} onClick={()=>void apply()}>確認して重みを保存</button>}
   </>}
  </>}
  <p className="muted">試算で改善しても実生活の改善を保証しません。価格や評価などの不足時には採用を見送ります。過去履歴による重みの学習や将来の効果検証ではなく、現在の条件による変更候補の比較です。自動保存は行いません。</p>
 </details>
}
