// Emulator-only prototype. Not imported by the application or production build.
import { doc,getDocFromServer,runTransaction,type DocumentReference,type Firestore } from 'firebase/firestore'
import { buildArchiveSnapshots,parseArchiveManifest,restoreArchiveSnapshots,type ArchiveSnapshot } from '../../src/data/archiveSnapshot'
import { cloudReferences,type CloudSession } from '../../src/data/cloud'
import { decodePersonal,decodeShared,joinShared,sharedDocumentSchema,splitSharedState } from '../../src/data/sharedState'
import { readArchivePeriod } from '../../src/data/archivePeriod'
import { dataJson } from '../../src/data/sharedState'
import type { ArchiveRetentionDays } from '../../src/data/historyPartition'

function ensureEmulator(db:Firestore){
 if(!process.env.FIRESTORE_EMULATOR_HOST||db.app.options.projectId!=='demo-meallife')throw Error('エミュレーター専用です。')
}
function references(session:CloudSession,id:string){
 ensureEmulator(session.db)
 if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('試験IDが無効です。')
 return {shared:doc(session.db,'households',session.household,'archiveTrials',id),
  personal:doc(session.db,'households',session.household,'private',session.uid,'archiveTrials',id)}
}
export async function saveArchiveTrial(session:CloudSession,id:string,today:string,source=cloudReferences(session),days:ArchiveRetentionDays=90){
 const refs=references(session,id)
 return runTransaction(session.db,async tx=>{
  const [shared,personal,existingShared,existingPersonal]=await Promise.all([tx.get(source.shared),tx.get(source.personal),tx.get(refs.shared),tx.get(refs.personal)])
  if(existingShared.exists()||existingPersonal.exists())throw Error('試験保存は既に存在します。')
  const data=sharedDocumentSchema.parse(shared.data())
  const own=decodePersonal(personal.data()?.json)
  const joined=joinShared(decodeShared(data),own,session.member)
  const split=splitSharedState(joined,session.member)
  if(new Set(own.eaten).size!==own.eaten.length||own.eaten.length!==split.personal.eaten.length||own.eaten.some(value=>!split.personal.eaten.includes(value)))throw Error('孤立した食事確認があります。')
  const result=await buildArchiveSnapshots(joined,today,session.member,{shared:data.revision,personal:personal.data()?.revision??0},days)
  for(const scope of ['shared','personal'] as const){
   const snapshot=result[scope],ref=refs[scope]
   tx.set(ref,{json:dataJson(snapshot.manifest,750000)})
   for(const [key,json] of Object.entries(snapshot.parts))tx.set(doc(ref,'parts',key),{json})
  }
  return {shared:result.shared.manifest,personal:result.personal.manifest}
 },{maxAttempts:3})
}
export async function readSnapshot(ref:DocumentReference):Promise<ArchiveSnapshot>{
 const data=(await getDocFromServer(ref)).data()
 if(typeof data?.json!=='string')throw Error('試験索引がありません。')
 const manifest=parseArchiveManifest(data.json)
 if(new Set(manifest.parts.map(p=>p.key)).size!==manifest.parts.length)throw Error('履歴索引が重複しています。')
 const entries=await Promise.all(manifest.parts.map(async({key})=>{
  const item=(await getDocFromServer(doc(ref,'parts',key))).data()
  if(typeof item?.json!=='string')throw Error('分割文書がありません。')
  return [key,item.json] as const
 }))
 return {manifest,parts:Object.fromEntries(entries)}
}
export async function readArchiveTrial(session:CloudSession,id:string){
 const refs=references(session,id)
 const [shared,personal]=await Promise.all([readSnapshot(refs.shared),readSnapshot(refs.personal)])
 return restoreArchiveSnapshots(shared,personal,session.member)
}

export async function readArchiveTrialMonth(session:CloudSession,id:string,month:string,expectedCutoff?:string){
 const refs=references(session,id)
 async function manifest(ref:DocumentReference){
  const data=(await getDocFromServer(ref)).data()
  if(typeof data?.json!=='string')throw Error('試験索引がありません。')
  return parseArchiveManifest(data.json)
 }
 async function part(ref:DocumentReference,key:string){
  const data=(await getDocFromServer(doc(ref,'parts',key))).data()
  if(typeof data?.json!=='string')throw Error('分割文書がありません。')
  return data.json
 }
 const [shared,personal]=await Promise.all([manifest(refs.shared),manifest(refs.personal)])
 if(expectedCutoff!==undefined&&shared.cutoff!==expectedCutoff)throw Error('履歴世代の基準日が一致しません。')
 return readArchivePeriod(shared,personal,session.member,month,key=>part(refs.shared,key),key=>part(refs.personal,key))
}

// The second member prepares only their own immutable archive against the owner's
// existing shared snapshot. No cross-user private reads, and no cutover.
export async function saveOwnArchiveTrial(session:CloudSession,id:string,today:string,source=cloudReferences(session),days:ArchiveRetentionDays=90){
 const refs=references(session,id)
 await getDocFromServer(source.shared)
 return runTransaction(session.db,async tx=>{
  const [shared,personal,trial,existing]=await Promise.all([tx.get(source.shared),tx.get(source.personal),tx.get(refs.shared),tx.get(refs.personal)])
  if(existing.exists())throw Error('本人の試験保存は既に存在します。')
  if(typeof trial.data()?.json!=='string')throw Error('先に共有の試験保存が必要です。')
  const manifest=parseArchiveManifest(trial.data()!.json)
  const current=sharedDocumentSchema.parse(shared.data())
  if(manifest.sourceRevision!==current.revision)throw Error('共有データが更新されました。新しい試験IDでやり直してください。')
  const own=decodePersonal(personal.data()?.json)
  const joined=joinShared(decodeShared(current),own,session.member)
  const split=splitSharedState(joined,session.member)
  if(new Set(own.eaten).size!==own.eaten.length||own.eaten.length!==split.personal.eaten.length||own.eaten.some(value=>!split.personal.eaten.includes(value)))throw Error('孤立した食事確認があります。')
  const result=await buildArchiveSnapshots(joined,today,session.member,{shared:current.revision,personal:personal.data()?.revision??0},days)
  if(JSON.stringify(result.shared.manifest)!==JSON.stringify(manifest))throw Error('共有の試験索引が現在の記録と一致しません。')
  tx.set(refs.personal,{json:dataJson(result.personal.manifest,750000)})
  for(const [key,json] of Object.entries(result.personal.parts))tx.set(doc(refs.personal,'parts',key),{json})
  return result.personal.manifest
 },{maxAttempts:3})
}

// Verify a complete immutable snapshot against the current source documents.
// The result is an observation, not a durable migration authorization.
export async function verifyOwnArchiveTrial(session:CloudSession,id:string,source=cloudReferences(session)){
 const refs=references(session,id)
 const [shared,personal]=await Promise.all([readSnapshot(refs.shared),readSnapshot(refs.personal)])
 const restored=await restoreArchiveSnapshots(shared,personal,session.member)
 return runTransaction(session.db,async tx=>{
  const [liveShared,livePersonal]=await Promise.all([tx.get(source.shared),tx.get(source.personal)])
  const current=sharedDocumentSchema.parse(liveShared.data())
  const own=decodePersonal(livePersonal.data()?.json)
  if(current.revision!==shared.manifest.sourceRevision||(livePersonal.data()?.revision??0)!==personal.manifest.sourceRevision)throw Error('元データが更新されました。新しい試験IDでやり直してください。')
  if(JSON.stringify(decodeShared(current))!==JSON.stringify(restored.shared)||
     JSON.stringify(own)!==JSON.stringify(restored.personal))throw Error('全件復元と元データが一致しません。')
  return {verified:true as const,sharedRevision:current.revision}
 },{maxAttempts:3})
}
