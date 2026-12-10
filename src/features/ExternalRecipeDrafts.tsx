import {useEffect,useId,useImperativeHandle,useRef,useState,type FormEvent,type Ref} from 'react'
import {foodIds,foods,type FoodId} from '../domain/catalog'
import {nutrientLabels} from '../domain/composition'
import {externalRecipeDraftSchema,draftAmounts,draftNutrition,type ExternalRecipeDraft} from '../domain/externalRecipeDrafts'
import type {ScreenProps} from './context'
import {ExternalRecipeSearch} from './ExternalRecipeSearch'
import {IngredientPaste} from './IngredientPaste'
import {StructuredRecipeImport} from './StructuredRecipeImport'

type DraftStatus={dirty:boolean;busy:boolean}
type DraftStale='updated'|'deleted'|null
function DraftForm({initial,commit,done,suggestedTitle,status,removing,stale,reload,onDraftChange}:{initial?:ExternalRecipeDraft;commit:ScreenProps['commit'];done:()=>void;suggestedTitle?:string;status:Ref<DraftStatus>;removing:boolean;stale:DraftStale;reload:()=>void;onDraftChange:(dirty:boolean)=>void}){
 const weightHintId=useId()
 const [rows,setRows]=useState<{food:FoodId|'';grams:string}[]>(initial?.ingredients.map(r=>({food:r.food,grams:String(r.grams)}))??[{food:'',grams:''}])
 const [title,setTitle]=useState(initial?.title??suggestedTitle??'')
 const [url,setUrl]=useState(initial?.url??'')
 const [sourceServings,setSourceServings]=useState(String(initial?.sourceServings??2))
 const [imported,setImported]=useState({key:0,raw:''})
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const fingerprint=JSON.stringify([title,url,sourceServings,rows])
 const baseline=useRef(fingerprint)
 const [ingredientDraft,setIngredientDraft]=useState(false)
 const [jsonDraft,setJsonDraft]=useState(false)
 const dirty=fingerprint!==baseline.current||ingredientDraft||jsonDraft
 useEffect(()=>{onDraftChange(dirty)},[dirty,onDraftChange])
 useEffect(()=>()=>onDraftChange(false),[onDraftChange])
 useImperativeHandle(status,()=>({dirty,busy}),[dirty,busy])
 function close(){
  if(!dirty||window.confirm('未保存のレシピ入力があります。破棄して閉じますか？'))done()
 }
 function patch(index:number,change:Partial<typeof rows[number]>){setRows(old=>old.map((r,i)=>i===index?{...r,...change}:r))}
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||removing||stale)return
  const fields=new FormData(event.currentTarget)
  const parsed=externalRecipeDraftSchema.safeParse({id:initial?.id??crypto.randomUUID(),title:fields.get('title'),url:fields.get('url'),sourceServings:Number(fields.get('servings')),ingredients:rows.map(r=>({food:r.food,grams:Number(r.grams)}))})
  if(!parsed.success){setIssue('料理名・URL・元の人数・各食材の正味量を確認してください。同じ食材は合計して1行で入力します。');return}
  if(ingredientDraft||jsonDraft){
   const pending=ingredientDraft&&jsonDraft?'材料一覧とレシピJSON':ingredientDraft?'材料一覧':'レシピJSON'
   if(!window.confirm('未反映の'+pending+'があります。破棄して、登録欄に反映済みの内容だけを保存しますか？'))return
  }
  const draft={...parsed.data,url:new URL(parsed.data.url).href}
  setBusy(true);setIssue('')
  try{
   const ok=await commit(latest=>{
    const drafts=latest.externalRecipeDrafts??[]
    if(initial&&JSON.stringify(drafts.find(r=>r.id===initial.id))!==JSON.stringify(initial))throw Error('別の端末で変更されました。編集を開き直してください。')
    if(!initial&&drafts.length>=50)throw Error('登録は50件までです。不要な下書きを整理してください。')
    return {state:{...latest,externalRecipeDrafts:[...drafts.filter(r=>r.id!==draft.id),draft]},message:'参照レシピの材料を保存しました。'}
   })
   if(ok)done();else setIssue('保存できませんでした。画面のエラーを確認してください。')
  }finally{setBusy(false)}
 }
 return <form className="stacked-form" onSubmit={save}>
  {stale&&<div className="notice">
   <p role="alert">{stale==='updated'?'別の画面でこのレシピが更新されました。編集中の内容は保持しています。':'編集中のレシピは削除されました。入力を控えてから閉じてください。'}</p>
   {stale==='updated'&&<button type="button" disabled={busy||removing} onClick={()=>{
    if(!dirty||window.confirm('未保存のレシピ入力を破棄して最新の内容を読み込みますか？'))reload()
   }}>最新のレシピを読み込む</button>}
  </div>}

  <StructuredRecipeImport onDraftChange={setJsonDraft} apply={data=>{setTitle(data.title);setUrl(data.url);setSourceServings(data.servings);setRows([{food:'',grams:''}]);setImported(old=>({key:old.key+1,raw:data.ingredients}));setIssue('')}}/>
  <label>参照料理名<input name="title" required maxLength={80} value={title} onChange={e=>setTitle(e.currentTarget.value)}/></label>
  <label>レシピの参照URL<input name="url" type="url" required maxLength={2048} value={url} onChange={e=>setUrl(e.currentTarget.value)}/></label>
  <label>元のレシピの人数<input name="servings" type="number" min={1} max={20} step={1} required value={sourceServings} onChange={e=>setSourceServings(e.currentTarget.value)}/></label>
  <p className="muted">元のレシピ全体の正味重量を入力してください。小さじ・個数・大さじ等は商品表示や実測でgに換算し、材料を推測で登録しないでください。登録済み食材のみ対象です。</p>
  <IngredientPaste key={imported.key} initialRaw={imported.raw} onDraftChange={setIngredientDraft} apply={next=>{if(rows.some(r=>r.food||r.grams)&&!window.confirm('現在入力中の材料を、確認した材料一覧で置き換えますか？'))throw Error('反映を取り消しました。現在の材料は変更していません。');setRows(next);setIssue('')}}/>
  {rows.map((row,i)=><fieldset key={i}><legend>材料 {i+1}</legend>
   <label>食材<select required value={row.food} onChange={e=>patch(i,{food:e.currentTarget.value as FoodId|'',grams:''})}><option value="">食材を選ぶ</option>{foodIds().filter(id=>id===row.food||!rows.some(r=>r.food===id)).map(id=><option key={id} value={id}>{foods[id].name}</option>)}</select></label>
   {row.food&&<p className="muted">{foods[row.food].basis}</p>}
   <label>正味量（g）<input type="number" min={0.25} max={10000} step={0.25} required aria-describedby={row.food&&!row.grams?weightHintId+'-'+i:undefined} value={row.grams} onChange={e=>patch(i,{grams:e.currentTarget.value})}/></label>
   {row.food&&!row.grams&&<p id={weightHintId+'-'+i} className="muted">選んだ食材の正味量を入力してください。</p>}
   {rows.length>1&&<button type="button" onClick={()=>setRows(old=>old.filter((_,index)=>index!==i))}>この材料を削除</button>}
  </fieldset>)}
  <button type="button" disabled={rows.length>=20} onClick={()=>setRows(old=>[...old,{food:'',grams:''}])}>＋ 材料を追加</button>
  <p className="muted">料理名・URL・材料・重量は2人で共有されます。個人用のアクセス情報や秘密を含むURL、第三者の写真・調理手順の転載は登録しないでください。</p>
  {issue&&<p role="alert">{issue}</p>}
  <div className="button-row"><button type="submit" disabled={busy||removing||Boolean(stale)}>材料の下書きを保存</button><button type="button" disabled={busy||removing} onClick={close}>閉じる</button></div>
 </form>
}
function Preview({draft}:{draft:ExternalRecipeDraft}){
 const [servings,setServings]=useState('2')
 const n=Number(servings)
 const valid=Number.isFinite(n)&&n>0&&n<=20
 return <>
 <label>試算する人数<input type="number" min={0.5} max={20} step={0.25} value={servings} onChange={e=>setServings(e.currentTarget.value)}/></label>
 {valid&&<ul>{draftAmounts(draft,n).map(r=><li key={r.food}>{foods[r.food].name} {r.grams.toLocaleString('ja-JP',{maximumFractionDigits:2})} g</li>)}</ul>}
 <p>登録した材料のみの1人前栄養概算：{draftNutrition(draft).map(r=>nutrientLabels[r.key][0]+' '+(r.value===null?'不明':r.value.toFixed(1)+' '+nutrientLabels[r.key][1]+(r.missing?'（一部）':''))).join(' ／ ')}</p>
 <p className="muted">未登録の材料・調味料は計算に含まれません。アレルギー・原材料は参照先と商品表示で確認してください。</p>
 </>
}
export function ExternalRecipeDrafts({state,commit,onDraftChange}:Pick<ScreenProps,'state'|'commit'>&{onDraftChange:(dirty:boolean)=>void}){
 const [editing,setEditing]=useState<'new'|ExternalRecipeDraft|null>(null)
 const drafts=state.externalRecipeDrafts??[]
 const latestEdit=editing&&editing!=='new'?drafts.find(d=>d.id===editing.id):undefined
 const stale:DraftStale=!editing||editing==='new'?null:!latestEdit?'deleted':JSON.stringify(latestEdit)!==JSON.stringify(editing)?'updated':null

 const [suggestedTitle,setSuggestedTitle]=useState('')
 const [formKey,setFormKey]=useState(0)
 const [removing,setRemoving]=useState<string|null>(null)
 const status=useRef<DraftStatus>(null)
 function reload(){
  if(stale!=='updated'||!latestEdit)return
  setEditing(latestEdit);setFormKey(k=>k+1)
 }
 function maySwitch(){
  return !removing&&!status.current?.busy&&(!status.current?.dirty||window.confirm('未保存のレシピ入力があります。破棄して編集対象を切り替えますか？'))
 }
 function openNew(title=''){
  if((editing==='new'&&title===suggestedTitle)||!maySwitch())return
  setSuggestedTitle(title);setFormKey(k=>k+1);setEditing('new')
 }
 function openExisting(draft:ExternalRecipeDraft){
  if((editing&&editing!=='new'&&editing.id===draft.id)||!maySwitch())return
  setEditing(draft)
 }
 async function removeDraft(draft:ExternalRecipeDraft){
  if(removing||status.current?.busy)return
  const editingThis=Boolean(editing&&editing!=='new'&&editing.id===draft.id)
  const reminder=editingThis&&status.current?.dirty?' 未保存のレシピ入力も破棄されます。':''
  if(!window.confirm('この材料メモを削除しますか？'+reminder))return
  setRemoving(draft.id)
  try{
   const removed=await commit(latest=>{
    if(JSON.stringify((latest.externalRecipeDrafts??[]).find(r=>r.id===draft.id))!==JSON.stringify(draft))throw Error('記録が変更されました。再確認してください。')
    return {state:{...latest,externalRecipeDrafts:(latest.externalRecipeDrafts??[]).filter(r=>r.id!==draft.id)}}
   })
   if(removed)setEditing(current=>current&&current!=='new'&&current.id===draft.id?null:current)
  }finally{setRemoving(null)}
 }
 return <section className="panel">
 <h2>外部レシピの材料メモ</h2>
 <p>参照先と確認済みの材料・重量を共有し、人数変更と栄養を試算します。保存後、献立画面の外部レシピ選択から利用できます。URLの内容は自動取得しません。</p>
 <ExternalRecipeSearch register={openNew}/>
 <button type="button" onClick={()=>openNew()}>＋ 参照レシピの材料を登録</button>
 {editing&&<DraftForm key={(editing==='new'?'new':editing.id)+':'+formKey} suggestedTitle={suggestedTitle} initial={editing==='new'?undefined:editing} commit={commit} done={()=>setEditing(null)} status={status} stale={stale} reload={reload} onDraftChange={onDraftChange} removing={Boolean(editing!=='new'&&removing===editing.id)}/>}
 <p>{drafts.length} / 50件</p>
 {drafts.map(d=><details key={d.id}><summary>{d.title}</summary><p><a href={d.url} target="_blank" rel="noreferrer noopener">元のレシピを開く（{new URL(d.url).hostname}）</a> ／ 元の分量 {d.sourceServings}人分</p>
 <Preview draft={d}/>
 <div className="button-row"><button type="button" disabled={Boolean(removing)} onClick={()=>openExisting(d)}>材料を編集</button><button type="button" disabled={Boolean(removing)} onClick={()=>void removeDraft(d)}>削除</button></div></details>)}
 </section>
}
