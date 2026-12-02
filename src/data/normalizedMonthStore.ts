// Emulator-only month routing rehearsal. The old chain is still the authority.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import {z} from 'zod'
import type {CloudSession} from './cloud'
import {mergeGenerationMonth,type Generation} from './generationHistory'
import {readActiveCatalog} from './activePagedCatalog'
import {parseArchiveManifest,verifyArchiveManifest} from './archiveSnapshot'
import {parseNormalizedManifest,verifyNormalizedEntry} from './normalizedArchive'
import {makeMonthRoute,readMonthRoute,selectMonthEntries,monthRouteChain,type MonthRouteChain,type MonthRoute,type RoutingSource,type MonthRouteEntry} from './normalizedMonthIndex'
import {compareNormalizedMonth,comparableMonth} from './normalizedHistory'
import {verifiedNormalizedGeneration} from './normalizedArchiveStore'
import {readStandaloneStoredMonth} from './standaloneNormalizedStore'
import type {NormalizedArchive} from './normalizedArchive'
import {decodeShared,decodePersonal,dataJson} from './sharedState'
import {readArchiveBatches} from './archiveReadCache'
import {slotSchema,lotSchema} from '../domain/state'
import {externalMealSchema} from '../domain/externalMeals'
import {activityDaySchema} from '../domain/activity'
import {weightRecordSchema} from '../domain/wellness'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
function refs(session:CloudSession,month:string){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('月別索引はエミュレーター専用です。')
 z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(month)
 const base=doc(session.db,'households',session.household)
 return {base,lock:doc(base,'migrationControl','lock'),
  shared:(id:string)=>doc(base,'normalizedMonthIndexes',id,'months',month),
  personal:(id:string)=>doc(base,'private',session.uid,'normalizedMonthIndexes',id,'months',month)}
}
async function json(ref:DocumentReference){
 const value=(await getDocFromServer(ref)).data()?.json
 if(typeof value!=='string')throw Error('月別索引または履歴文書がありません。')
 return value
}
async function loadRoutingSources(session:CloudSession,r:ReturnType<typeof refs>,generations:Generation[]){
 const {uid}=session
 return readArchiveBatches(generations,async g=>{
  async function load(scope:'shared'|'personal'):Promise<RoutingSource>{
   const base=scope==='shared'?r.base:doc(r.base,'private',uid)
   const [source,normalized]=await Promise.all([json(doc(base,'archiveTrials',g.id)).then(parseArchiveManifest),json(doc(base,'normalizedArchives',g.id))])
   await verifyArchiveManifest(source,scope)
   if(source.cutoff!==g.cutoff)throw Error('月別索引の元世代が一致しません。')
   return {id:g.id,source,normalized:parseNormalizedManifest(normalized,source)}
  }
  const [shared,personal]=await Promise.all([load('shared'),load('personal')])
  if(shared.source.sharedRevision!==personal.source.sharedRevision)throw Error('共有と本人の元リビジョンが一致しません。')
  return {shared,personal}
 })
}
async function persistRoutes(session:CloudSession,r:ReturnType<typeof refs>,before:unknown,latestId:string,shared:MonthRoute,personal:MonthRoute){
 const {db,member}=session
 const sharedRef=r.shared(latestId),ownRef=r.personal(latestId)
 const sharedJson=dataJson(shared,750000),personalJson=dataJson(personal,750000)
 await runTransaction(db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(r.lock),tx.get(sharedRef),tx.get(ownRef)])
  if(!same(lock.data(),before))throw Error('月別索引の作成中に世代が変更されました。')
  if(a.exists()){if(a.data().json!==sharedJson)throw Error('共有の月別索引が一致しません。')}
  else if(member==='m1')tx.set(sharedRef,{json:sharedJson})
  else throw Error('管理者の共有月別索引が必要です。')
  if(b.exists()){if(b.data().json!==personalJson)throw Error('本人の月別索引が一致しません。')}
  else tx.set(ownRef,{json:personalJson})
 },{maxAttempts:3})
 return {shared,personal}
}
// A restored chain is an explicitly provisioned prefix, never a fallback
// after a failed source read. Later normal rollovers may extend that prefix.
async function hasRestoredPrefix(r:ReturnType<typeof refs>,index:MonthRouteChain){
 const first=index.generations[0]!
 const allowed=(await getDocFromServer(doc(r.base,'normalizedRestoreGenerations',first.id))).data()
 if(!allowed)return false
 if(!same(allowed,{cutoff:first.cutoff}))throw Error('復元済み世代の基準日が一致しません。')
 return true
}
async function selectVerifiedEntries(id:string,archive:NormalizedArchive,month:string,required:ReadonlySet<string>){
 const entries:MonthRouteEntry[]=[]
 for(const entry of archive.manifest.parts){
  const [kind,year,m]=entry.key.split('-')
  let selected=year+'-'+m===month
  if(!selected&&kind==='lots'){
   const lots=z.array(lotSchema).parse(await verifyNormalizedEntry('shared',archive.manifest.cutoff,entry,archive.parts[entry.key]!))
   selected=lots.some(lot=>required.has(lot.id))
  }
  if(selected)entries.push({...entry,generation:id,cutoff:archive.manifest.cutoff})
 }
 return entries
}
async function verifiedStandaloneMonth(session:CloudSession,month:string){
 return readStandaloneStoredMonth(session,month,g=>verifiedNormalizedGeneration(session,g.id))
}
export async function prepareNormalizedMonthIndex(session:CloudSession,month:string){
 const r=refs(session,month)
 const before=(await getDocFromServer(r.lock)).data(),index=monthRouteChain((await readActiveCatalog(session,before)).generations),latest=index.generations.at(-1)!
 if(await hasRestoredPrefix(r,index)){
  const independent=await verifiedStandaloneMonth(session,month)
  const required=new Set(independent.history.shared.slots.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
  // Keep only routing metadata between generations, not full snapshots.
  const groups=await readArchiveBatches(index.generations,async g=>{
   const value=await verifiedNormalizedGeneration(session,g.id)
   return {shared:await selectVerifiedEntries(g.id,value.shared,month,required),personal:await selectVerifiedEntries(g.id,value.personal,month,required)}
  })
  const shared=await makeMonthRoute(index,'shared',month,groups.flatMap(g=>g.shared))
  const personal=await makeMonthRoute(index,'personal',month,groups.flatMap(g=>g.personal))
  const direct=await materializeMonth(session,month,r,before,index,shared,personal)
  if(!same(comparableMonth(direct.history),comparableMonth(independent.history)))throw Error('月別索引が独立履歴と一致しません。')
  return persistRoutes(session,r,before,latest.id,shared,personal)
 }
 const compared=await compareNormalizedMonth(session,month)
 // The archived slots' dependencies are also present in the comparison
 // result. Include all referenced lots, regardless of their purchase month.
 const required=new Set(compared.history.shared.slots.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
 const groups=await loadRoutingSources(session,r,index.generations)
 const shared=await makeMonthRoute(index,'shared',month,groups.flatMap(g=>selectMonthEntries(g.shared,'shared',month,required)))
 const personal=await makeMonthRoute(index,'personal',month,groups.flatMap(g=>selectMonthEntries(g.personal,'personal',month,required)))
 return persistRoutes(session,r,before,latest.id,shared,personal)
}

export async function readNormalizedIndexedMonth(session:CloudSession,month:string){
 const r=refs(session,month)
 const before=(await getDocFromServer(r.lock)).data(),index=monthRouteChain((await readActiveCatalog(session,before)).generations),latest=index.generations.at(-1)!
 const [shared,personal]=await Promise.all([json(r.shared(latest.id)).then(s=>readMonthRoute(s,index,'shared',month)),json(r.personal(latest.id)).then(s=>readMonthRoute(s,index,'personal',month))])
 return materializeMonth(session,month,r,before,index,shared,personal)
}
async function materializeMonth(session:CloudSession,month:string,r:ReturnType<typeof refs>,before:unknown,index:MonthRouteChain,shared:MonthRoute,personal:MonthRoute){
 const {db,uid,member}=session,latest=index.generations.at(-1)!
 const current=await runTransaction(db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(r.lock),tx.get(doc(r.base,'dailyTrials',latest.id)),tx.get(doc(r.base,'private',uid,'dailyTrials',latest.id))])
  if(!same(lock.data(),before)||!a.exists()||!b.exists())throw Error('現行の保存世代が変更されたか、本人文書がありません。')
  return {shared:decodeShared(a.data()),personal:decodePersonal(b.data().json),revisions:{shared:a.data().revision as number,personal:b.data().revision as number}}
 },{maxAttempts:3})
 let partReads=0
 async function records(route:MonthRoute,generation:string,kind:string){
  const base=route.scope==='shared'?r.base:doc(r.base,'private',uid)
  const output:unknown[]=[]
  for(const e of route.entries.filter(e=>e.generation===generation&&e.key.startsWith(kind+'-'))){
   partReads++
   output.push(...await verifyNormalizedEntry(route.scope,e.cutoff,e,await json(doc(base,'normalizedArchives',generation,'parts',e.key))))
  }
  return output
 }
 const periods=await readArchiveBatches(index.generations,async g=>{
  const slots=z.array(slotSchema).parse(await records(shared,g.id,'slots')),lots=z.array(lotSchema).parse(await records(shared,g.id,'lots'))
  const external=z.array(externalMealSchema).parse(await records(personal,g.id,'external'))
  const activity=z.array(activityDaySchema).parse(await records(personal,g.id,'activity'))
  const weights=z.array(weightRecordSchema).parse(await records(personal,g.id,'weights'))
  const eaten=z.array(z.uuid()).parse(await records(personal,g.id,'eaten'))
  const ids=new Set(slots.flatMap(s=>s.preparation?.locked&&s.preparation.people[member]?[s.preparation.id]:[]))
  if(new Set(eaten).size!==eaten.length||eaten.some(id=>!ids.has(id))||weights.length&&!current.personal.wellness)throw Error('本人の月別履歴の参照先がありません。')
  return {shared:{...current.shared,slots,lots},personal:{...current.personal,externalMeals:external.length?external:undefined,activityDays:activity.length?activity:undefined,wellness:current.personal.wellness?{...current.personal.wellness,weights}:undefined,eaten}}
 })
 const history=mergeGenerationMonth(index.generations,periods,current,member,month)
 if(!same((await getDocFromServer(r.lock)).data(),before))throw Error('履歴世代が変更されました。')
 return {history,partReads,indexReads:2,sourceManifestReads:0,routeDigests:{shared:shared.digest,personal:personal.digest},revisions:current.revisions}
}
export async function verifyNormalizedIndexedMonth(session:CloudSession,month:string){
 const direct=await readNormalizedIndexedMonth(session,month)
 const r=refs(session,month),before=(await getDocFromServer(r.lock)).data()
 const index=monthRouteChain((await readActiveCatalog(session,before)).generations)
 const restored=await hasRestoredPrefix(r,index)
 const compared=restored?await verifiedStandaloneMonth(session,month):await compareNormalizedMonth(session,month)
 if(!same((await getDocFromServer(r.lock)).data(),before)||!same(comparableMonth(direct.history),comparableMonth(compared.history)))throw Error('月別索引の履歴が検証元と一致しません。')
 return {...direct,verification:restored?'standalone' as const:'legacy' as const}
}

// Extend only the immediately preceding immutable month route. An explicit
// full rebuild is required if that route is absent or damaged. No old
// archive manifests are needed; old normalized slot/lot parts are checked.
export async function advanceNormalizedMonthIndex(session:CloudSession,month:string){
 const r=refs(session,month),{uid}=session
 const before=(await getDocFromServer(r.lock)).data(),index=monthRouteChain((await readActiveCatalog(session,before)).generations),latest=index.generations.at(-1)!
 if(index.generations.length<2)throw Error('前世代の月別索引が必要です。')
 const prior=monthRouteChain(index.generations.slice(0,-1))
 const previous=prior.generations.at(-1)!
 const [oldShared,oldOwn]=await Promise.all([json(r.shared(previous.id)).then(s=>readMonthRoute(s,prior,'shared',month)),json(r.personal(previous.id)).then(s=>readMonthRoute(s,prior,'personal',month))])
 const [added]=await loadRoutingSources(session,r,[latest])
 if(!added)throw Error('新しい世代の索引がありません。')
 const newSlots=selectMonthEntries(added.shared,'shared',month,new Set()).filter(e=>e.key.startsWith('slots-'))
 const required=new Set<string>()
 const archivedSlots=new Set<string>()
 async function records(e:MonthRouteEntry,scope:'shared'|'personal'){
  const base=scope==='shared'?r.base:doc(r.base,'private',uid)
  return verifyNormalizedEntry(scope,e.cutoff,e,await json(doc(base,'normalizedArchives',e.generation,'parts',e.key)))
 }
 for(const e of [...oldShared.entries.filter(e=>e.key.startsWith('slots-')),...newSlots]){
  for(const slot of z.array(slotSchema).parse(await records(e,'shared'))){
   const key=slot.date+'/'+slot.meal
   if(archivedSlots.has(key))throw Error('確定献立が重複しています。')
   archivedSlots.add(key)
   for(const use of slot.preparation?.uses??[])required.add(use.lotId)
  }
 }
 const sharedEntries=[...oldShared.entries,...selectMonthEntries(added.shared,'shared',month,required)]
 const ownEntries=[...oldOwn.entries,...selectMonthEntries(added.personal,'personal',month,required)]
 // New lot indexes must correspond exactly to their source IDs.
 for(const e of sharedEntries.filter(e=>e.generation===latest.id&&e.key.startsWith('lots-'))){
  const rows=z.array(lotSchema).parse(await records(e,'shared'))
  const original=added.shared.source.parts.find(p=>p.key===e.key)
  if(!same(rows.map(l=>l.id),original?.lotIds))throw Error('新世代の在庫索引が一致しません。')
 }
 const shared=await makeMonthRoute(index,'shared',month,sharedEntries)
 const personal=await makeMonthRoute(index,'personal',month,ownEntries)
 // Validate the entire reconstructed month, including duplicate records,
 // private confirmations and cross-month references, before persisting.
 await materializeMonth(session,month,r,before,index,shared,personal)
 await persistRoutes(session,r,before,latest.id,shared,personal)
 return {shared,personal,previousManifestReads:0,newManifestReads:4}
}

// Only a separately compared route is eligible for automatic selection.
// Bind the receipt to the current documents as well as both route digests.
// A stale receipt is not corruption; a missing/altered certified route is.
const receiptSchema=z.strictObject({sharedDigest:z.string().regex(/^[a-f0-9]{64}$/),personalDigest:z.string().regex(/^[a-f0-9]{64}$/),sharedRevision:z.number().int().positive(),personalRevision:z.number().int().positive()})
function receiptRef(session:CloudSession,trial:string,month:string){
 return doc(session.db,'households',session.household,'private',session.uid,'verifiedMonthRoutes',trial,'months',month)
}
export async function certifyNormalizedIndexedMonth(session:CloudSession,month:string){
 const r=refs(session,month)
 const before=(await getDocFromServer(r.lock)).data(),index=monthRouteChain((await readActiveCatalog(session,before)).generations),trial=index.generations.at(-1)!.id
 const checked=await verifyNormalizedIndexedMonth(session,month)
 const receipt=receiptSchema.parse({sharedDigest:checked.routeDigests.shared,personalDigest:checked.routeDigests.personal,sharedRevision:checked.revisions.shared,personalRevision:checked.revisions.personal})
 await runTransaction(session.db,async tx=>{
  const [lock,a,b,shared,own,old]=await Promise.all([tx.get(r.lock),tx.get(doc(r.base,'dailyTrials',trial)),tx.get(doc(r.base,'private',session.uid,'dailyTrials',trial)),tx.get(r.shared(trial)),tx.get(r.personal(trial)),tx.get(receiptRef(session,trial,month))])
  if(!same(lock.data(),before)||a.data()?.revision!==receipt.sharedRevision||b.data()?.revision!==receipt.personalRevision)throw Error('最新文書が変更されました。月別索引を再照合してください。')
  const [s,p]=await Promise.all([readMonthRoute(shared.data()?.json,index,'shared',month),readMonthRoute(own.data()?.json,index,'personal',month)])
  if(s.digest!==receipt.sharedDigest||p.digest!==receipt.personalDigest)throw Error('月別索引が変更されました。')
  if(!same(old.data(),receipt))tx.set(receiptRef(session,trial,month),receipt)
 },{maxAttempts:3})
 return checked
}
export async function readCertifiedNormalizedMonth(session:CloudSession,trial:string,month:string){
 const r=refs(session,month),before=(await getDocFromServer(r.lock)).data(),index=monthRouteChain((await readActiveCatalog(session,before)).generations)
 if(index.generations.at(-1)!.id!==trial)throw Error('履歴世代が変更されました。')
 const snapshot=await getDocFromServer(receiptRef(session,trial,month))
 if(!snapshot.exists())return undefined
 const receipt=receiptSchema.parse(snapshot.data())
 const [a,b]=await Promise.all([getDocFromServer(doc(r.base,'dailyTrials',trial)),getDocFromServer(doc(r.base,'private',session.uid,'dailyTrials',trial))])
 if(!a.exists()||!b.exists())throw Error('現行文書がありません。')
 if(a.data().revision!==receipt.sharedRevision||b.data().revision!==receipt.personalRevision)return undefined
 const result=await readNormalizedIndexedMonth(session,month)
 if(!same((await getDocFromServer(r.lock)).data(),before)||result.routeDigests.shared!==receipt.sharedDigest||result.routeDigests.personal!==receipt.personalDigest)throw Error('検証済み月別索引が変更されました。')
 if(result.revisions.shared!==receipt.sharedRevision||result.revisions.personal!==receipt.personalRevision)return undefined
 return result
}
