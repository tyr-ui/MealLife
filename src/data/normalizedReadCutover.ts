// Emulator-only, non-destructive read cutover. Rules bind approvals to
// live revisions; the authenticated clients attest to file verification.
import {doc,getDocFromServer,runTransaction} from 'firebase/firestore'
import {z} from 'zod'
import type {CloudSession} from './cloud'
import {readActiveCatalog} from './activePagedCatalog'
import {auditArchiveEquivalence} from './archiveEquivalence'
import {openSplitBackup,archiveFileDigest} from './archiveSplitBackup'
import {openNormalizedBackup,normalizedGenerationDigest} from './normalizedSplitBackup'
import {verifiedNormalizedGeneration} from './normalizedArchiveStore'
import {validateArchiveCurrent} from './archiveBackup'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const markerSchema=z.strictObject({trial:z.string(),sharedRevision:z.number().int().positive(),sharedDigest:digest,previous:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).optional()})
const approvalSchema=markerSchema.extend({personalRevision:z.number().int().positive()})
function refs(session:CloudSession){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('履歴切替はエミュレーター専用です。')
 const base=doc(session.db,'households',session.household)
 return {lock:doc(base,'migrationControl','lock'),marker:(id:string)=>doc(base,'normalizedReadModes',id),
  shared:(id:string)=>doc(base,'dailyTrials',id),own:(id:string)=>doc(base,'private',session.uid,'dailyTrials',id),
  approval:(id:string)=>doc(base,'private',session.uid,'normalizedReadApprovals',id)}
}
export async function approveNormalizedReadMode(session:CloudSession,legacyFiles:readonly File[],normalizedFiles:readonly File[],onMonth?:(done:number,total:number)=>void){
 const r=refs(session),before=(await getDocFromServer(r.lock)).data()
 const active=await readActiveCatalog(session,before),trial=active.generations.at(-1)!.id
 const legacy=await openSplitBackup(legacyFiles,session.member),candidate=await openNormalizedBackup(normalizedFiles,session.member)
 const h=candidate.header
 if(!same(active.generations,h.generations))throw Error('現在の履歴世代と一致しません。')
 const audit=await auditArchiveEquivalence(legacy,candidate,onMonth)
 for(const g of h.generations){
  const stored=await verifiedNormalizedGeneration(session,g.id),file=await candidate.loadGeneration(g.id)
  if(!same(stored,file))throw Error('バックアップと保存済み正規化履歴が一致しません。')
 }
 const sharedDigest=await archiveFileDigest(JSON.stringify({generations:h.generations,shared:h.current.shared,digests:h.digests.map(d=>({id:d.id,shared:d.shared}))}))
 const approval=approvalSchema.parse({trial,sharedRevision:h.current.shared.revision,personalRevision:h.current.personal.revision,sharedDigest})
 await runTransaction(session.db,async tx=>{
  const [lock,a,b,old,marker]=await Promise.all([tx.get(r.lock),tx.get(r.shared(trial)),tx.get(r.own(trial)),tx.get(r.approval(trial)),tx.get(r.marker(trial))])
  if(!same(lock.data(),before)||!same(validateArchiveCurrent({shared:a.data(),personal:b.data()},session.member),h.current))throw Error('最新文書が変更されました。バックアップからやり直してください。')
  if(marker.exists())throw Error('この世代は切替済みです。')
  if(!same(old.data(),approval))tx.set(r.approval(trial),approval)
 },{maxAttempts:3})
 return {approval,recordMonths:audit.recordMonths}
}
export async function activateNormalizedReadMode(session:CloudSession){
 const r=refs(session)
 if(session.member!=='m1')throw Error('世帯管理者が切替を実行してください。')
 const before=(await getDocFromServer(r.lock)).data(),active=await readActiveCatalog(session,before),trial=active.generations.at(-1)!.id
 return runTransaction(session.db,async tx=>{
  const [lock,a,b,own,old]=await Promise.all([tx.get(r.lock),tx.get(r.shared(trial)),tx.get(r.own(trial)),tx.get(r.approval(trial)),tx.get(r.marker(trial))])
  if(!same(lock.data(),before))throw Error('履歴世代が変更されました。')
  if(old.exists())return markerSchema.parse(old.data())
  const approval=approvalSchema.parse(own.data())
  if(approval.trial!==trial||a.data()?.revision!==approval.sharedRevision||b.data()?.revision!==approval.personalRevision)throw Error('最新文書が変更されました。再承認してください。')
  const marker=markerSchema.parse({trial,sharedRevision:approval.sharedRevision,sharedDigest:approval.sharedDigest,...(approval.previous?{previous:approval.previous}:{})})
  tx.set(r.marker(trial),marker)
  return marker
 },{maxAttempts:3})
}
export async function getNormalizedReadMode(session:CloudSession,trial:string){
 const r=refs(session),value=await getDocFromServer(r.marker(trial))
 if(!value.exists())return undefined
 const marker=markerSchema.parse(value.data())
 if(marker.trial!==trial)throw Error('履歴切替記録が一致しません。')
 return marker
}
export async function normalizedReadMode(session:CloudSession,trial:string){return !!await getNormalizedReadMode(session,trial)}

// A new approval attests only to the just-archived generation, linked to
// the immutable previous approval. The old history stays available;
// inherited reads without a certified route still compare to the legacy
// reader. This is not a new full-chain equivalence or deletion approval.
export async function approveInheritedNormalizedReadMode(session:CloudSession){
 const r=refs(session),before=(await getDocFromServer(r.lock)).data()
 const active=await readActiveCatalog(session,before),trial=active.generations.at(-1)!.id
 const previous=active.generations.at(-2)?.id
 if(!previous)throw Error('前世代の閲覧切替が必要です。')
 const prior=await getNormalizedReadMode(session,previous)
 if(!prior)throw Error('前世代の閲覧切替が必要です。')
 const pair=await verifiedNormalizedGeneration(session,trial),digests=await normalizedGenerationDigest(pair)
 const current=await runTransaction(session.db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(r.lock),tx.get(r.shared(trial)),tx.get(r.own(trial))])
  if(!same(lock.data(),before))throw Error('履歴世代が変更されました。')
  return validateArchiveCurrent({shared:a.data(),personal:b.data()},session.member)
 },{maxAttempts:3})
 const sharedDigest=await archiveFileDigest(JSON.stringify({previous:prior,trial,shared:current.shared,manifest:digests.shared}))
 const approval=approvalSchema.parse({trial,previous,sharedDigest,sharedRevision:current.shared.revision,personalRevision:current.personal.revision})
 await runTransaction(session.db,async tx=>{
  const [lock,a,b,old,marker,priorMarker]=await Promise.all([tx.get(r.lock),tx.get(r.shared(trial)),tx.get(r.own(trial)),tx.get(r.approval(trial)),tx.get(r.marker(trial)),tx.get(r.marker(previous))])
  if(!same(lock.data(),before)||!same(priorMarker.data(),prior)||!same(validateArchiveCurrent({shared:a.data(),personal:b.data()},session.member),current))throw Error('最新文書が変更されました。再承認してください。')
  if(marker.exists())throw Error('この世代は切替済みです。')
  if(!same(old.data(),approval))tx.set(r.approval(trial),approval)
 },{maxAttempts:3})
 return approval
}
