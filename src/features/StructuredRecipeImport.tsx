import {useEffect,useRef,useState} from 'react'
import {parseStructuredRecipe,type ImportedRecipe} from '../domain/structuredRecipe'
export function StructuredRecipeImport({apply,onDraftChange}:{apply:(recipe:ImportedRecipe)=>void;onDraftChange:(dirty:boolean)=>void}){
 const [raw,setRaw]=useState('')
 const [preview,setPreview]=useState<ImportedRecipe|null>(null)
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const [cancelled,setCancelled]=useState(false)
 const readAttempt=useRef(0)
 useEffect(()=>()=>{readAttempt.current++},[])
 useEffect(()=>{onDraftChange(busy||Boolean(raw.trim()))},[busy,raw,onDraftChange])
 function read(value:string){setPreview(null);setIssue('');setCancelled(false);try{setPreview(parseStructuredRecipe(value))}catch(e){setIssue(e instanceof Error?e.message:'読み込めませんでした。')}}
 return <details><summary>構造化レシピデータを取り込む（JSON）</summary>
 <p className="muted">利用許可のあるJSON-LD形式のRecipeデータを貼り付けるか、JSONファイルを選択してください。URLのみからの取得には未対応です。元データの画像・手順・説明・評価は取得・保存しません。端末内で解析します。</p>
 <label>レシピJSON<textarea disabled={busy} value={raw} rows={4} maxLength={250000} onChange={e=>{setRaw(e.currentTarget.value);setPreview(null);setIssue('');setCancelled(false)}}/></label>
 <button type="button" disabled={busy||!raw.trim()} onClick={()=>read(raw)}>JSONを読み取る</button>
 <label>JSONファイル<input type="file" accept=".json,.jsonld,application/json,application/ld+json" disabled={busy} onChange={async e=>{
  const file=e.currentTarget.files?.[0];e.currentTarget.value=''
  if(!file||busy)return
  const attempt=++readAttempt.current
  setIssue('');setCancelled(false);setBusy(true)
  try{
   if(file.size>1000000)throw Error('ファイルは1MB以内にしてください。')
   const value=await file.text()
   if(attempt!==readAttempt.current)return
   if(value.length>250000)throw Error('25万文字以内にしてください。')
   const next=parseStructuredRecipe(value)
   if(raw.trim()&&raw!==value&&!window.confirm('現在のJSON入力と読取結果を、選んだファイルの内容に置き換えますか？'))return
   setRaw(value);setPreview(next)
  }catch(err){if(attempt===readAttempt.current)setIssue(err instanceof Error?err.message:'ファイルを読めませんでした。')}finally{if(attempt===readAttempt.current)setBusy(false)}
 }}/></label>
 {busy&&<div className="button-row"><p role="status">JSONファイルを読み取っています。</p><button type="button" onClick={()=>{
  // File.text cannot be aborted; ignore its late result and allow a fresh attempt.
  readAttempt.current++
  setBusy(false);setCancelled(true)
 }}>JSONファイルの読み取りを中止</button></div>}
 {cancelled&&<p role="status">JSONファイルの読み取りを中止しました。元の入力はそのままです。</p>}
 {preview&&<section><h4>読取内容</h4>
 <p>料理名：{preview.title}</p>
 <p>参照URL：{preview.url||'未確認（入力が必要）'}</p>
 <p>元の人数：{preview.servings||'未確認（入力が必要）'}</p>
 <p>材料：{preview.ingredients.split('\n').length}行</p>
 <p className="muted">反映後も元のページで人数・参照URL・全材料を確認してください。範囲や不明な人数は推測しません。</p>
 <button type="button" disabled={busy} onClick={()=>{if(busy||!window.confirm('現在の料理名・参照URL・人数・材料入力を置き換えますか？保存はまだ行われません。'))return;apply(preview);setRaw('');setPreview(null);setCancelled(false)}}>登録欄と材料確認へ反映</button>
 </section>}
 {issue&&<p role="alert">{issue}</p>}
 </details>
}
