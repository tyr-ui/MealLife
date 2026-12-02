import {useEffect,useState} from 'react'
import type {CloudSession} from '../data/cloud'
import {previewBrowserRollover,startBrowserRollover,prepareBrowserRollover,browserRolloverPlan} from '../data/browserRollover'
import {activateRolloverMigration,cancelRolloverMigration} from '../data/archiveMigration'
import {activatePagedIndex} from '../data/activePagedCatalog'
import {cloudError} from '../data/useCloudHousehold'
type Preview=Awaited<ReturnType<typeof previewBrowserRollover>>
export function RolloverProposal({session,disabled=false}:{session:CloudSession;disabled?:boolean}){
 const [preview,setPreview]=useState<Preview>()
 const [issue,setIssue]=useState('')
 const [busy,setBusy]=useState(false)
 useEffect(()=>{
  let active=true
  void previewBrowserRollover(session).then(value=>{if(active)setPreview(value)}).catch(error=>{if(active)setIssue(cloudError(error))})
  return ()=>{active=false}
 },[session])
 async function run(action:'refresh'|'start'|'upgrade'){
  if(busy||disabled)return
  setBusy(true);setIssue('')
  try{
   if(action==='refresh')setPreview(await previewBrowserRollover(session))
   if(action==='upgrade'){await activatePagedIndex(session);setPreview(await previewBrowserRollover(session))}
   if(action==='start')await startBrowserRollover(session)
  }catch(error){setIssue(cloudError(error))}
  finally{setBusy(false)}
 }
 return <details className="panel">
  <summary>長期保存の繰越（試験版）{preview?.due?'：確認が必要':''}</summary>
  <p>通常の保持期間は90日。30日以上基準日が進むか、履歴容量が80%に達した場合に提案します。開始時だけ保守停止し、2人が承認するまで元の記録を保持します。</p>
  {preview&&<>
   <p>現在の基準日：{preview.currentCutoff}</p>
   {preview.due?<p>{preview.choice.cutoff?'提案：'+preview.choice.days+'日保持・基準日 '+preview.choice.cutoff:'安全な保持期間がありません。既存データを確認してください。'}</p>:<p>現時点では繰越不要です。</p>}
   {preview.alerts.length>0&&<p>履歴の容量警告：{preview.alerts.join('、')}</p>}
   {preview.otherAlerts.length>0&&<p>繰越だけでは解消できない容量警告：{preview.otherAlerts.join('、')}</p>}
  </>}
  <button type="button" disabled={busy||disabled} onClick={()=>void run('refresh')}>繰越提案を再確認</button>
  {session.member==='m1'&&<>
   {preview?.indexVersion===1&&<button type="button" disabled={busy||disabled} onClick={()=>void run('upgrade')}>ページ型索引へ切替（初回のみ）</button>}
   <button type="button" disabled={busy||disabled||!preview?.due||!preview.choice.cutoff} onClick={()=>{if(window.confirm('2人の編集を一時停止して繰越を開始します。元履歴は削除しません。続けますか？'))void run('start')}}>提案された繰越を開始</button>
  </>}
  {issue&&<p role="alert">{issue}</p>}
 </details>
}
export function RolloverMaintenance({session,lock,logout}:{session:CloudSession;lock:ReturnType<typeof browserRolloverPlan>;logout:()=>void}){
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[message,setMessage]=useState('')
 async function run(action:'prepare'|'activate'|'cancel'){
  if(busy)return
  setBusy(true);setIssue('');setMessage('')
  try{
   if(action==='prepare'){await prepareBrowserRollover(session,lock.next);setMessage('本人の準備と承認が完了しました。')}
   if(action==='activate')await activateRolloverMigration(session,lock.next)
   if(action==='cancel')await cancelRolloverMigration(session,lock.next)
  }catch(error){setIssue(cloudError(error))}
  finally{setBusy(false)}
 }
 return <main id="main"><h1>履歴繰越（試験版）</h1><p role="status">編集を停止しています。{lock.days}日保持・基準日 {lock.nextCutoff}</p>
  <p>管理者が先に準備し、各自が自分の記録を承認します。失敗しても再試行できます。元履歴は削除しません。</p>
  <button type="button" disabled={busy} onClick={()=>void run('prepare')}>本人の繰越を準備して承認</button>
  {session.member==='m1'&&<div className="button-row">
   <button type="button" disabled={busy} onClick={()=>void run('activate')}>双方承認で繰越を完了</button>
   <button type="button" disabled={busy} onClick={()=>{if(window.confirm('繰越を取り消し元の保存先に戻りますか？'))void run('cancel')}}>繰越を取り消す</button>
  </div>}
  {message&&<p role="status">{message}</p>}{issue&&<p role="alert">{issue}</p>}
  <button type="button" disabled={busy} onClick={logout}>ログアウト</button>
 </main>
}
