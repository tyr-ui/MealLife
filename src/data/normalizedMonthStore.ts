// Emulator-only month routing rehearsal. The old chain is still the authority.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import {z} from 'zod'
import type {CloudSession} from './cloud'
import {activeGenerationIndex,mergeGenerationMonth} from './generationHistory'
import {parseArchiveManifest,verifyArchiveManifest} from './archiveSnapshot'
import {parseNormalizedManifest,verifyNormalizedEntry} from './normalizedArchive'
import {makeMonthRoute,readMonthRoute,selectMonthEntries,type MonthRoute,type RoutingSource} from './normalizedMonthIndex'
import {compareNormalizedMonth,comparableMonth} from './normalizedHistory'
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
export async function prepareNormalizedMonthIndex(session:CloudSession,month:string){
 const r=refs(session,month),{db,uid,member}=session
 const before=(await getDocFromServer(r.lock)).data(),index=activeGenerationIndex(before),latest=index.generations.at(-1)!
 const compared=await compareNormalizedMonth(session,month)
 // The archived slots' dependencies are also present in the comparison
 // result. Include all referenced lots, regardless of their purchase month.
 const required=new Set(compared.history.shared.slots.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
 const groups=await readArchiveBatches(index.generations,async g=>{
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
 const shared=await makeMonthRoute(index,'shared',month,groups.flatMap(g=>selectMonthEntries(g.shared,'shared',month,required)))
 const personal=await makeMonthRoute(index,'personal',month,groups.flatMap(g=>selectMonthEntries(g.personal,'personal',month,required)))
 const sharedRef=r.shared(latest.id),ownRef=r.personal(latest.id)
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
export async function readNormalizedIndexedMonth(session:CloudSession,month:string){
 const r=refs(session,month),{db,uid,member}=session
 const before=(await getDocFromServer(r.lock)).data(),index=activeGenerationIndex(before),latest=index.generations.at(-1)!
 const [shared,personal]=await Promise.all([json(r.shared(latest.id)).then(s=>readMonthRoute(s,index,'shared',month)),json(r.personal(latest.id)).then(s=>readMonthRoute(s,index,'personal',month))])
 const current=await runTransaction(db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(r.lock),tx.get(doc(r.base,'dailyTrials',latest.id)),tx.get(doc(r.base,'private',uid,'dailyTrials',latest.id))])
  if(!same(lock.data(),before)||!a.exists()||!b.exists())throw Error('現行の保存世代が変更されたか、本人文書がありません。')
  return {shared:decodeShared(a.data()),personal:decodePersonal(b.data().json)}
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
 return {history,partReads,indexReads:2,sourceManifestReads:0}
}
export async function verifyNormalizedIndexedMonth(session:CloudSession,month:string){
 const direct=await readNormalizedIndexedMonth(session,month)
 const compared=await compareNormalizedMonth(session,month)
 if(!same(comparableMonth(direct.history),comparableMonth(compared.history)))throw Error('月別索引の履歴が従来方式と一致しません。')
 return direct
}
