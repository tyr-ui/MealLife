// Reconstruct the logical month, not historical copies of live settings.
// This candidate uses only normalized data and the latest live documents.
// The original snapshot remains authoritative until equivalence and a
// separately verified recovery format are available.
import {z} from 'zod'
import {parseStandaloneNormalizedManifest,verifyNormalizedPart,type NormalizedArchive} from './normalizedArchive'
import {mergeGenerationMonth,validateGenerationSequence,type Generation} from './generationHistory'
import {validateArchiveCurrent} from './archiveBackup'
import {decodeShared,decodePersonal,type HouseholdMember} from './sharedState'
import {slotSchema,lotSchema} from '../domain/state'
import {externalMealSchema} from '../domain/externalMeals'
import {activityDaySchema} from '../domain/activity'
import {weightRecordSchema} from '../domain/wellness'
import {readArchiveBatches} from './archiveReadCache'
type Pair={shared:NormalizedArchive;personal:NormalizedArchive}
export async function validateNormalizedPair(pair:Pair,generation:Generation,member:HouseholdMember){
 const shared=parseStandaloneNormalizedManifest(JSON.stringify(pair.shared.manifest),'shared',generation.cutoff)
 const personal=parseStandaloneNormalizedManifest(JSON.stringify(pair.personal.manifest),'personal',generation.cutoff)
 if(shared.sharedRevision!==personal.sharedRevision)throw Error('共有・本人のリビジョンが一致しません。')
 async function validate(snapshot:NormalizedArchive,manifest:typeof shared){
  if(Object.keys(snapshot.parts).length!==manifest.parts.length||manifest.parts.some(p=>!Object.hasOwn(snapshot.parts,p.key)))throw Error('正規化履歴の本文が不足または余分です。')
  const records:Record<string,unknown[]>={}
  for(const {key} of manifest.parts)records[key]=await verifyNormalizedPart(manifest,key,snapshot.parts[key]!)
  return records
 }
 const [pub,priv]=await Promise.all([validate(pair.shared,shared),validate(pair.personal,personal)])
 const rows=(r:Record<string,unknown[]>,kind:string)=>Object.entries(r).filter(([key])=>key.startsWith(kind+'-')).flatMap(([,values])=>values)
 const slots=z.array(slotSchema).parse(rows(pub,'slots')),lots=z.array(lotSchema).parse(rows(pub,'lots'))
 const external=z.array(externalMealSchema).parse(rows(priv,'external'))
 const activity=z.array(activityDaySchema).parse(rows(priv,'activity'))
 const weights=z.array(weightRecordSchema).parse(rows(priv,'weights'))
 const eaten=z.array(z.uuid()).parse(rows(priv,'eaten'))
 const preparations=new Map(slots.flatMap(s=>s.preparation?.locked&&s.preparation.people[member]?[[s.preparation.id,s.date.slice(0,7)] as const]:[]))
 const unique=(values:string[])=>new Set(values).size===values.length
 if(!unique(slots.map(s=>s.date+'/'+s.meal))||!unique(slots.flatMap(s=>s.preparation?[s.preparation.id]:[]))||!unique(lots.map(l=>l.id))||!unique(external.map(r=>r.id))||!unique(activity.map(r=>r.date))||!unique(weights.map(r=>r.date))||!unique(eaten))throw Error('正規化履歴に重複があります。')
 for(const [key,values] of Object.entries(priv))if(key.startsWith('eaten-')&&z.array(z.uuid()).parse(values).some(id=>preparations.get(id)!==key.slice(6,13)))throw Error('本人の食事確認の参照先がありません。')
 return {slots,lots,external,activity,weights,eaten}
}
export async function readStandaloneNormalizedMonth(generations:Generation[],currentInput:unknown,member:HouseholdMember,month:string,load:(generation:Generation)=>Promise<Pair>){
 const chain=validateGenerationSequence(generations)
 z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(month)
 const live=validateArchiveCurrent(currentInput,member)
 const current={shared:decodeShared(live.shared),personal:decodePersonal(live.personal.json)}
 const periods=await readArchiveBatches(chain,async generation=>{
  const data=await validateNormalizedPair(await load(generation),generation,member)
  const slots=data.slots.filter(s=>s.date.startsWith(month+'-'))
  const ids=new Set(slots.flatMap(s=>s.preparation?[s.preparation.id]:[]))
  const external=data.external.filter(r=>r.date.startsWith(month+'-'))
  const activity=data.activity.filter(r=>r.date.startsWith(month+'-'))
  const weights=data.weights.filter(r=>r.date.startsWith(month+'-'))
  if(weights.length&&!current.personal.wellness)throw Error('体重履歴の設定がありません。')
  return {shared:{...current.shared,slots,lots:data.lots},personal:{...current.personal,
   externalMeals:external.length?external:undefined,activityDays:activity.length?activity:undefined,
   wellness:current.personal.wellness?{...current.personal.wellness,weights}:undefined,eaten:data.eaten.filter(id=>ids.has(id))}}
 })
 return mergeGenerationMonth(chain,periods,current,member,month)
}
