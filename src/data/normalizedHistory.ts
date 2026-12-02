// Candidate comparison only. Old snapshots remain authoritative.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import {z} from 'zod'
import type {CloudSession} from './cloud'
import {mergeGenerationMonth} from './generationHistory'
import {readActiveCatalog} from './activePagedCatalog'
import {parseArchiveManifest,verifyArchiveManifest} from './archiveSnapshot'
import {parseNormalizedManifest,verifyNormalizedPart} from './normalizedArchive'
import {readArchivePeriod} from './archivePeriod'
import {readArchiveBatches} from './archiveReadCache'
import {decodeShared,decodePersonal} from './sharedState'
import {slotSchema,lotSchema,type Slot,type Lot} from '../domain/state'
import {externalMealSchema} from '../domain/externalMeals'
import {activityDaySchema} from '../domain/activity'
import {weightRecordSchema} from '../domain/wellness'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
type Period=ReturnType<typeof mergeGenerationMonth>
// Compare records as sets with stable keys, not the incidental order in which
// month partitions were read. Do not ignore fields or numeric differences.
export function comparableMonth(period:Period){
 const sort=<T>(rows:T[],key:(row:T)=>string)=>[...rows].sort((a,b)=>key(a).localeCompare(key(b)))
 const {shared,personal}=period
 return {shared:{...shared,slots:sort(shared.slots,s=>s.date+'/'+s.meal),lots:sort(shared.lots,l=>l.id)},
  personal:{...personal,externalMeals:personal.externalMeals&&sort(personal.externalMeals,r=>r.id),
   activityDays:personal.activityDays&&sort(personal.activityDays,r=>r.date),
   wellness:personal.wellness&&{...personal.wellness,weights:sort(personal.wellness.weights,r=>r.date)},eaten:[...personal.eaten].sort()}}
}
export async function compareNormalizedMonth(session:CloudSession,month:string){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('正規化履歴の比較はエミュレーター専用です。')
 z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(month)
 const {db,household,uid,member}=session,base=doc(db,'households',household)
 const lock=doc(base,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data()
 const chain=(await readActiveCatalog(session,before)).generations,latest=chain.at(-1)!
 let normalizedReads=0,sourceReads=0
 async function json(ref:DocumentReference,normalized:boolean){
  if(normalized)normalizedReads++;else sourceReads++
  const value=(await getDocFromServer(ref)).data()?.json
  if(typeof value!=='string')throw Error('比較に必要な履歴文書がありません。')
  return value
 }
 const current=await runTransaction(db,async tx=>{
  const [l,a,b]=await Promise.all([tx.get(lock),tx.get(doc(base,'dailyTrials',latest.id)),tx.get(doc(base,'private',uid,'dailyTrials',latest.id))])
  if(!same(l.data(),before)||!a.exists()||!b.exists())throw Error('現行の保存世代が変更されたか、本人文書がありません。')
  return {shared:decodeShared(a.data()),personal:decodePersonal(b.data().json)}
 },{maxAttempts:3})
 const groups=await readArchiveBatches(chain,async generation=>{
  const sourceShared=doc(base,'archiveTrials',generation.id),sourceOwn=doc(base,'private',uid,'archiveTrials',generation.id)
  const targetShared=doc(base,'normalizedArchives',generation.id),targetOwn=doc(base,'private',uid,'normalizedArchives',generation.id)
  const [shared,personal,nShared,nOwn]=await Promise.all([json(sourceShared,false).then(parseArchiveManifest),json(sourceOwn,false).then(parseArchiveManifest),json(targetShared,true),json(targetOwn,true)])
  await Promise.all([verifyArchiveManifest(shared,'shared'),verifyArchiveManifest(personal,'personal')])
  if(shared.cutoff!==generation.cutoff||personal.cutoff!==generation.cutoff||shared.sourceRevision!==shared.sharedRevision||shared.sharedRevision!==personal.sharedRevision)throw Error('元の履歴世代が一致しません。')
  const normalizedShared=parseNormalizedManifest(nShared,shared),normalizedOwn=parseNormalizedManifest(nOwn,personal)
  async function rows(kind:string){
   const common=kind==='slots',manifest=common?normalizedShared:normalizedOwn,ref=common?targetShared:targetOwn
   const selected=manifest.parts.filter(p=>p.key.startsWith(kind+'-'+month+'-'))
   const output:unknown[]=[]
   for(const {key} of selected)output.push(...await verifyNormalizedPart(manifest,key,await json(doc(ref,'parts',key),true)))
   return output
  }
  const slots=z.array(slotSchema).parse(await rows('slots'))
  const external=z.array(externalMealSchema).parse(await rows('external'))
  const activity=z.array(activityDaySchema).parse(await rows('activity'))
  const weights=z.array(weightRecordSchema).parse(await rows('weights'))
  const eaten=z.array(z.uuid()).parse(await rows('eaten'))
  const valid=new Set(slots.flatMap(s=>s.preparation?.locked&&s.preparation.people[member]?[s.preparation.id]:[]))
  if(new Set(eaten).size!==eaten.length||eaten.some(id=>!valid.has(id)))throw Error('正規化した食事確認の参照先がありません。')
  if(weights.length&&!current.personal.wellness)throw Error('体重履歴の設定がありません。')
  const legacy=await readArchivePeriod(shared,personal,member,month,key=>json(doc(sourceShared,'parts',key),false),key=>json(doc(sourceOwn,'parts',key),false))
  return {shared,normalizedShared,targetShared,slots,external,activity,weights,eaten,legacy}
 })
 // A lot can be purchased in another month and finally archived in a later
 // generation. Use all source lot indexes to locate the required references.
 const selected:Slot[]=[...current.shared.slots.filter(s=>s.date.startsWith(month+'-')),...groups.flatMap(g=>g.slots)]
 const required=new Set(selected.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
 const candidatePeriods=await readArchiveBatches(groups,async g=>{
  const lots:Lot[]=[]
  for(const entry of g.shared.parts){
   if(!entry.key.startsWith('lots-')||(!entry.key.startsWith('lots-'+month+'-')&&!entry.lotIds?.some(id=>required.has(id))))continue
   const rows=z.array(lotSchema).parse(await verifyNormalizedPart(g.normalizedShared,entry.key,await json(doc(g.targetShared,'parts',entry.key),true)))
   if(!same(rows.map(l=>l.id),entry.lotIds))throw Error('正規化した在庫の索引が一致しません。')
   lots.push(...rows)
  }
  return {shared:{...current.shared,slots:g.slots,lots},
   personal:{...current.personal,externalMeals:g.external.length?g.external:undefined,activityDays:g.activity.length?g.activity:undefined,
    wellness:current.personal.wellness?{...current.personal.wellness,weights:g.weights}:undefined,eaten:g.eaten}}
 })
 const candidate=mergeGenerationMonth(chain,candidatePeriods,current,member,month)
 const legacy=mergeGenerationMonth(chain,groups.map(g=>g.legacy),current,member,month)
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('比較中に履歴世代が変更されました。')
 if(!same(comparableMonth(candidate),comparableMonth(legacy)))throw Error('正規化履歴が従来の月別履歴と一致しません。切替できません。')
 return {history:candidate,normalizedReads,sourceReads,matched:true as const}
}
