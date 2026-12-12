import {useMemo,useState} from 'react'
import {foodIds,foods,type FoodId} from '../domain/catalog'
import type {State,Slot} from '../domain/state'
import {stockedFoodIds,stockRecipeCandidates} from '../planner/stockFinder'
import {totalNutrient,nutrientLabels} from '../domain/composition'
import {parseRecipeQuery,queryMatches,proteinRank,recipeNameMatches,foodNameMatches,type RecipeQuery} from '../domain/recipeQuery'
export function StockFinder({state,slot,today,choose}:{state:State;slot:Slot;today:string;choose:(id:string,required:FoodId[],onlyStock:boolean,allowAlternatives:boolean,preferTimed:boolean,criteria?:RecipeQuery,name?:string)=>void}){
 const [required,setRequired]=useState<FoodId[]>([])
 const [query,setQuery]=useState('')
 const [onlyStock,setOnlyStock]=useState(false)
 const [preferExpiry,setPreferExpiry]=useState(false)
 const [allowAlternatives,setAllowAlternatives]=useState(false)
 const [preferTimed,setPreferTimed]=useState(false)
 const [show,setShow]=useState(false)
 const [limit,setLimit]=useState(8)
 const [phrase,setPhrase]=useState('')
 const [name,setName]=useState('')
 const [applied,setApplied]=useState<{text:string;criteria:RecipeQuery}>()
 const criteria=applied?.criteria
 const phrasePending=phrase.trim()!==(applied?.text??'')
 const parsed=parseRecipeQuery(phrase)
 const recognized=parsed.foods.length>0||parsed.maxMinutes!==null||parsed.minProtein!==null||parsed.highProtein||parsed.onlyStock||parsed.preferExpiry||parsed.preferTimed
 const phraseFoods=criteria?.foods
 const effectiveFoods=useMemo(()=>[...new Set([...required,...(phraseFoods??[])])],[required,phraseFoods])
 const effectiveStock=onlyStock||!!criteria?.onlyStock
 const effectiveExpiry=preferExpiry||!!criteria?.preferExpiry
 const effectiveTimed=!effectiveStock&&(preferTimed||!!criteria?.preferTimed)
 // Allocation and scoring depend on committed criteria, not the search drafts,
 // the recipe-name filter, or the visible page size.
 const scored=useMemo(()=>show?stockRecipeCandidates(state,slot,today,effectiveFoods,effectiveStock,effectiveExpiry,allowAlternatives,effectiveTimed):[],
  [show,state,slot,today,effectiveFoods,effectiveStock,effectiveExpiry,allowAlternatives,effectiveTimed])
 const rows=useMemo(()=>{
  const filtered=scored.filter(r=>recipeNameMatches(r.recipe,name)&&(!criteria||queryMatches(r.recipe,criteria)))
  if(criteria?.highProtein)filtered.sort((a,b)=>a.dailyMissing-b.dailyMissing||proteinRank(b.recipe)-proteinRank(a.recipe))
  return filtered
 },[scored,name,criteria])
 const matches=useMemo(()=>show?foodIds().filter(id=>foodNameMatches(id,query)):[],[show,query])
 const options=matches.filter(id=>!effectiveFoods.includes(id))
 const selected=(id:FoodId)=>{setRequired(old=>old.includes(id)?old:[...old,id]);setQuery('');setLimit(8)}
 const stockedIds=useMemo(()=>show?stockedFoodIds(state.lots,slot.date):null,[show,state.lots,slot.date])
 const stocked=stockedIds?foodIds().filter(id=>stockedIds.has(id)&&!effectiveFoods.includes(id)):[]
 const reset=()=>{setRequired([]);setQuery('');setName('');setPhrase('');setApplied(undefined);setOnlyStock(false);setPreferExpiry(false);setAllowAlternatives(false);setPreferTimed(false);setLimit(8)}
 return <details onToggle={e=>setShow(e.currentTarget.open)}>
  <summary>冷蔵庫・食材から料理を探す</summary>
  <p className="muted">登録済みの在庫と、選択した食材を使う主菜・一皿料理を表示します。対象日時より前の未調理献立・前日までの補食や追加購入予定への割当を差し引き、期限切れや量が不明な在庫は充足として数えません。同日の補食予定は献立の後に割り当てます。調味料も対象です。</p>
  <label>内蔵料理の名前<input value={name} maxLength={80} onChange={e=>{setName(e.currentTarget.value);setLimit(8)}} placeholder="例：しょうが焼き、肉じゃが"/></label>
  <p className="muted">料理名の部分一致と一部の別名に対応します。食材・時間・栄養条件とのAND検索です。外部の材料メモは別の登録欄から選択してください。</p>
  <fieldset><legend>文章から条件を指定</legend>
  <label>料理の条件<input value={phrase} maxLength={120} onChange={e=>setPhrase(e.currentTarget.value)} placeholder="鶏むね肉と卵 15分以内 高たんぱく"/></label>
  <p className="muted">対応：登録食材名、○分以内、たんぱく質○g以上（1人前）、高たんぱく（多い順）、買い足しなし、期限が近い食材、特売。AIではなく固定語句の解釈です。料理名は上の専用欄を使ってください。否定・複雑な条件は未対応です。</p>
  {recognized&&<p>認識した条件：{[...parsed.foods.map(f=>foods[f].name),parsed.maxMinutes!==null?parsed.maxMinutes+'分以内':'',parsed.minProtein!==null?'たんぱく質'+parsed.minProtein+'g以上':'',parsed.highProtein?'高たんぱく順':'',parsed.onlyStock?'在庫のみ':'',parsed.preferExpiry?'期限優先':'',parsed.preferTimed?'期限付き価格':''].filter(Boolean).join(' ／ ')}</p>}
  {parsed.unknown&&<p className="notice">未対応の条件：{parsed.unknown}。内容を修正してください。</p>}
  <div className="button-row"><button type="button" disabled={!recognized||!!parsed.unknown} onClick={()=>{setApplied({text:phrase.trim(),criteria:parsed});setLimit(8)}}>認識した条件で検索</button><button type="button" onClick={()=>{setPhrase('');setApplied(undefined);setLimit(8)}}>文章条件を解除</button></div>
  {criteria&&<p>文章条件を適用中。手動条件と組み合わせます。変更後は再度検索ボタンを押してください。</p>}
  {phraseFoods?.length?<p>文章から適用中の食材：{phraseFoods.map(id=>foods[id].name).join('、')}</p>:null}
  </fieldset>
  {stocked.length>0&&<fieldset><legend>登録済みの食材から選ぶ</legend><p className="muted">数量・期限の登録値から選べます。先の献立への割当後の残量は下の料理候補で確認してください。</p><div className="button-row">{stocked.map(id=><button type="button" key={id} onClick={()=>selected(id)}>{foods[id].name} を使う</button>)}</div></fieldset>}
  <label>使いたい食材の検索<input value={query} onChange={e=>setQuery(e.currentTarget.value)} placeholder="例：鶏むね、キャベツ"/></label>
  {query.trim()&&!options.length&&<p role="status">{matches.length?'一致する食材は条件に追加済みです。':'追加できる食材が見つかりません。食材名を変えてください。'}</p>}
  <label>使いたい食材（任意）<select value="" onChange={e=>{const id=options.find(x=>x===e.currentTarget.value);if(id)selected(id)}}><option value="">食材を追加</option>{options.map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
  {required.map(id=><button key={id} type="button" onClick={()=>{setRequired(old=>old.filter(x=>x!==id));setLimit(8)}}>{foods[id].name} ×</button>)}
  <label className="check"><input type="checkbox" checked={allowAlternatives} onChange={e=>{setAllowAlternatives(e.currentTarget.checked);setLimit(8)}}/>似た食材を使う別の料理も探す</label>
  {allowAlternatives&&<p className="muted">鶏むね・もも、絹ごし・木綿豆腐、小松菜・冷凍ほうれん草、白米・玄米を対象に、既存の別レシピを検索します。同じ分量で置換できるという意味ではありません。アレルギーと除外設定は維持します。</p>}
  <label className="check"><input type="checkbox" checked={effectiveStock} disabled={!!criteria?.onlyStock} onChange={e=>{setOnlyStock(e.currentTarget.checked);if(e.currentTarget.checked)setPreferTimed(false);setLimit(8)}}/>登録済みの在庫だけで作れる料理</label>
  <label className="check"><input type="checkbox" checked={effectiveTimed} disabled={effectiveStock||!!criteria?.preferTimed} onChange={e=>{setPreferTimed(e.currentTarget.checked);setLimit(8)}}/>期限付きの確認済み価格で買い足せる料理</label>
  {effectiveStock&&<p className="muted">在庫のみが適用中のため、期限付き販売価格での絞り込みは使いません。</p>}
  <p className="muted">「買い物」で登録した今日有効な販売価格を使います。有効期限だけでは特売とは断定しません。以前の同店・同量の確認済み価格がある場合だけ差額を表示します。購入日が後日なら価格を再確認してください。</p>
  <label className="check"><input type="checkbox" checked={effectiveExpiry} disabled={!!criteria?.preferExpiry} onChange={e=>{setPreferExpiry(e.currentTarget.checked);setLimit(8)}}/>期限が近い食材を優先</label>
  {(criteria?.onlyStock||criteria?.preferExpiry||criteria?.preferTimed)&&<p className="muted">文章から適用中のチェック条件を変更するには、文章条件を修正して検索するか、文章条件を解除してください。手動の選択は保持します。</p>}
  <button type="button" onClick={reset}>料理検索の条件をすべて解除</button>
  {phrasePending&&<p className="notice">文章条件は未反映です。前回の候補を表示しています。検索を実行するか、文章条件を解除すると選択できます。</p>}
  <p>{rows.length}件の候補（栄養上限・既存の食事条件を確認し、未知の栄養量が少ない順。{criteria?.highProtein?'たんぱく質が多い順、同じ場合は':''}{effectiveExpiry?'対象日から2日後までの期限がある在庫の使用量を優先':'買い足し品目が少ない順'}）</p>
  {!rows.length&&<p className="muted">候補がありません。食材指定や在庫条件を見直してください。アレルギー等の条件は自動で緩和しません。</p>}
  {rows.slice(0,limit).map(row=><article className="panel" key={row.recipe.id}><strong>{row.recipe.name}</strong><p>目安 {row.recipe.minutes}分 ／ 買い足し・量確認 {row.missing.length}品目</p>{row.urgentUsed>0&&<p>期限が近い在庫の使用見込み：{row.urgentUsed} g</p>}
    {row.substitutions.length>0&&<p>指定食材の代替候補：{row.substitutions.map(r=>foods[r.requested].name+' → '+foods[r.actual].name).join('／')}</p>}
    <p>1人前の概算：{(['kcal','protein','fat','carb'] as const).map(key=>{const v=totalNutrient([{recipe:row.recipe,servings:1}],key);return nutrientLabels[key][0]+' '+(v.value===null?'不明':v.value.toFixed(1)+' '+nutrientLabels[key][1]+(v.missing?'（一部）':''))}).join(' ／ ')}</p>
    {row.missing.length?<ul>{row.missing.map(r=><li key={r.food}>{foods[r.food].name} {r.missing} g{r.unknown?'（登録量不明・要確認）':''}</li>)}</ul>:<p>登録量上は買い足しなし</p>}
    {row.timedOffers.length>0&&<details><summary>期限付き販売価格 {row.timedOffers.length}品目</summary><ul>{row.timedOffers.map(o=><li key={o.offer.id}>{foods[o.offer.foodId].name} ／ {o.store.name}：{o.offer.packGrams} g × {o.packs}、商品代 {o.subtotal.toLocaleString('ja-JP')}円（{o.offer.until}まで）
      {o.excess>0&&' ／ 余り '+o.excess+' g'}
      {o.difference!==null&&(' ／ 以前の登録価格（'+o.previous!.checkedOn+'）比 '+(o.difference>0?o.difference+'円安い':o.difference<0?(-o.difference)+'円高い':'同額'))}
      {o.offer.source&&<> <a href={o.offer.source} target="_blank" rel="noreferrer noopener">出典</a></>}</li>)}</ul><p className="muted">各食材の候補の商品代のみです。送料・クーポン・最低注文額等を含む購入先全体の比較は買い物画面で確認してください。価格未登録・量不明の食材は集計していません。</p></details>}
    <button type="button" disabled={phrasePending} onClick={()=>{if(!phrasePending&&window.confirm('この料理を選択しますか？現在の副菜・汁物・主食は解除されます。'))choose(row.recipe.id,effectiveFoods,effectiveStock,allowAlternatives,effectiveTimed,criteria,name)}}>この料理を選択</button>
  </article>)}
  {rows.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+8)}>さらに表示</button>}
  <p className="muted">これは在庫の登録値による試算で、安全性や実際の残量は保証しません。期限・保存状態は調理前に確認してください。選択後は副菜等を追加できます。その後の献立の材料は買い物リストで確認してください。</p>
 </details>
}
