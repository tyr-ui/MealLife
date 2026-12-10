import {useCallback,useId,useRef,useState,type FormEvent} from 'react'
import {externalKinds,externalLabels,externalMealSchema,type ExternalMeal} from '../domain/externalMeals'
import {nutrients,nutrientLabels} from '../domain/composition'
import {addDays,formatDay} from '../domain/dates'
import type {Member} from '../domain/state'
import type {Commit} from '../data/useHousehold'
const draftSignature=(form:HTMLFormElement)=>JSON.stringify(Array.from(new FormData(form).entries()))
export function ExternalMeals({member,today,week,commit,onDraftChange}:{member:Member;today:string;week:string;commit:Commit;onDraftChange:(dirty:boolean)=>void}){
 const [editing,setEditing]=useState<ExternalMeal|null>(null)
 const [editorRevision,setEditorRevision]=useState(0)
 const latestEdit=editing?member.externalMeals?.find(row=>row.id===editing.id):undefined
 const stale=editing!==null&&JSON.stringify(editing)!==JSON.stringify(latestEdit)
 const [show,setShow]=useState(false)
 const [error,setError]=useState('')
 const [savedOutsideWeek,setSavedOutsideWeek]=useState('')
 const [operation,setOperation]=useState<'save'|'delete'|null>(null)
 const busy=operation!==null
 const [saveIssue,setSaveIssue]=useState('')
 const [hiddenNutrientIssue,setHiddenNutrientIssue]=useState('')
 const nutrientIssueId=useId()
 const draftForm=useRef<HTMLFormElement|null>(null)
 const draftBaseline=useRef('')
 const rememberDraft=useCallback((form:HTMLFormElement|null)=>{
  draftForm.current=form
  draftBaseline.current=form?draftSignature(form):''
  onDraftChange(false)
 },[onDraftChange])
 const hasDraft=()=>Boolean(draftForm.current&&draftSignature(draftForm.current)!==draftBaseline.current)
 function closeEditor(){setShow(false);setEditing(null);setError('');setSaveIssue('');setHiddenNutrientIssue('')}
 function moveEditor(next:ExternalMeal|null){
  if(busy||(show&&editing?.id===next?.id))return
  if(hasDraft()&&!window.confirm('未保存の食事入力があります。破棄して編集対象を切り替えますか？'))return
  setEditing(next);setShow(true);setError('');setSaveIssue('');setSavedOutsideWeek('');setHiddenNutrientIssue('')
 }
 function requestClose(){
  if(busy)return
  if(hasDraft()&&!window.confirm('未保存の食事入力があります。破棄して閉じますか？'))return
  closeEditor()
 }
 function reloadEditor(){
  if(busy||!stale||!latestEdit||latestEdit.stockUse)return
  if(hasDraft()&&!window.confirm('未保存の食事入力を破棄して最新の食事記録を読み込みますか？'))return
  setEditing(latestEdit);setEditorRevision(n=>n+1);setError('');setSaveIssue('');setHiddenNutrientIssue('')
 }
 const weekEnd=addDays(week,6)
 const futureWeek=week>today
 const rows=(member.externalMeals??[]).filter(r=>r.date>=week&&r.date<=weekEnd).sort((a,b)=>b.date.localeCompare(a.date))
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||stale||editing?.stockUse)return;setError('');setSaveIssue('')
  const form=new FormData(e.currentTarget)
  const amounts=Object.fromEntries(nutrients.flatMap(k=>{const v=String(form.get(k)??'').trim();return v===''?[]:[[k,Number(v)]]}))
  const parsed=externalMealSchema.safeParse({id:editing?.id??crypto.randomUUID(),date:form.get('date'),title:form.get('title'),kind:form.get('kind'),accuracy:form.get('accuracy'),amounts})
  if(!parsed.success||parsed.data.date>today){setSaveIssue('日付・名称・栄養量を確認してください。未来の食事は記録できません。');return}
  const record=parsed.data,original=editing
  setOperation('save')
  try{
   const saved=await commit(current=>{
    const own=current.members.find(m=>m.id===member.id)
    if(!own)throw Error('メンバーが見つかりません。')
    const currentRows=own.externalMeals??[]
    if(original&&JSON.stringify(currentRows.find(r=>r.id===original.id))!==JSON.stringify(original))throw Error('別の端末で更新されました。開き直してください。')
    if(!original&&currentRows.length>=365)throw Error('個人記録が365件に達しました。不要な記録を整理してください。')
    return {state:{...current,members:current.members.map(m=>m.id===member.id?{...m,externalMeals:[...currentRows.filter(r=>r.id!==record.id),record]}:m)}}
   })
   if(saved){
    setSavedOutsideWeek(record.date<week||record.date>weekEnd?record.date:'')
    closeEditor()
   }
   else setSaveIssue('食事記録を保存できませんでした。入力は残っています。内容を確認して再試行できます。')
  }finally{setOperation(null)}
 }
 async function remove(row:ExternalMeal){
  if(busy)return
  const deletingEdited=show&&editing?.id===row.id
  const question=row.stockUse?'栄養記録を削除しますか？ 使用済みの在庫は戻りません。実物が残っている場合は冷蔵庫で数量を補正してください。':'この食事記録を削除しますか？'
  if(!window.confirm(question+(deletingEdited&&hasDraft()?' 未保存の食事入力も破棄されます。':'')))return
  setOperation('delete');setError('');setSavedOutsideWeek('')
  try{const ok=await commit(current=>{
   const own=current.members.find(m=>m.id===member.id)
   if(JSON.stringify(own?.externalMeals?.find(r=>r.id===row.id))!==JSON.stringify(row))throw Error('別の端末で変更されました。')
   return {state:{...current,members:current.members.map(m=>m.id===member.id?{...m,externalMeals:(m.externalMeals??[]).filter(r=>r.id!==row.id)}:m)}}
  });if(ok&&deletingEdited)closeEditor();else if(!ok)setError('削除できませんでした。画面のエラーを確認してください。')}finally{setOperation(null)}
 }
 return <section>
  <h3>外食・間食・コンビニ食（{rows.length}件）</h3>
  <p className="muted">自宅の食事記録とは別に、実際に食べたものを登録します。同じ食事を二重登録しないでください。共有モードでは本人だけが閲覧できます。栄養量が分からない項目は空欄にしてください。</p>
  <button type="button" disabled={busy||futureWeek} onClick={()=>moveEditor(null)}>外食・間食を記録</button>
  {futureWeek&&<p className="muted">過去または今週を表示してから記録してください。</p>}
  {error&&!stale&&<p className="notice error" role="alert">{error}</p>}
  {savedOutsideWeek&&<p className="notice success" role="status">{formatDay(savedOutsideWeek)}の食事記録を保存しました。表示中とは別の週にあります。</p>}
  {stale&&<div className="notice">
   <p role="alert">{latestEdit?'この食事記録が別の画面で変更されました。入力内容は保持しています。':'編集中の食事記録が見つかりません。入力内容を控えて閉じてください。'}</p>
   {latestEdit&&!latestEdit.stockUse&&<button type="button" disabled={busy} onClick={reloadEditor}>最新の食事記録を読み込む</button>}
  </div>}
  {show&&<form key={(editing?.id??'new')+':'+editorRevision} className="stacked-form" ref={rememberDraft} onChange={event=>{
    if(event.target instanceof HTMLInputElement&&event.target.name===hiddenNutrientIssue&&event.target.validity.valid)setHiddenNutrientIssue('')
    onDraftChange(hasDraft())
   }} onInvalidCapture={event=>{
    // Native validation may skip focusing an input that started hidden.
    const field=event.target
    if(!(field instanceof HTMLInputElement))return
    const section=field.closest('details')
    if(!section)return
    section.open=true
    if(event.currentTarget.querySelector(':invalid')!==field)return
    setHiddenNutrientIssue(field.name)
    requestAnimationFrame(()=>{
     if(!field.isConnected||field.validity.valid)return
     field.focus({preventScroll:true})
     field.scrollIntoView({block:'center'})
    })
   }} onSubmit={submit}>
   <label>食べた日<input type="date" name="date" defaultValue={editing?.date??(today>=week&&today<=weekEnd?today:'')} max={today} required/></label>
   <label>食事名<input name="title" required maxLength={100} defaultValue={editing?.title??''}/></label>
   <label>種類<select name="kind" defaultValue={editing?.kind??'restaurant'}>{externalKinds.map(k=><option key={k} value={k}>{externalLabels[k]}</option>)}</select></label>
   <label>栄養量の出典<select name="accuracy" defaultValue={editing?.accuracy??'estimate'}><option value="estimate">概算・不明</option><option value="label">商品表示・公式栄養情報</option></select></label>
   {(['kcal','protein','fat','carb'] as const).map(k=><label key={k}>{nutrientLabels[k][0]}（{nutrientLabels[k][1]}）<input name={k} type="number" min={0} max={20000} step="any" defaultValue={editing?.amounts[k]??''}/></label>)}
   <details><summary>その他の栄養素</summary>{nutrients.filter(k=>!['kcal','protein','fat','carb'].includes(k)).map(k=><div key={k}>
    <label>{nutrientLabels[k][0]}（{nutrientLabels[k][1]}）<input name={k} type="number" min={0} max={20000} step="any"
      aria-invalid={hiddenNutrientIssue===k||undefined} aria-describedby={hiddenNutrientIssue===k?nutrientIssueId:undefined} defaultValue={editing?.amounts[k]??''}/></label>
    {hiddenNutrientIssue===k&&<p id={nutrientIssueId} className="notice error" role="alert">0〜20,000の数値を入力するか、分からない場合は空欄にしてください。</p>}
   </div>)}</details>
   <div className="button-row"><button type="submit" className="primary" disabled={busy||stale}>食事記録を保存</button><button type="button" disabled={busy} onClick={requestClose}>閉じる</button></div>
   {operation==='save'&&<p role="status">食事記録を保存中…</p>}
   {saveIssue&&!stale&&<p className="notice error" role="alert">{saveIssue}</p>}
  </form>}
  {rows.map(row=><article key={row.id} className="panel"><strong>{row.title}</strong><p>{formatDay(row.date)} ・ {externalLabels[row.kind]} ・ {row.accuracy==='label'?'表示値':'概算'}</p><p>{row.amounts.kcal===undefined?'エネルギー不明':row.amounts.kcal+' kcal'} ／ {row.amounts.protein===undefined?'たんぱく質不明':row.amounts.protein+' g'}</p>{row.stockUse&&<p>在庫連携済み：{row.stockUse.grams}g。編集・自動在庫復元はできません。</p>}<div className="button-row">{!row.stockUse&&<button type="button" disabled={busy} onClick={()=>moveEditor(row)}>編集</button>}<button type="button" disabled={busy} onClick={()=>void remove(row)}>削除</button></div></article>)}
  <p className="muted">記録上限365件（本人ごと）。通常の手入力は共有献立・在庫・買い物リストには反映しません。在庫連携済み補食は別途在庫を減らしています。記録の自動取得は未対応です。本人の設定目標がある栄養素について、分かる範囲で献立評価に反映します。共有献立の選択結果は相手にも見えますが、食事名・栄養記録自体は共有しません。</p>
 </section>
}
