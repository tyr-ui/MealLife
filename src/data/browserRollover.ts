// The browser must never freeze a household in the background. Compute a
// proposal from the authenticated member's current data, then use the
// existing explicit two-person approval and cancellation protocol.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import {z} from 'zod'
import type {CloudSession} from './cloud'
import {readActiveCatalog} from './activePagedCatalog'
import {chooseArchiveRetention,assertArchiveHeadroom} from './archiveCapacity'
import {storageCapacity} from './storageCapacity'
import {buildArchiveSnapshots,restoreArchiveSnapshots,type ArchiveSnapshot} from './archiveSnapshot'
import {decodeShared,decodePersonal,joinShared,sharedDocumentSchema,dataJson,encodeShared,personalLimit} from './sharedState'
import {retentionForCutoff,archiveCutoff,partitionSharedHistory} from './historyPartition'
import {partitionPersonalHistory} from './personalHistoryPartition'
import {addDays,todayJst} from '../domain/dates'
import {beginRolloverMigration,approveRolloverMigration} from './archiveMigration'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const plannedId=/^roll-(\d{4}-\d{2}-\d{2})-([a-f0-9-]{36})$/
const frozenSchema=z.strictObject({mode:z.literal('rolloverConsent'),trial:z.string(),cutoff:z.iso.date(),next:z.string(),nextCutoff:z.iso.date(),index:z.unknown()})
function refs(session:CloudSession){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('繰越はエミュレーター専用です。')
 const base=doc(session.db,'households',session.household)
 return {lock:doc(base,'migrationControl','lock'),shared:(id:string)=>doc(base,'dailyTrials',id),personal:(id:string)=>doc(base,'private',session.uid,'dailyTrials',id),
  archive:(id:string)=>doc(base,'archiveTrials',id),ownArchive:(id:string)=>doc(base,'private',session.uid,'archiveTrials',id)}
}
export async function previewBrowserRollover(session:CloudSession,today=todayJst()){
 const r=refs(session),before=(await getDocFromServer(r.lock)).data()
 const {generations,index}=await readActiveCatalog(session,before),latest=generations.at(-1)!
 const state=await runTransaction(session.db,async tx=>{
  const [l,a,b]=await Promise.all([tx.get(r.lock),tx.get(r.shared(latest.id)),tx.get(r.personal(latest.id))])
  if(!same(l.data(),before)||!a.exists()||!b.exists())throw Error('現行の保存世代が変更されました。')
  return joinShared(decodeShared(a.data()),decodePersonal(b.data().json),session.member)
 },{maxAttempts:3})
 const capacity=storageCapacity(state,session.member)
 const historyKeys=new Set(['shared','personal','slots','lots','eaten',session.member+'/external',session.member+'/activity',session.member+'/weight'])
 const alerts=capacity.alerts.filter(row=>historyKeys.has(row.key))
 const choice=chooseArchiveRetention(state,today,session.member,latest.cutoff)
 const due=archiveCutoff(today,90)>=addDays(latest.cutoff,30)||alerts.length>0
 return {trial:latest.id,indexVersion:index.version,currentCutoff:latest.cutoff,today,choice,due,alerts:alerts.map(r=>r.label),otherAlerts:capacity.alerts.filter(r=>!historyKeys.has(r.key)).map(r=>r.label)}
}
export async function startBrowserRollover(session:CloudSession,today=todayJst()){
 if(session.member!=='m1')throw Error('世帯管理者が繰越を開始してください。')
 const p=await previewBrowserRollover(session,today)
 if(!p.due||!p.choice.cutoff||!p.choice.days)throw Error('現在は繰越不要、または安全な保持期間がありません。')
 const next='roll-'+p.today+'-'+crypto.randomUUID()
 await beginRolloverMigration(session,next,p.choice.cutoff)
 return next
}
// The ID pins the planning date, so a retry after midnight never changes
// price/weight retention or the cutoff. Non-browser trials are untouched.
export function browserRolloverPlan(value:unknown){
 const lock=frozenSchema.parse(value),match=plannedId.exec(lock.next)
 if(!match)throw Error('この保守停止は試験画面から開始されたものではありません。')
 const today=z.iso.date().parse(match[1]),days=retentionForCutoff(today,lock.nextCutoff)
 if(lock.nextCutoff<=lock.cutoff)throw Error('繰越の基準日が一致しません。')
 return {...lock,today,days}
}
async function checkStored(ref:DocumentReference,snapshot:ArchiveSnapshot){
 const current=(await getDocFromServer(ref)).data()
 if(current?.json!==dataJson(snapshot.manifest,750000))throw Error('保存済み履歴索引が一致しません。')
 for(const [key,json] of Object.entries(snapshot.parts))if((await getDocFromServer(doc(ref,'parts',key))).data()?.json!==json)throw Error('保存済み履歴本文が一致しません。')
}
export async function prepareBrowserRollover(session:CloudSession,id:string){
 const r=refs(session),before=(await getDocFromServer(r.lock)).data(),plan=browserRolloverPlan(before)
 if(plan.next!==id)throw Error('繰越対象が変更されました。')
 await readActiveCatalog(session,{mode:'daily',trial:plan.trial,cutoff:plan.cutoff,index:plan.index})
 const sharedRef=r.archive(id),ownRef=r.ownArchive(id)
 const snapshots=await runTransaction(session.db,async tx=>{
  const [l,a,b,s,p]=await Promise.all([tx.get(r.lock),tx.get(r.shared(plan.trial)),tx.get(r.personal(plan.trial)),tx.get(sharedRef),tx.get(ownRef)])
  if(!same(l.data(),before)||!a.exists()||!b.exists())throw Error('繰越対象が変更されました。')
  const shared=sharedDocumentSchema.parse(a.data()),personal=decodePersonal(b.data().json)
  const state=joinShared(decodeShared(shared),personal,session.member)
  const value=await buildArchiveSnapshots(state,plan.today,session.member,{shared:shared.revision,personal:b.data().revision as number},plan.days)
  const restored=await restoreArchiveSnapshots(value.shared,value.personal,session.member)
  if(!same(restored.shared,decodeShared(shared))||!same(restored.personal,personal))throw Error('元の記録と繰越候補が一致しません。')
  // Validate this exact window before persisting candidates.
  const active=partitionSharedHistory(state,plan.today,session.member,plan.days).partitioned.active
  const ownActive=partitionPersonalHistory(state,plan.today,session.member,plan.days).partitioned.active
  assertArchiveHeadroom({revision:1,...encodeShared(active,session.member,shared),m1:shared.m1,m2:shared.m2},dataJson(ownActive,personalLimit))
  const common=dataJson(value.shared.manifest,750000),own=dataJson(value.personal.manifest,750000)
  if(s.exists()){
   if(s.data().json!==common)throw Error('保存済み共有履歴が一致しません。')
  }else{
   if(session.member!=='m1')throw Error('先に管理者の準備が必要です。')
   tx.set(sharedRef,{json:common})
   for(const [key,json] of Object.entries(value.shared.parts))tx.set(doc(sharedRef,'parts',key),{json})
  }
  if(p.exists()){
   if(p.data().json!==own)throw Error('保存済み本人履歴が一致しません。')
  }else{
   tx.set(ownRef,{json:own})
   for(const [key,json] of Object.entries(value.personal.parts))tx.set(doc(ownRef,'parts',key),{json})
  }
  return value
 },{maxAttempts:3})
 await checkStored(sharedRef,snapshots.shared)
 await checkStored(ownRef,snapshots.personal)
 return approveRolloverMigration(session,id)
}
