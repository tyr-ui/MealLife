import {useEffect,useId,useState} from 'react'
import {foods,foodIds,type FoodId} from '../domain/catalog'
import {parseIngredientPaste,confirmedPasteRows,validPasteWeight,type PasteRow} from '../domain/ingredientPaste'
import {IngredientMeasure} from './IngredientMeasure'
export function IngredientPaste({apply,initialRaw='',onDraftChange}:{apply:(rows:{food:FoodId;grams:string}[])=>void;initialRaw?:string;onDraftChange:(dirty:boolean)=>void}){
 const weightHintId=useId()
 const [raw,setRaw]=useState(initialRaw)
 const [rows,setRows]=useState<PasteRow[]>([])
 const [issue,setIssue]=useState('')
 const [reviewed,setReviewed]=useState(false)
 const [source,setSource]=useState<string|null>(null)
 const [readVersion,setReadVersion]=useState(0)
 const stale=rows.length>0&&source!==raw
 useEffect(()=>{onDraftChange(Boolean(raw.trim()||rows.length))},[raw,rows.length,onDraftChange])
 function patch(i:number,update:Partial<PasteRow>){setRows(old=>old.map((r,index)=>index===i?{...r,...update}:r));setReviewed(false);setIssue('')}
 function parse(){
  if(source===raw)return
  setIssue('')
  try{
   const next=parseIngredientPaste(raw)
   if(!next.length)throw Error('材料を貼り付けてください。')
   if(rows.length&&!window.confirm('現在の確認結果と編集内容を破棄し、新しい材料一覧を読み取りますか？'))return
   setRows(next);setSource(raw);setReviewed(false);setReadVersion(v=>v+1)
  }catch(e){setIssue(e instanceof Error?e.message:'材料を読み取れませんでした。')}
 }
 function useRows(){if(!reviewed||stale)return;setIssue('');try{const result=confirmedPasteRows(rows);apply(result);setRaw('');setRows([]);setSource(null);setReviewed(false)}catch(e){setIssue(e instanceof Error?e.message:'材料を確認してください。')}}
 const invalidWeight=(r:PasteRow)=>!r.omit&&Boolean(r.grams)&&!validPasteWeight(Number(r.grams))
 const unresolved=rows.filter(r=>!r.omit&&(!r.food||!r.grams)).length
 const invalidWeights=rows.filter(invalidWeight).length
 return <details open={initialRaw?true:undefined}><summary>材料一覧をまとめて貼り付ける</summary>
 <p className="muted">材料名とg・kgの重量を読み取ります。個数・大さじ・小さじ・mlは各行の換算欄で確認できます。適量・範囲は推測で換算しません。元の人数は別欄に入力してください。貼り付けた文章は端末内で処理します。</p>
 <label>材料一覧<textarea value={raw} maxLength={6000} rows={5} placeholder={'鶏むね肉 250g\nキャベツ 200g\nしょうゆ 大さじ1'} onChange={e=>{setRaw(e.currentTarget.value);setIssue('')}}/></label>
 <button type="button" disabled={source===raw} onClick={parse}>材料を読み取る</button>
 {stale&&<p role="status">材料一覧の文章が変わりました。再読み取りするか、元の文章に戻してから反映してください。確認済みの編集はまだ保持しています。</p>}
 {rows.length>0&&<>
 <p>読取 {rows.length}行 ／ 未入力 {unresolved}行 ／ 対象外 {rows.filter(r=>r.omit).length}行{invalidWeights>0&&<> ／ 重量の修正が必要 {invalidWeights}行</>}</p>
 {rows.map((r,i)=>{const invalid=invalidWeight(r),hintId=weightHintId+'-'+i;return <fieldset key={readVersion+':'+i}><legend>確認 {i+1}</legend><p>{r.source}</p>
 <label className="check"><input type="checkbox" checked={r.omit} onChange={e=>patch(i,{omit:e.currentTarget.checked})}/>対象外（例：水、見出し）</label>
 {!r.omit&&<>
 <label>対応する食材<select value={r.food} onChange={e=>patch(i,{food:e.currentTarget.value as FoodId|'',grams:''})}><option value="">選択してください</option>{foodIds().map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
 {r.food&&<p className="muted">{foods[r.food].basis}</p>}
 {r.food&&<IngredientMeasure key={r.food+':'+r.source} food={r.food} source={r.source} apply={grams=>patch(i,{grams})}/>}
 <label>確認した正味重量（g）<input type="number" min={0.25} max={10000} step={0.25} aria-invalid={invalid||undefined} aria-describedby={invalid?hintId:undefined} value={r.grams} onChange={e=>patch(i,{grams:e.currentTarget.value})}/></label>
 {invalid&&<p id={hintId} className="muted">正味重量は0.25〜10,000gの範囲で、0.25g刻みで入力してください。</p>}
 </>}</fieldset>})}
 <p className="muted">材料を省略すると栄養・アレルギー・買い物の計算が不正確になります。未対応食材や量不明の調味料を対象外にして献立に登録しないでください。同じ食材は合算します。</p>
 <label className="check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.currentTarget.checked)}/>元の材料一覧と照合し、食材の種類・可食部重量・対象外の行を確認した</label>
 <button type="button" disabled={!reviewed||stale||unresolved>0||invalidWeights>0} onClick={useRows}>確認した材料を入力欄へ反映</button>
 </>}
 {issue&&<p role="alert">{issue}</p>}
 </details>
}
