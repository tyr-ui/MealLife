import {useState} from 'react'
import {portionSuggestion} from '../domain/energyEstimate'
import type {Recipe} from '../domain/catalog'
export function PortionSuggestion({menu,servings,apply}:{menu:Recipe;servings:number;apply:(mealKcal:number)=>void}){
 const [target,setTarget]=useState('')
 const result=target.trim()?portionSuggestion(menu,Number(target)):undefined
 const fmt=(n:number|null)=>n===null?'不明':n.toFixed(1)+' g'
 return <details>
  <summary>自分の食事量を試算</summary>
  <p className="muted">この食事に割り当てたいエネルギーを自分で指定します。料理全体を0.25人前単位で調整する試算です。1日の摂取量を自動配分する機能ではありません。</p>
  <label>この食事の目標（kcal）<input type="number" min={1} max={3000} step={1} value={target} onChange={e=>setTarget(e.currentTarget.value)}/></label>
  <p>現在の分量：{servings} 人前</p>
  {result&&<div className="notice"><p>分量候補：<strong>{result.servings} 人前</strong>（約 {Math.round(result.kcal??0)} kcal）</p><p>たんぱく質 {fmt(result.protein)} ／ 脂質 {fmt(result.fat)} ／ 炭水化物 {fmt(result.carb)}</p>
  {result.limited&&<p>0.5〜3人前の範囲外のため、適用できません。</p>}
  <p className="muted">栄養量は概算です。他の食事や設定済み目標も確認してください。適用時は共有献立と買い物リストに分量が反映されます。入力した目標値は共有しません。</p>
  <button type="button" disabled={result.servings===servings||result.limited} onClick={()=>{if(window.confirm('この分量を献立に適用しますか？'))apply(Number(target))}}>この分量を適用</button></div>}
  {target&&!result&&<p className="muted">目標値または料理の成分情報を確認してください。</p>}
 </details>
}
