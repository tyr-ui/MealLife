import {useState} from 'react'
import {foods,foodIds,type FoodId} from '../domain/catalog'
import {parseIngredientPaste,confirmedPasteRows,type PasteRow} from '../domain/ingredientPaste'
import {IngredientMeasure} from './IngredientMeasure'
export function IngredientPaste({apply,initialRaw=''}:{apply:(rows:{food:FoodId;grams:string}[])=>void;initialRaw?:string}){
 const [raw,setRaw]=useState(initialRaw)
 const [rows,setRows]=useState<PasteRow[]>([])
 const [issue,setIssue]=useState('')
 const [reviewed,setReviewed]=useState(false)
 function patch(i:number,update:Partial<PasteRow>){setRows(old=>old.map((r,index)=>index===i?{...r,...update}:r));setReviewed(false);setIssue('')}
 function parse(){setIssue('');setReviewed(false);setRows([]);try{const next=parseIngredientPaste(raw);if(!next.length)throw Error('材料を貼り付けてください。');setRows(next)}catch(e){setIssue(e instanceof Error?e.message:'材料を読み取れませんでした。')}}
 function useRows(){setIssue('');try{const result=confirmedPasteRows(rows);if(!reviewed)return;apply(result);setRaw('');setRows([]);setReviewed(false)}catch(e){setIssue(e instanceof Error?e.message:'材料を確認してください。')}}
 const unresolved=rows.filter(r=>!r.omit&&(!r.food||!r.grams)).length
 return <details open={initialRaw?true:undefined}><summary>材料一覧をまとめて貼り付ける</summary>
 <p className="muted">材料名とg・kgの重量を読み取ります。個数・大さじ・小さじ・mlは各行の換算欄で確認できます。適量・範囲は推測で換算しません。元の人数は別欄に入力してください。貼り付けた文章は端末内で処理します。</p>
 <label>材料一覧<textarea value={raw} maxLength={6000} rows={5} placeholder={'鶏むね肉 250g\nキャベツ 200g\nしょうゆ 大さじ1'} onChange={e=>{setRaw(e.currentTarget.value);setRows([]);setReviewed(false);setIssue('')}}/></label>
 <button type="button" onClick={parse}>材料を読み取る</button>
 {rows.length>0&&<>
 <p>読取 {rows.length}行 ／ 未入力 {unresolved}行 ／ 対象外 {rows.filter(r=>r.omit).length}行</p>
 {rows.map((r,i)=><fieldset key={i}><legend>確認 {i+1}</legend><p>{r.source}</p>
 <label className="check"><input type="checkbox" checked={r.omit} onChange={e=>patch(i,{omit:e.currentTarget.checked})}/>対象外（例：水、見出し）</label>
 {!r.omit&&<>
 <label>対応する食材<select value={r.food} onChange={e=>patch(i,{food:e.currentTarget.value as FoodId|'',grams:''})}><option value="">選択してください</option>{foodIds().map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
 {r.food&&<p className="muted">{foods[r.food].basis}</p>}
 {r.food&&<IngredientMeasure key={r.food+':'+r.source} food={r.food} source={r.source} apply={grams=>patch(i,{grams})}/>}
 <label>確認した正味重量（g）<input type="number" min={0.25} max={10000} step={0.25} value={r.grams} onChange={e=>patch(i,{grams:e.currentTarget.value})}/></label>
 </>}</fieldset>)}
 <p className="muted">材料を省略すると栄養・アレルギー・買い物の計算が不正確になります。未対応食材や量不明の調味料を対象外にして献立に登録しないでください。同じ食材は合算します。</p>
 <label className="check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.currentTarget.checked)}/>元の材料一覧と照合し、食材の種類・可食部重量・対象外の行を確認した</label>
 <button type="button" disabled={!reviewed||unresolved>0} onClick={useRows}>確認した材料を入力欄へ反映</button>
 </>}
 {issue&&<p role="alert">{issue}</p>}
 </details>
}
