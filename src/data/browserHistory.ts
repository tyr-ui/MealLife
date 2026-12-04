// Read-only browser integration for the isolated emulator. Production mode
// never accesses these experimental collections.
import { doc,getDocFromServer,runTransaction,type DocumentReference } from 'firebase/firestore'
import type { CloudSession } from './cloud'
import { parseArchiveManifest,verifyArchiveManifest } from './archiveSnapshot'
import { validateSplitHeader,encodeSplitHeader,encodeSplitGeneration,splitIndexName,splitGenerationName,type SplitArchiveHeader } from './archiveSplitBackup'
import { readArchivePeriod } from './archivePeriod'
import { activeGenerationIndex,mergeGenerationMonth } from './generationHistory'
import { readActiveCatalog } from './activePagedCatalog'
import {getNormalizedReadMode} from './normalizedReadCutover'
import {readCertifiedNormalizedMonth} from './normalizedMonthStore'
import {compareNormalizedMonth} from './normalizedHistory'
import {readStandaloneStoredMonth} from './standaloneNormalizedStore'
import { encodeArchiveBackup,archiveBackupLimit } from './archiveBackup'
import { decodeShared,decodePersonal,sharedDocumentSchema } from './sharedState'
import { createArchiveReadCache,readArchiveBatches,type ArchiveReadCache } from './archiveReadCache'
import {prepareNormalizedBackupHeader,verifiedNormalizedGeneration} from './normalizedArchiveStore'
import {validateNormalizedHeader,encodeNormalizedHeader,encodeNormalizedGeneration,normalizedIndexName,normalizedGenerationName,type NormalizedHeader} from './normalizedSplitBackup'

export function archiveBrowserEnabled(){
 return import.meta.env.VITE_MEALLIFE_EMULATORS==='1'&&import.meta.env.VITE_FIREBASE_PROJECT_ID==='demo-meallife'&&['127.0.0.1','localhost'].includes(location.hostname)
}
export type ArchiveReadPhase='lock'|'catalog'|'read-mode'|'normalized-index'|'normalized-source'|'normalized-recheck'|'archive-periods'|'current-transaction'|'current-transaction-documents'|'current-transaction-finish'|'lock-recheck'|'merge'
export async function readBrowserHistory(session:CloudSession,month:string,cache:ArchiveReadCache=createArchiveReadCache(),onPhase:(phase:ArchiveReadPhase)=>void=()=>{}){
 try{return await readBrowserHistoryInternal(session,month,cache,onPhase)}catch(error){cache.clear();throw error}
}
async function readBrowserHistoryInternal(session:CloudSession,month:string,cache:ArchiveReadCache,onPhase:(phase:ArchiveReadPhase)=>void){
 if(!archiveBrowserEnabled()||session.db.app.options.projectId!=='demo-meallife')throw Error('履歴閲覧は試験環境専用です。')
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('年月を指定してください。')
 const {db,household,uid,member}=session
 const lockRef=doc(db,'households',household,'migrationControl','lock')
 onPhase('lock')
 const before=(await getDocFromServer(lockRef)).data()
 if(!before)throw Error('試験用の分割履歴が準備されていません。')
 onPhase('catalog')
 const chain=(await readActiveCatalog(session,before)).generations
 const latest=chain.at(-1)!
 onPhase('read-mode')
 const mode=await getNormalizedReadMode(session,latest.id)
 if(mode){
  cache.clear()
  onPhase('normalized-index')
  const direct=await readCertifiedNormalizedMonth(session,latest.id,month)
  // Inherited approvals are not a full-chain audit. Compare an uncertified
  // month against its legacy source rather than trusting it blindly.
  onPhase('normalized-source')
  const normalized=direct?undefined:mode.previous?await compareNormalizedMonth(session,month):await readStandaloneStoredMonth(session,month)
  onPhase('normalized-recheck')
  if(JSON.stringify((await getDocFromServer(lockRef)).data())!==JSON.stringify(before))throw Error('履歴世代が変更されました。')
  if(direct)return {...direct.history,archiveReads:{serverReads:direct.partReads+direct.indexReads,hits:0}}
  if(!normalized)throw Error('履歴の取得に失敗しました。')
  return {...normalized.history,archiveReads:{serverReads:normalized.normalizedReads+normalized.sourceReads,hits:0}}
 }
 // Every read still checks the current lock and member's own document on the server.
 const reader=cache.open(JSON.stringify([db.app.options.projectId,household,uid,member,chain]))
 async function json(ref:DocumentReference){
  return reader.read(ref.path,async()=>{
   const data=(await getDocFromServer(ref)).data()
   if(typeof data?.json!=='string')throw Error('履歴文書が見つかりません。')
   return data.json
  })
 }
 onPhase('archive-periods')
 const periods=await readArchiveBatches(chain,async generation=>{
  const sharedRef=doc(db,'households',household,'archiveTrials',generation.id)
  const personalRef=doc(db,'households',household,'private',uid,'archiveTrials',generation.id)
  const [shared,personal]=await Promise.all([json(sharedRef).then(parseArchiveManifest),json(personalRef).then(parseArchiveManifest)])
  if(shared.cutoff!==generation.cutoff)throw Error('履歴世代の基準日が一致しません。')
  return readArchivePeriod(shared,personal,member,month,key=>json(doc(sharedRef,'parts',key)),key=>json(doc(personalRef,'parts',key)))
 })
 onPhase('current-transaction')
 const current=await runTransaction(db,async tx=>{
  onPhase('current-transaction-documents')
  const [lock,a,b]=await Promise.all([tx.get(lockRef),tx.get(doc(db,'households',household,'dailyTrials',latest.id)),tx.get(doc(db,'households',household,'private',uid,'dailyTrials',latest.id))])
  if(JSON.stringify(lock.data())!==JSON.stringify(before))throw Error('履歴世代が変更されました。')
  if(!a.exists()||!b.exists())throw Error('本人の試験保存が準備されていません。')
  const decoded={shared:decodeShared(a.data()),personal:decodePersonal(b.data().json)}
  onPhase('current-transaction-finish')
  return decoded
 },{maxAttempts:3})
 onPhase('lock-recheck')
 const after=(await getDocFromServer(lockRef)).data()
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error('履歴世代が変更されました。')
 onPhase('merge')
 return {...mergeGenerationMonth(chain,periods,current,member,month),archiveReads:reader.stats()}
}

export async function downloadBrowserArchive(session:CloudSession){
 if(!archiveBrowserEnabled()||session.db.app.options.projectId!=='demo-meallife')throw Error('バックアップは試験環境専用です。')
 const {db,household,uid,member}=session
 const lockRef=doc(db,'households',household,'migrationControl','lock')
 const before=(await getDocFromServer(lockRef)).data()
 if(before?.index?.version===2)throw Error('ページ型索引のバックアップは世代別保存を使用してください。')
 const index=activeGenerationIndex(before)
 const latest=index.generations.at(-1)!
 let total=0
 async function json(ref:DocumentReference){
  const value=(await getDocFromServer(ref)).data()?.json
  if(typeof value!=='string')throw Error('履歴文書が見つかりません。')
  total+=new TextEncoder().encode(value).length
  if(total>archiveBackupLimit)throw Error('試験バックアップの容量上限に達しました。')
  return value
 }
 async function snapshot(ref:DocumentReference){
  const manifest=parseArchiveManifest(await json(ref))
  const parts:Record<string,string>={}
  for(const {key} of manifest.parts){
   if(key in parts)throw Error('分割索引が重複しています。')
   parts[key]=await json(doc(ref,'parts',key))
  }
  return {manifest,parts}
 }
 const generations=[]
 for(const generation of index.generations){
  generations.push({id:generation.id,
   shared:await snapshot(doc(db,'households',household,'archiveTrials',generation.id)),
   personal:await snapshot(doc(db,'households',household,'private',uid,'archiveTrials',generation.id))})
 }
 const current=await runTransaction(db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(lockRef),tx.get(doc(db,'households',household,'dailyTrials',latest.id)),tx.get(doc(db,'households',household,'private',uid,'dailyTrials',latest.id))])
  if(JSON.stringify(lock.data())!==JSON.stringify(before)||!a.exists()||!b.exists())throw Error('保存世代が変更されたか、現行文書がありません。')
  const own=b.data()
  return {shared:sharedDocumentSchema.parse(a.data()),personal:{revision:own.revision as number,json:own.json as string}}
 },{maxAttempts:3})
 const exportedAt=new Date().toISOString()
 const data=await encodeArchiveBackup({format:'meallife-archive-backup',version:1,member,exportedAt,index,generations,current})
 if(JSON.stringify((await getDocFromServer(lockRef)).data())!==JSON.stringify(before))throw Error('保存世代が変更されました。')
 const url=URL.createObjectURL(new Blob([data],{type:'application/json'}))
 const link=document.createElement('a')
 link.href=url;link.download='MealLife-archive-'+exportedAt.slice(0,10)+'.json'
 link.click()
 window.setTimeout(()=>URL.revokeObjectURL(url),1000)
 return generations.length
}

function saveSplitFile(name:string,data:string){
 const url=URL.createObjectURL(new Blob([data],{type:'application/json'}))
 const link=document.createElement('a')
 link.href=url;link.download=name;link.click()
 window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function splitRefs(session:CloudSession){
 if(!archiveBrowserEnabled()||session.db.app.options.projectId!=='demo-meallife')throw Error('バックアップは試験環境専用です。')
 const {db,household,uid}=session
 const base=doc(db,'households',household)
 return {lock:doc(base,'migrationControl','lock'),shared:(id:string)=>doc(base,'archiveTrials',id),personal:(id:string)=>doc(base,'private',uid,'archiveTrials',id),
 currentShared:(id:string)=>doc(base,'dailyTrials',id),currentPersonal:(id:string)=>doc(base,'private',uid,'dailyTrials',id)}
}
async function splitJson(ref:DocumentReference){
 const json=(await getDocFromServer(ref)).data()?.json
 if(typeof json!=='string')throw Error('履歴文書が見つかりません。')
 return json
}
export async function downloadSplitIndex(session:CloudSession){
 const refs=splitRefs(session),before=(await getDocFromServer(refs.lock)).data()
 const active=await readActiveCatalog(session,before),latest=active.generations.at(-1)!
 const index=active.index.version===1?active.index:{version:3 as const,revision:active.generations.length,generations:active.generations}
 const digests=[]
 for(const generation of index.generations){
  const [shared,personal]=await Promise.all([splitJson(refs.shared(generation.id)).then(parseArchiveManifest),splitJson(refs.personal(generation.id)).then(parseArchiveManifest)])
  await Promise.all([verifyArchiveManifest(shared,'shared'),verifyArchiveManifest(personal,'personal')])
  if(shared.cutoff!==generation.cutoff||personal.cutoff!==generation.cutoff||shared.sharedRevision!==personal.sharedRevision)throw Error('履歴の索引が一致しません。')
  digests.push({id:generation.id,shared:shared.digest,personal:personal.digest})
 }
 const current=await runTransaction(session.db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(refs.lock),tx.get(refs.currentShared(latest.id)),tx.get(refs.currentPersonal(latest.id))])
  if(JSON.stringify(lock.data())!==JSON.stringify(before)||!a.exists()||!b.exists())throw Error('保存世代が変更されたか、現行文書がありません。')
  return {shared:sharedDocumentSchema.parse(a.data()),personal:b.data()}
 },{maxAttempts:3})
 const header=validateSplitHeader({format:'meallife-archive-index',version:index.version===1?2:3,member:session.member,exportedAt:new Date().toISOString(),index,current,digests},session.member)
 const data=await encodeSplitHeader(header)
 if(JSON.stringify((await getDocFromServer(refs.lock)).data())!==JSON.stringify(before))throw Error('保存世代が変更されました。')
 saveSplitFile(splitIndexName,data)
 return header
}
export async function downloadSplitGeneration(session:CloudSession,header:SplitArchiveHeader,id:string){
 const refs=splitRefs(session)
 const checked=validateSplitHeader(header,session.member)
 const before=(await getDocFromServer(refs.lock)).data()
 // Immutable older files remain exportable after normal updates, not after a
 // generation change. A new index is required if the index has changed.
 const active=await readActiveCatalog(session,before)
 if((checked.version===3)!==(active.index.version===2)||JSON.stringify(active.generations)!==JSON.stringify(checked.index.generations))throw Error('保存世代が変更されました。索引を作り直してください。')
 if(!checked.index.generations.some(g=>g.id===id))throw Error('世代索引にないファイルです。')
 let total=0
 async function json(ref:DocumentReference){
  const value=await splitJson(ref)
  total+=new TextEncoder().encode(value).length
  if(total>archiveBackupLimit)throw Error('世代ファイルの容量上限に達しました。')
  return value
 }
 async function snapshot(ref:DocumentReference){
  const manifest=parseArchiveManifest(await json(ref)),parts:Record<string,string>={}
  for(const {key} of manifest.parts){
   if(Object.hasOwn(parts,key))throw Error('分割索引が重複しています。')
   parts[key]=await json(doc(ref,'parts',key))
  }
  return {manifest,parts}
 }
 const generation={id,shared:await snapshot(refs.shared(id)),personal:await snapshot(refs.personal(id))}
 const data=await encodeSplitGeneration(checked,generation)
 if(JSON.stringify((await getDocFromServer(refs.lock)).data())!==JSON.stringify(before))throw Error('保存世代が変更されました。')
 saveSplitFile(splitGenerationName(id),data)
}

export async function downloadNormalizedIndex(session:CloudSession){
 if(!archiveBrowserEnabled()||session.db.app.options.projectId!=='demo-meallife')throw Error('バックアップは試験環境専用です。')
 const header=await prepareNormalizedBackupHeader(session)
 saveSplitFile(normalizedIndexName,await encodeNormalizedHeader(header))
 return header
}
export async function downloadNormalizedGeneration(session:CloudSession,header:NormalizedHeader,id:string){
 const refs=splitRefs(session),checked=validateNormalizedHeader(header,session.member)
 const before=(await getDocFromServer(refs.lock)).data()
 const active=await readActiveCatalog(session,before)
 if(JSON.stringify(active.generations)!==JSON.stringify(checked.generations))throw Error('保存世代が変更されました。索引を作り直してください。')
 if(!checked.generations.some(g=>g.id===id))throw Error('世代索引にないファイルです。')
 const generation=await verifiedNormalizedGeneration(session,id)
 const data=await encodeNormalizedGeneration(checked,generation)
 if(JSON.stringify((await getDocFromServer(refs.lock)).data())!==JSON.stringify(before))throw Error('保存世代が変更されました。')
 saveSplitFile(normalizedGenerationName(id),data)
}
