// Candidate for an authenticated initial cutover. Until release gates are met,
// these paths are allowed only in the isolated emulator and never in production.
import { doc,getDocFromServer,runTransaction,type DocumentReference } from 'firebase/firestore'
import { z } from 'zod'
import { cloudReferences,type CloudSession } from './cloud'
import { parseArchiveManifest,restoreArchiveSnapshots,verifyArchiveManifest,type ArchiveSnapshot } from './archiveSnapshot'
import { decodeShared,decodePersonal,encodeShared,dataJson,personalLimit,sharedDocumentSchema } from './sharedState'
import { stateSchema } from '../domain/state'
import { appendGeneration } from './generationHistory'

const consentSchema=z.strictObject({mode:z.literal('consent'),trial:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),cutoff:z.iso.date()})
function refs(session:CloudSession,id:string){
 if(session.db.app.options.projectId!=='demo-meallife'||!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('移行承認はエミュレーター専用です。')
 const {db,household,uid}=session
 const base=doc(db,'households',household)
 return {lock:doc(base,'migrationControl','lock'),source:cloudReferences(session),
  sharedArchive:doc(base,'archiveTrials',id),personalArchive:doc(base,'private',uid,'archiveTrials',id),
  sharedTarget:doc(base,'dailyTrials',id),personalTarget:doc(base,'private',uid,'dailyTrials',id),
  approval:doc(base,'migrationApprovals',id,'members',uid)}
}
async function readSnapshot(ref:DocumentReference):Promise<ArchiveSnapshot>{
 const json=(await getDocFromServer(ref)).data()?.json
 if(typeof json!=='string')throw Error('移行履歴が準備されていません。')
 const manifest=parseArchiveManifest(json)
 const verified=await verifyArchiveManifest(manifest,manifest.scope)
 const parts:Record<string,string>={}
 let bytes=new TextEncoder().encode(json).length
 for(const {key} of verified.body.parts){
  const part=(await getDocFromServer(doc(ref,'parts',key))).data()?.json
  if(typeof part!=='string')throw Error('分割文書が欠損しています。')
  bytes+=new TextEncoder().encode(part).length
  if(bytes>4_000_000)throw Error('移行候補の容量上限を超えています。')
  parts[key]=part
 }
 return {manifest,parts}
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)

// Each authenticated member restores and verifies only their own archive.
// The owner creates the common seed; each user writes their private seed and
// private approval together. No client reads the other member's private data.
export async function approveInitialMigration(session:CloudSession,id:string){
 const r=refs(session,id)
 const lock=consentSchema.parse((await getDocFromServer(r.lock)).data())
 if(lock.trial!==id)throw Error('移行承認の対象が一致しません。')
 const [shared,personal]=await Promise.all([readSnapshot(r.sharedArchive),readSnapshot(r.personalArchive)])
 if(shared.manifest.cutoff!==lock.cutoff||personal.manifest.cutoff!==lock.cutoff)throw Error('移行基準日が一致しません。')
 const restored=await restoreArchiveSnapshots(shared,personal,session.member)
 const [sharedHeader,personalHeader]=await Promise.all([verifyArchiveManifest(shared.manifest,'shared'),verifyArchiveManifest(personal.manifest,'personal')])
 return runTransaction(session.db,async tx=>{
  const [currentLock,a,b,sharedTarget,personalTarget,approval]=await Promise.all([tx.get(r.lock),tx.get(r.source.shared),tx.get(r.source.personal),tx.get(r.sharedTarget),tx.get(r.personalTarget),tx.get(r.approval)])
  if(!same(consentSchema.parse(currentLock.data()),lock))throw Error('移行承認の状態が変更されました。')
  const original=sharedDocumentSchema.parse(a.data()),own=decodePersonal(b.data()?.json),privateRevision=b.data()?.revision??0
  if(original.revision!==shared.manifest.sourceRevision||privateRevision!==personal.manifest.sourceRevision||!same(decodeShared(original),restored.shared)||!same(own,restored.personal))throw Error('元データが更新されています。新しい移行候補が必要です。')
  const active=stateSchema.parse(sharedHeader.header.active)
  const common={revision:1,...encodeShared(active,session.member,original),m1:original.m1,m2:original.m2}
  decodeShared(common)
  const ownSeed={revision:1,json:dataJson(decodePersonal(JSON.stringify(personalHeader.header.active)),personalLimit)}
  const marker={trial:id,cutoff:lock.cutoff,sharedRevision:original.revision,sourceRevision:privateRevision}
  const sameShared=sharedTarget.exists()&&same(sharedDocumentSchema.parse(sharedTarget.data()),sharedDocumentSchema.parse(common))
  if(approval.exists()){
   const saved=approval.data()!,seed=personalTarget.data()
   if(Object.keys(saved).length!==4||saved.trial!==marker.trial||saved.cutoff!==marker.cutoff||saved.sharedRevision!==marker.sharedRevision||saved.sourceRevision!==marker.sourceRevision||!sameShared||seed?.revision!==ownSeed.revision||seed?.json!==ownSeed.json)throw Error('保存済み承認と移行候補が一致しません。')
   return {approved:true as const,alreadyApproved:true}
  }
  if(personalTarget.exists())throw Error('承認されていない本人文書が存在します。')
  if(session.member==='m1'){
   if(sharedTarget.exists())throw Error('承認されていない共有文書が存在します。')
   tx.set(r.sharedTarget,common)
  }else if(!sameShared)throw Error('先に共有側の移行準備を完了してください。')
  tx.set(r.personalTarget,ownSeed)
  tx.set(r.approval,marker)
  return {approved:true as const,alreadyApproved:false}
 },{maxAttempts:3})
}

// Rules, not a client-side flag, require both current approvals and seeds.
// Keep the old documents immutable once activated; no rollback by unlocking.
export async function activateInitialMigration(session:CloudSession,id:string){
 const r=refs(session,id)
 if(session.member!=='m1')throw Error('世帯管理者が切替を実行してください。')
 await getDocFromServer(r.lock)
 return runTransaction(session.db,async tx=>{
  const snapshot=await tx.get(r.lock)
  const lock=consentSchema.parse(snapshot.data())
  if(lock.trial!==id)throw Error('切替対象が一致しません。')
  const index=appendGeneration(undefined,{id,cutoff:lock.cutoff})
  tx.set(r.lock,{mode:'daily',trial:id,cutoff:lock.cutoff,index})
 },{maxAttempts:3})
}
