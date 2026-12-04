import { useEffect,useRef,useState } from 'react'
import {RolloverProposal} from './RolloverPanel'
import { createArchiveReadCache } from '../data/archiveReadCache'
import { todayJst } from '../domain/dates'
import { findRecipe,foods,mealLabels } from '../domain/catalog'
import { externalLabels } from '../domain/externalMeals'
import { activityLabels } from '../domain/activity'
import { downloadBrowserArchive,readBrowserHistory,downloadSplitIndex,downloadSplitGeneration,downloadNormalizedIndex,downloadNormalizedGeneration,type ArchiveReadPhase } from '../data/browserHistory'
import { openSplitBackup,type SplitArchiveHeader } from '../data/archiveSplitBackup'
import {openNormalizedBackup,type NormalizedHeader} from '../data/normalizedSplitBackup'
import {auditArchiveFiles} from '../data/archiveEquivalence'
import {approveNormalizedReadMode,activateNormalizedReadMode,approveInheritedNormalizedReadMode} from '../data/normalizedReadCutover'
import { backupUsage } from '../data/archiveRecovery'
import { readArchiveBackup } from '../data/archiveBackup'
import { listNormalizedGenerations,saveNormalizedArchive,inspectNormalizedArchive } from '../data/normalizedArchiveStore'
import { prepareNormalizedMonthIndex,advanceNormalizedMonthIndex,certifyNormalizedIndexedMonth,readNormalizedIndexedMonth } from '../data/normalizedMonthStore'
import type { Generation } from '../data/generationHistory'
import { readStandaloneStoredMonth } from '../data/standaloneNormalizedStore'
import { cloudError } from '../data/useCloudHousehold'
import type { CloudSession } from '../data/cloud'

type History=Awaited<ReturnType<typeof readBrowserHistory>>
type Review=Awaited<ReturnType<typeof inspectNormalizedArchive>>
export function ArchiveHistory({session,back}:{session:CloudSession;back:()=>void}){
 const [month,setMonth]=useState(todayJst().slice(0,7))
 const [loaded,setLoaded]=useState<{month:string;history:History}>()
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 const [readPhase,setReadPhase]=useState<ArchiveReadPhase>()
 const [backupMessage,setBackupMessage]=useState('')
 const [splitHeader,setSplitHeader]=useState<SplitArchiveHeader>()
 const [exported,setExported]=useState<string[]>([])
 const [normalizedHeader,setNormalizedHeader]=useState<NormalizedHeader>()
 const [normalizedExported,setNormalizedExported]=useState<string[]>([])
 const [auditLegacy,setAuditLegacy]=useState<File[]>([])
 const [auditNormalized,setAuditNormalized]=useState<File[]>([])
 const [auditMessage,setAuditMessage]=useState('')
 const [generations,setGenerations]=useState<Generation[]>([])
 const [generation,setGeneration]=useState('')
 const [review,setReview]=useState<Review>()
 const [operationMessage,setOperationMessage]=useState('')
 const [directReads,setDirectReads]=useState<{partReads:number;indexReads:number}>()
 const [cache]=useState(createArchiveReadCache)
 useEffect(()=>()=>cache.clear(),[cache,session])
 const running=useRef(false)
 const result=loaded?.month===month?loaded.history:undefined
 async function read(standalone=false){
  if(running.current)return
  running.current=true
  setBusy(true);setIssue('');setLoaded(undefined);setDirectReads(undefined);setReadPhase(undefined)
  try{
   if(standalone){
    const result=await readStandaloneStoredMonth(session,month)
    setLoaded({month,history:{...result.history,archiveReads:{serverReads:result.normalizedReads,hits:0}}})
   }else setLoaded({month,history:await readBrowserHistory(session,month,cache,setReadPhase)})
  }
  catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false);setReadPhase(undefined)}
 }
 async function backup(file?:File){
  if(running.current)return
  running.current=true;setBusy(true);setIssue('');setBackupMessage('')
  try{
   if(file){
    const restored=await readArchiveBackup(file,session.member)
    const usage=backupUsage(restored)
    setBackupMessage('全'+restored.generations.length+'世代と現行文書の復元検証が完了しました。対象文書 '+usage.documents.toLocaleString('ja-JP')+'件、論理JSON '+usage.payloadBytes.toLocaleString('ja-JP')+' B。実際のFirestore課金量ではありません。保存先には書き込んでいません。')
   }else{
    const count=await downloadBrowserArchive(session)
    setBackupMessage('全'+count+'世代と現行文書のJSONを書き出しました。ダウンロード先を確認してください。')
   }
  }catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 async function splitBackup(action:'index'|'generation'|'verify',id?:string,files?:File[]){
  if(running.current)return
  running.current=true;setBusy(true);setIssue('');setBackupMessage('')
  try{
   if(action==='index'){
    setSplitHeader(undefined);setExported([])
    const header=await downloadSplitIndex(session)
    setSplitHeader(header)
    setBackupMessage('索引ファイルを書き出しました。続けて全世代のファイルを保存してください。')
   }else if(action==='generation'&&splitHeader&&id){
    await downloadSplitGeneration(session,splitHeader,id)
    setExported(previous=>Array.from(new Set([...previous,id])))
    setBackupMessage('世代ファイルを書き出しました。ダウンロード先を確認してください。')
   }else if(action==='verify'&&files){
    const source=await openSplitBackup(files,session.member)
    for(const {id} of source.header.index.generations)await source.loadGeneration(id)
    setBackupMessage('分割バックアップ全'+source.header.index.generations.length+'世代と現行文書の復元検証が完了しました。保存先への書込みはしていません。')
   }
  }catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 async function normalizedBackup(action:'index'|'generation'|'verify',id?:string,files?:File[]){
  if(running.current)return
  running.current=true;setBusy(true);setIssue('');setBackupMessage('')
  try{
   if(action==='index'){
    setNormalizedHeader(undefined);setNormalizedExported([])
    setNormalizedHeader(await downloadNormalizedIndex(session))
    setBackupMessage('独立バックアップの索引を書き出しました。続けて全世代を保存してください。')
   }else if(action==='generation'&&normalizedHeader&&id){
    await downloadNormalizedGeneration(session,normalizedHeader,id)
    setNormalizedExported(previous=>Array.from(new Set([...previous,id])))
    setBackupMessage('世代ファイルを書き出しました。端末で保存を確認してください。')
   }else if(action==='verify'&&files){
    const source=await openNormalizedBackup(files,session.member)
    const result=await source.verify()
    setBackupMessage('独立バックアップ全'+result.generations+'世代の本文・世代横断参照の検証が完了しました。保存先への書込みはしていません。')
   }
  }catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 async function audit(approve=false){
  if(running.current||!auditLegacy.length||!auditNormalized.length)return
  running.current=true;setBusy(true);setIssue('');setAuditMessage('全ファイルを検証しています。')
  try{
   const progress=(done:number,total:number)=>setAuditMessage('全記録月の比較 '+done+' / '+total)
   if(approve){
    const result=await approveNormalizedReadMode(session,auditLegacy,auditNormalized,progress)
    setAuditMessage('全'+result.recordMonths.length+'記録月を照合し、本人の閲覧切替承認を保存しました。元履歴は保持します。')
   }else{
    const result=await auditArchiveFiles(auditLegacy,auditNormalized,session.member,progress)
    setAuditMessage('全'+result.generations+'世代・'+result.recordMonths.length+'記録月の一致を確認しました。対象月：'+(result.recordMonths.join('、')||'記録なし')+'。元履歴の削除は許可していません。')
   }
  }catch(error){setAuditMessage('');setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 async function inheritRead(){
  if(running.current)return
  running.current=true;setBusy(true);setIssue('');setAuditMessage('')
  try{
   await approveInheritedNormalizedReadMode(session)
   setAuditMessage('前世代の承認と新世代の正規化本文を照合し、本人の継承承認を保存しました。全月の再照合や削除許可ではありません。')
  }catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 async function activateRead(){
  if(running.current)return
  running.current=true;setBusy(true);setIssue('');setAuditMessage('')
  try{
   await activateNormalizedReadMode(session)
   cache.clear();setLoaded(undefined);setDirectReads(undefined)
   setAuditMessage('双方の承認を確認し、現在世代の通常閲覧を正規化形式へ切り替えました。元履歴は保持しています。')
  }catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 async function operate(action:'list'|'normalize'|'inspect'|'prepare'|'advance'|'direct'){
  if(running.current)return
  running.current=true;setBusy(true);setIssue('');setOperationMessage('');setReview(undefined)
  if(action==='direct'||action==='prepare'||action==='advance'){setLoaded(undefined);setDirectReads(undefined)}
  try{
   if(action==='list'){
    const rows=await listNormalizedGenerations(session)
    setGenerations(rows);setGeneration(rows.at(-1)?.id??'')
    setOperationMessage('確定世代を取得しました。')
   }else if(action==='normalize'&&generation){
    await saveNormalizedArchive(session,generation)
    setOperationMessage('共有・本人の正規化候補を照合しました。元履歴は変更していません。')
   }else if(action==='inspect'&&generation){
    setReview(await inspectNormalizedArchive(session,generation))
   }else if(action==='prepare'||action==='advance'){
    if(action==='prepare')await prepareNormalizedMonthIndex(session,month)
    else await advanceNormalizedMonthIndex(session,month)
    const checked=await certifyNormalizedIndexedMonth(session,month)
    setLoaded({month,history:{...checked.history,archiveReads:{serverReads:0,hits:0}}})
    setDirectReads({partReads:checked.partReads,indexReads:checked.indexReads})
    setOperationMessage(checked.verification==='standalone'?'月別索引を保存し、独立履歴との全内容一致を確認しました。':'月別索引を保存し、従来方式との全内容一致を確認しました。')
   }else if(action==='direct'){
    const direct=await readNormalizedIndexedMonth(session,month)
    setLoaded({month,history:{...direct.history,archiveReads:{serverReads:0,hits:0}}})
    setDirectReads({partReads:direct.partReads,indexReads:direct.indexReads})
    setOperationMessage('月別索引から履歴を取得しました。旧manifestの再取得はありません。')
   }
  }catch(error){setIssue(cloudError(error))}
  finally{running.current=false;setBusy(false)}
 }
 return <main id="main" tabIndex={-1}>
  <section className="panel">
   <h1>月別履歴（分割保存・試験版）</h1>
   <p>試験環境専用です。通常の履歴閲覧と正規化候補の検証ができます。過去の献立と購入、本人の個人記録を表示します。現在の在庫や原価、過去の栄養目標の確定値を表示するものではありません。</p>
   <label>履歴の年月<input type="month" value={month} disabled={busy} onChange={event=>{setMonth(event.target.value);setLoaded(undefined);setIssue('')}}/></label>
   <div className="button-row">
    <button type="button" className="primary" disabled={busy||!month} onClick={()=>void read()}>履歴を読み込む</button>
    <button type="button" disabled={busy||!month} onClick={()=>void read(true)}>正規化履歴だけで読み込む</button>
    <button type="button" disabled={busy} onClick={back}>通常画面に戻る</button>
   </div>
   {busy&&<p role="status" data-read-phase={readPhase}>履歴を取得中…</p>}
   {issue&&<p className="notice error" role="alert">{issue}</p>}
  </section>
  <RolloverProposal session={session} disabled={busy}/>
  <section className="panel">
   <details>
    <summary>正規化履歴の準備・容量比較（試験版）</summary>
    <p>管理者が先に共有候補を作成し、各自が本人候補を準備します。元履歴は削除せず、試験用の追加文書のみ保存します。全世代の準備後に指定月の索引を作成してください。</p>
    <button type="button" disabled={busy} onClick={()=>void operate('list')}>確定世代を取得</button>
    {generations.length>0&&<>
     <label>対象世代<select value={generation} disabled={busy} onChange={event=>{setGeneration(event.target.value);setReview(undefined);setOperationMessage('')}}>
      {generations.map(g=><option value={g.id} key={g.id}>{g.cutoff}（{g.id}）</option>)}
     </select></label>
     <div className="button-row">
      <button type="button" disabled={busy||!generation} onClick={()=>void operate('normalize')}>選択世代の正規化候補を準備</button>
      <button type="button" disabled={busy||!generation} onClick={()=>void operate('inspect')}>選択世代の容量を照合</button>
     </div>
    </>}
    {review&&<div>
     <p>対象：{review.id}（元履歴と保存済み候補の全内容を照合済み）</p>
     {([['共有',review.shared],['本人',review.personal]] as const).map(([label,row])=><div key={label}>
      <h3>{label}</h3>
      <p>元履歴 {row.legacy.payloadBytes.toLocaleString('ja-JP')} B ／ 正規化候補 {row.candidate.payloadBytes.toLocaleString('ja-JP')} B</p>
      <p>現在の両形式合計 {row.combinedBytes.toLocaleString('ja-JP')} B ／ 元履歴を置き換えた場合の差 {row.hypotheticalReductionBytes.toLocaleString('ja-JP')} B</p>
     </div>)}
     <p>論理JSONのみの比較で、実際の保存容量や課金量ではありません。削除不可。</p>
     <ul>{review.blockers.map(reason=><li key={reason}>{reason}</li>)}</ul>
    </div>}
    <p>指定月：{month||'未指定'}</p>
    <div className="button-row">
     <button type="button" disabled={busy||!month} onClick={()=>void operate('prepare')}>月別索引を作成して照合</button>
     <button type="button" disabled={busy||!month} onClick={()=>void operate('advance')}>前世代の月別索引を増分更新</button>
     <button type="button" disabled={busy||!month} onClick={()=>void operate('direct')}>月別索引から直接取得</button>
    </div>
    {operationMessage&&<p role="status">{operationMessage}</p>}
   </details>
  </section>
  <section className="panel">
   <h2>全世代のバックアップ（試験版）</h2>
   <p>共有履歴と本人の個人履歴、現行文書を保存します。相手の個人履歴は含まれません。試験ファイルは32 MiB以内です。個人情報を含む暗号化されていないJSONなので、安全な場所で管理してください。</p>
   <button type="button" disabled={busy} onClick={()=>void backup()}>全世代のJSONを書き出す</button>
   <label>バックアップの復元検証<input type="file" accept="application/json,.json" disabled={busy} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void backup(file)}}/></label>
   <p>読み込んだファイルの内容と全世代の照合値を確認します。実データの上書き・移行は行いません。</p>
   <details>
    <summary>大きなバックアップを世代別に保存</summary>
    <p>新しい専用フォルダを用意し、索引と全世代を1ファイルずつ保存してください。ファイル名は変更しないでください。1ファイル32 MiB以内、全体の32 MiB制限はありません。ページ型索引は世代別保存を使用します（最大10,000世代／1回の出力）。暗号化されていません。</p>
    <button type="button" disabled={busy} onClick={()=>void splitBackup('index')}>分割バックアップの索引を書き出す</button>
    {splitHeader&&<>
     <p>書き出しを要求した世代：{exported.length} / {splitHeader.index.generations.length}（実際のファイル保存は端末で確認してください）</p>
     <ul className="clean-list">{splitHeader.index.generations.map(g=><li key={g.id}>
      <button type="button" disabled={busy} onClick={()=>void splitBackup('generation',g.id)}>{g.cutoff} 世代を保存{exported.includes(g.id)?'（書き出し要求済み）':''}</button>
     </li>)}</ul>
    </>}
    <label>分割バックアップの一括検証<input type="file" multiple accept="application/json,.json" disabled={busy} onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';if(files.length)void splitBackup('verify',undefined,files)}}/></label>
   </details>
   <details>
    <summary>正規化形式の独立バックアップ（試験版）</summary>
    <p>元履歴がある世代は元履歴、正規化形式で復元した世代は復元時の照合記録と確認してから、確定履歴と最新文書を保存します。旧設定の完全復元はできません。従来のバックアップも保持してください。暗号化されていない本人用ファイルです。</p>
    <button type="button" disabled={busy} onClick={()=>void normalizedBackup('index')}>独立バックアップの索引を書き出す</button>
    {normalizedHeader&&<>
     <p>書き出しを要求した世代：{normalizedExported.length} / {normalizedHeader.generations.length}（端末で実際の保存を確認してください）</p>
     <ul className="clean-list">{normalizedHeader.generations.map(g=><li key={g.id}>
      <button type="button" disabled={busy} onClick={()=>void normalizedBackup('generation',g.id)}>{g.cutoff} 正規化世代を保存{normalizedExported.includes(g.id)?'（書き出し要求済み）':''}</button>
     </li>)}</ul>
    </>}
    <label>独立バックアップの一括検証<input type="file" multiple accept="application/json,.json" disabled={busy} onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';if(files.length)void normalizedBackup('verify',undefined,files)}}/></label>
    <p>索引と全世代を選択してください。ファイル名は変更しないでください。新形式の復元書込みは空の試験世帯でのみ検証中です。この画面では復元せず、ファイル検証のみ行います。</p>
   </details>
   <details>
    <summary>全記録月の新旧バックアップ照合（試験版）</summary>
    <p>同じ本人・世代・最新文書の従来分割形式と独立形式を比較します。端末内の処理で、履歴の追加・変更・削除はありません。2種類のバックアップは日常データが更新される前に作成してください。</p>
    <label>従来の分割バックアップ<input type="file" multiple accept=".json,application/json" disabled={busy} onChange={event=>{setAuditLegacy(Array.from(event.currentTarget.files??[]));setAuditMessage('')}}/></label>
    <label>正規化形式の独立バックアップ<input type="file" multiple accept=".json,application/json" disabled={busy} onChange={event=>{setAuditNormalized(Array.from(event.currentTarget.files??[]));setAuditMessage('')}}/></label>
    <button type="button" disabled={busy||auditLegacy.length<2||auditNormalized.length<2} onClick={()=>void audit()}>全記録月を照合する</button>
    <p>通常の履歴閲覧を新形式へ切り替える場合、双方が現在の同一共有文書を含むファイルで承認してください。最新文書の更新後は再承認が必要です。切替は現在世代に限定され、次回は新世代の継承承認が可能です。元履歴は保持されます。検証済み月別索引を優先し、最新文書の更新後は再照合するまで通常の比較/取得を行います。</p>
    <button type="button" disabled={busy||auditLegacy.length<2||auditNormalized.length<2} onClick={()=>void audit(true)}>照合して本人の閲覧切替を承認</button>
    <button type="button" disabled={busy} onClick={()=>void inheritRead()}>前世代の承認を継承し、新世代を照合して承認</button>
    {session.member==='m1'&&<button type="button" disabled={busy} onClick={()=>void activateRead()}>双方承認で閲覧を切り替える</button>}
    {auditMessage&&<p role="status">{auditMessage}</p>}
   </details>
   {backupMessage&&<p role="status">{backupMessage}</p>}
  </section>
  {result&&<>
   <section className="panel">
    <h2>{month}の献立・調理履歴</h2>
    {directReads?<p className="muted">月別索引 {directReads.indexReads}件 ／ 対象本文 {directReads.partReads}件（直接取得部分のみ。比較・索引作成・世代カタログ・権限確認・現行文書・課金上の読取は含まない）</p>:<p className="muted">履歴文書の取得 {result.archiveReads.serverReads}件 ／ 画面内で再利用 {result.archiveReads.hits}件（現行文書・権限確認・再試行・課金上の読取は含まない）</p>}
    {result.shared.slots.length===0?<p>記録なし</p>:<ul className="clean-list">{result.shared.slots.map(slot=><li key={slot.date+'/'+slot.meal}>
     <strong>{slot.date} {mealLabels[slot.meal]}</strong>
     <p>{slot.externalPlan?.draft.title??(slot.recipeId?findRecipe(slot.recipeId)?.name??'レシピ記録':'献立未選択')} ／ {slot.preparation?'調理済み':'調理記録なし'}{slot.preparation&&result.personal.eaten.includes(slot.preparation.id)?' ／ 本人食事確認済み':''}</p>
    </li>)}</ul>}
   </section>
   <section className="panel">
    <h2>購入履歴</h2>
    {result.shared.lots.filter(l=>l.purchase&&new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(l.at)).startsWith(month)).length===0?<p>記録なし</p>:<ul className="clean-list">{result.shared.lots.filter(l=>l.purchase&&new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(l.at)).startsWith(month)).map(l=><li key={l.id}>{foods[l.foodId].name} ／ {l.purchase!.grams}g ／ {l.purchase!.spent===null?'購入金額未記録':l.purchase!.spent.toLocaleString('ja-JP')+'円'}</li>)}</ul>}
   </section>
   <section className="panel">
    <h2>本人の個人履歴</h2>
    <h3>外食・補食</h3>
    {result.personal.externalMeals?.length?<ul className="clean-list">{result.personal.externalMeals.map(row=><li key={row.id}>{row.date} {externalLabels[row.kind]}：{row.title}</li>)}</ul>:<p>記録なし</p>}
    <h3>活動</h3>
    {result.personal.activityDays?.length?<ul className="clean-list">{result.personal.activityDays.map(row=><li key={row.date}>{row.date} {activityLabels[row.kind]} ／ {row.extraKcal} kcal（設定値）</li>)}</ul>:<p>記録なし</p>}
    <h3>体重</h3>
    {result.personal.wellness?.weights.length?<ul className="clean-list">{result.personal.wellness.weights.map(row=><li key={row.date}>{row.date} {row.kg} kg</li>)}</ul>:<p>記録なし</p>}
   </section>
  </>}
 </main>
}
