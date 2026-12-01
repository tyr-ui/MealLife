import {useState} from 'react'
import {foodIds,foods,type FoodId} from '../domain/catalog'
import type {State,Slot} from '../domain/state'
import {stockRecipeCandidates} from '../planner/stockFinder'
export function StockFinder({state,slot,today,choose}:{state:State;slot:Slot;today:string;choose:(id:string,required:FoodId[],onlyStock:boolean)=>void}){
 const [required,setRequired]=useState<FoodId[]>([])
 const [query,setQuery]=useState('')
 const [onlyStock,setOnlyStock]=useState(false)
 const [preferExpiry,setPreferExpiry]=useState(false)
 const [show,setShow]=useState(false)
 const [limit,setLimit]=useState(8)
 const rows=show?stockRecipeCandidates(state,slot,today,required,onlyStock,preferExpiry):[]
 const options=foodIds().filter(id=>!required.includes(id)&&foods[id].name.normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase()))
 const selected=(id:FoodId)=>{setRequired(old=>[...old,id]);setQuery('');setLimit(8)}
 return <details onToggle={e=>setShow(e.currentTarget.open)}>
  <summary>冷蔵庫・食材から料理を探す</summary>
  <p className="muted">登録済みの在庫と、選択した食材を使う主菜・一皿料理を表示します。対象日時より前の未調理献立への割当を差し引き、期限切れや量が不明な在庫は充足として数えません。調味料も対象です。</p>
  <label>使いたい食材の検索<input value={query} onChange={e=>setQuery(e.currentTarget.value)} placeholder="例：鶏むね、キャベツ"/></label>
  <label>使いたい食材（任意）<select value="" onChange={e=>{const id=options.find(x=>x===e.currentTarget.value);if(id)selected(id)}}><option value="">食材を追加</option>{options.map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
  {required.map(id=><button key={id} type="button" onClick={()=>{setRequired(old=>old.filter(x=>x!==id));setLimit(8)}}>{foods[id].name} ×</button>)}
  <label className="check"><input type="checkbox" checked={onlyStock} onChange={e=>{setOnlyStock(e.currentTarget.checked);setLimit(8)}}/>登録済みの在庫だけで作れる料理</label>
  <label className="check"><input type="checkbox" checked={preferExpiry} onChange={e=>{setPreferExpiry(e.currentTarget.checked);setLimit(8)}}/>期限が近い食材を優先</label>
  <p>{rows.length}件の候補（栄養上限・既存の食事条件を確認し、未知の栄養量が少ない順。{preferExpiry?'対象日から2日後までの期限がある在庫の使用量を優先':'買い足し品目が少ない順'}）</p>
  {!rows.length&&<p className="muted">候補がありません。食材指定や在庫条件を見直してください。アレルギー等の条件は自動で緩和しません。</p>}
  {rows.slice(0,limit).map(row=><article className="panel" key={row.recipe.id}><strong>{row.recipe.name}</strong><p>目安 {row.recipe.minutes}分 ／ 買い足し・量確認 {row.missing.length}品目</p>{row.urgentUsed>0&&<p>期限が近い在庫の使用見込み：{row.urgentUsed} g</p>}
    {row.missing.length?<ul>{row.missing.map(r=><li key={r.food}>{foods[r.food].name} {r.missing} g{r.unknown?'（登録量不明・要確認）':''}</li>)}</ul>:<p>登録量上は買い足しなし</p>}
    <button type="button" onClick={()=>{if(window.confirm('この料理を選択しますか？現在の副菜・汁物・主食は解除されます。'))choose(row.recipe.id,required,onlyStock)}}>この料理を選択</button>
  </article>)}
  {rows.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+8)}>さらに表示</button>}
  <p className="muted">これは在庫の登録値による試算で、安全性や実際の残量は保証しません。期限・保存状態は調理前に確認してください。選択後は副菜等を追加できます。その後の献立の材料は買い物リストで確認してください。</p>
 </details>
}
