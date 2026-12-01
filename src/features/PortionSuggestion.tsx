import {useState} from 'react'
import {portionSuggestion} from '../domain/energyEstimate'
import {activityTarget} from '../domain/activity'
import {mealEnergyShare,mealShares,personalMealOptions,type MealShare} from '../domain/personalMealOptions'
import {targetText,trackedTargets,type TargetNutrient} from '../domain/targets'
import type {Recipe} from '../domain/catalog'
import type {Member,Slot,State} from '../domain/state'

export function PortionSuggestion({menu,servings,apply,state,slot,member,today}:{menu:Recipe;servings:number;apply:(mealKcal:number)=>void;state:State;slot:Slot;member:Member;today:string}){
 const [target,setTarget]=useState('')
 const [share,setShare]=useState<MealShare>(33)
 const daily=activityTarget(member,'kcal',slot.date)
 const allocation=mealEnergyShare(daily,share)
 const result=target.trim()?portionSuggestion(menu,Number(target)):undefined
 const options=result?personalMealOptions(state,slot,menu,member,today,Number(target),result.servings):null
 const limits=options?.portionLimits
 const fmt=(n:number|null)=>n===null?'不明':n.toFixed(1)+' g'
 return <details>
  <summary>自分の食事量を試算</summary>
  <p className="muted">料理全体を0.25人前単位で調整する試算です。食事ごとの配分は本人が選びます。自動で摂取目標を決めません。</p>
  <p>この日の設定目標：{daily?targetText(daily,'kcal'):'未設定'}</p>
  {daily&&daily.kind!=='max'&&<div className="stacked-form">
    <label>この食事に割り当てる目標の割合<select value={share} onChange={e=>setShare(Number(e.currentTarget.value) as MealShare)}>{mealShares.map(n=><option key={n} value={n}>{n}%</option>)}</select></label>
    {allocation&&<><p>配分の試算：{allocation.low}{allocation.high!==allocation.low?'〜'+allocation.high:''} kcal</p><button type="button" onClick={()=>setTarget(String(allocation.low))}>試算の下限を入力欄へ反映</button>{allocation.high!==allocation.low&&<button type="button" onClick={()=>setTarget(String(allocation.high))}>試算の上限を入力欄へ反映</button>}</>}
  </div>}
  <label>この食事の目標（kcal）<input type="number" min={1} max={3000} step={1} value={target} onChange={e=>setTarget(e.currentTarget.value)}/></label>
  <p>現在の分量：{servings} 人前{options?'（約 '+Math.round(options.currentKcal)+' kcal）':''}</p>
  {options&&<p>同日の他の献立・外食等の既知エネルギー：{options.otherEnergy.value===null?'記録・予定なし':Math.round(options.otherEnergy.value)+' kcal'}{options.otherEnergy.missing?'（成分欠損あり）':''}。未登録の食事は含みません。</p>}
  {result&&<div className="notice"><p>分量候補：<strong>{result.servings} 人前</strong>（約 {Math.round(result.kcal??0)} kcal）</p><p>たんぱく質 {fmt(result.protein)} ／ 脂質 {fmt(result.fat)} ／ 炭水化物 {fmt(result.carb)}</p>
  {result.limited&&<p>0.5〜3人前の範囲外のため、適用できません。</p>}
  {!!limits?.exceeded.length&&<p>この変更は設定上限を超える既知量を増やします：{limits.exceeded.map(k=>trackedTargets[k as TargetNutrient][0]).join('・')}。適用できません。</p>}
  {limits?.incomplete&&<p>上限のある栄養素に不明な量があるため、適用前に成分を確認してください。</p>}
  <p className="muted">栄養量は概算です。他の食事や設定済み目標も確認してください。適用時は共有献立と買い物リストに分量が反映されます。入力した目標値は共有しません。</p>
  <button type="button" disabled={result.servings===servings||result.limited||!limits||!!limits.exceeded.length||limits.incomplete} onClick={()=>{if(window.confirm('この分量を献立に適用しますか？'))apply(Number(target))}}>この分量を適用</button></div>}
  {options&&options.supplements.length>0&&<section><h4>現在の料理量を変えない補食の試算</h4><p>次はそれぞれ単独で追加する候補です。全部を足す意味ではありません。</p><ul>{options.supplements.map(item=><li key={item.foodId}>{item.name} {item.grams}g（{item.basis}）／約 {Math.round(item.kcal)} kcal ／ たんぱく質 {fmt(item.protein)}</li>)}</ul><p className="muted">在庫・期限・商品表示を確認してください。ここでは補食の購入・在庫・食事記録を登録しません。実際に食べた分は栄養画面で別途記録できます。</p></section>}
  {target&&!result&&<p className="muted">目標値または料理の成分情報を確認してください。</p>}
 </details>
}
