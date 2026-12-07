import { useEffect, useRef, useState } from 'react'
import { budgetReceiptDraft } from '../domain/budgetReceiptDraft'
import { formatLedgerTransfer } from '../domain/ledgerTransfer'
import { foods } from '../domain/catalog'
import type { Lot, State } from '../domain/state'

import { beginClipboardWrite, useClipboardState } from './clipboard'

export function BudgetReceiptHandoff({state,records,week,onDraftChange}:{state:State;records:Lot[];week:string;onDraftChange:(key:string,dirty:boolean)=>void}){
 const [selected,setSelected]=useState<string[]>([])
 const [total,setTotal]=useState('')
 const [reviewed,setReviewed]=useState(false)
 const [issue,setIssue]=useState('')
 const [copied,setCopied]=useState('')
 const [copying,setCopying]=useState(false)
 const {pending:clipboardPending,generation:clipboardGeneration}=useClipboardState()
 const [resultGeneration,setResultGeneration]=useState(-1)
 const currentResult=resultGeneration===clipboardGeneration
 const rows=records.filter(r=>r.purchase?.storeId&&r.purchase.spent!==null)
 const selectedRows=rows.filter(row=>selected.includes(row.id))
 const selectionMissing=selectedRows.length!==selected.length
 const selectedSubtotal=selectedRows.reduce((sum,row)=>sum+(row.purchase?.spent??0),0)
 let draft:ReturnType<typeof budgetReceiptDraft>|undefined
 let problem=''
 if(selectionMissing){problem='選択した購入記録が更新されました。選択を解除して、元のレシートから選び直してください。'}
 else if(selected.length&&total.trim()){
  try{draft=budgetReceiptDraft(state,selected,Number(total))}
  catch(e){problem=e instanceof Error?e.message:'購入情報を確認してください。'}
 }
 let transfer=''
 if(draft){try{transfer=formatLedgerTransfer(draft)}catch{/* legacy receipt text remains available */}}
 // Confirmation is tied to the exact preview, including changes from another device.
 const signature=draft?JSON.stringify([selected,draft]):''
 const [confirmedSignature,setConfirmedSignature]=useState('')
 const confirmed=reviewed&&signature!==''&&confirmedSignature===signature
 const [copiedSignature,setCopiedSignature]=useState('')
 const copyAttempt=useRef(0)
 useEffect(()=>{copyAttempt.current++;setReviewed(false);setConfirmedSignature('');setCopied('');setCopiedSignature('');setIssue('')},[signature,week])
 useEffect(()=>()=>{copyAttempt.current++},[])
 const dirty=copying||(Boolean(selected.length||total.trim())&&!(confirmed&&currentResult&&copiedSignature===signature))
 const draftKey='receipt-handoff:'+week
 useEffect(()=>{onDraftChange(draftKey,dirty)},[draftKey,dirty,onDraftChange])
 useEffect(()=>()=>onDraftChange(draftKey,false),[draftKey,onDraftChange])
 function invalidateCopy(){copyAttempt.current++;setReviewed(false);setCopied('');setCopiedSignature('');setIssue('')}
 function clear(){setSelected([]);setTotal('');setConfirmedSignature('');invalidateCopy()}
 async function copy(value:string,label:string,complete=false){
  if(!confirmed)return
  const write=beginClipboardWrite()
  if(!write){setIssue('前のコピー処理が終わってから再試行してください。');return}
  setCopying(true);setResultGeneration(write.generation)
  const attempt=++copyAttempt.current
  setIssue('');setCopied('');setCopiedSignature('')
  try{await navigator.clipboard.writeText(value);if(copyAttempt.current!==attempt)return;setCopied(label+'をコピーしました。');if(complete)setCopiedSignature(signature)}
  catch{if(copyAttempt.current===attempt)setIssue('コピーできませんでした。表示欄を長押しして手動でコピーしてください。')}
  finally{write.release();setCopying(false)}
 }
 return <details>
  <summary>共通家計簿へレシート情報を渡す</summary>
  <p>元のレシート1枚に対応する、税込の実支払額を登録済みの食材だけを選択します。購入日・店舗が同じでも別の会計は混ぜないでください。</p>
  <p className="muted">先に家計簿でカード通知・既存明細を確認してください。同じ支出があれば新規登録せず、食費内訳だけを修正します。通知が未着なら確定明細と照合してから登録してください。</p>
  {rows.length===0?<p>購入先・金額を登録済みの食材がありません。</p>:<fieldset><legend>レシートに対応する購入記録</legend>
   {rows.map(row=><label key={row.id} className="check"><input type="checkbox" checked={selected.includes(row.id)} onChange={e=>{const checked=e.currentTarget.checked;setSelected(old=>checked?[...old,row.id]:old.filter(id=>id!==row.id));invalidateCopy()}}/>{new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric'}).format(new Date(row.at))} {state.stores?.find(s=>s.id===row.purchase?.storeId)?.name??'店舗不明'} ／ {foods[row.foodId].name} {row.purchase?.spent}円</label>)}
  </fieldset>}
  {selected.length>0&&<div><p>選択中 {selectedRows.length}件 ／ 食費小計 {selectedSubtotal.toLocaleString('ja-JP')}円</p><button type="button" onClick={()=>{setSelected([]);setConfirmedSignature('');invalidateCopy()}}>購入記録の選択をすべて解除</button></div>}
  <label>元のレシートの支払総額（税込円）<input type="number" min={1} max={100000000} step={1} value={total} onChange={e=>{setTotal(e.currentTarget.value);invalidateCopy()}}/></label>
  {(selected.length>0||total.trim())&&<button type="button" onClick={clear}>連携入力を取り消す</button>}
  {problem&&<p role="alert">{problem}</p>}
  {draft&&<>
   <p>{draft.date} ／ {draft.store}</p><p>支払総額 {draft.receiptTotal.toLocaleString('ja-JP')}円 ／ 食費内訳 {draft.foodSubtotal.toLocaleString('ja-JP')}円 ／ その他・未分類 {draft.unallocated.toLocaleString('ja-JP')}円</p>
   <label className="check"><input type="checkbox" checked={confirmed} onChange={e=>{copyAttempt.current++;setReviewed(e.currentTarget.checked);setConfirmedSignature(signature);setCopied('');setCopiedSignature('');setIssue('')}}/>元のレシートで日付・店舗・税込支払総額・値引き後の食費内訳を確認した</label>
   {confirmed&&<>
    {transfer&&<>
    <button type="button" className="primary" disabled={clipboardPending} onClick={()=>void copy(transfer,'日付・店舗・支払総額・食費内訳',true)}>家計簿連携データを一括コピー</button>
    {!clipboardPending&&<><p className="muted">一括コピーの直後に、下のリンクで家計簿の受付を開き、レシート欄に貼り付け、「アプリ連携データを確認」を選びます。既存のカード明細があればそちらを開いてから貼り付けてください。</p>
    <p><a href="https://futarikakeibo-f281b.web.app/#receipt-import" target="_blank" rel="noopener noreferrer">家計簿のレシート受付を開く（別画面）</a></p>
    <details open={currentResult&&Boolean(issue)}><summary>連携用テキストを表示</summary><label>一括連携用データ<textarea readOnly rows={4} value={transfer}/></label></details></>}</>}
    {!clipboardPending&&<details open={!transfer||undefined}><summary>個別コピー・旧方式</summary>
    <label>家計簿のレシート文字認識欄用<textarea readOnly rows={2} value={draft.text}/></label>
    <button type="button" onClick={()=>void copy(draft.text,'日付・支払総額')}>日付・支払総額をコピー</button>
    <label>既存明細の内訳確認用メモ<textarea readOnly rows={3} value={draft.memo}/></label>
    <button type="button" onClick={()=>void copy(draft.memo,'食費内訳メモ')}>食費内訳メモをコピー</button>
    </details>}
   </>}
  </>}
  {clipboardPending&&confirmed&&<p role="status">コピー処理中です。完了後に現在の内容を確認してください。</p>}
  {confirmed&&currentResult&&!clipboardPending&&copied&&<p role="status">{copied} 家計簿への登録は未確認です。</p>}{confirmed&&currentResult&&!clipboardPending&&issue&&<p role="alert">{issue}</p>}
  <p className="muted">家計簿へ直接保存する機能ではありません。コピーした内容を家計簿で確認し、店舗名・費目・金額を確定してください。日用品等を含む場合は残額も正しく分類してください。コピー内容はOSのクリップボードに残る場合があります。他のコピー操作をした場合は、家計簿連携データを再コピーしてください。</p>
 </details>
}
