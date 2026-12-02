// Immutable archive delta: only records actually removed from the active window.
// The original v1 snapshot remains the authoritative source until a separate
// cross-generation reference and recovery validation has completed.
import { z } from 'zod'
import { verifyArchivePart,restoreArchiveSnapshots,type ArchiveSnapshot,type Manifest } from './archiveSnapshot'
import { slotSchema,lotSchema } from '../domain/state'
import { externalMealSchema } from '../domain/externalMeals'
import { activityDaySchema } from '../domain/activity'
import { weightRecordSchema } from '../domain/wellness'
import type { HouseholdMember } from './sharedState'
const digestSchema=z.string().regex(/^[a-f0-9]{64}$/)
const keySchema=z.string().regex(/^(slots|lots|external|activity|weights|eaten)-\d{4}-(0[1-9]|1[0-2])-[1-9]\d*$/)
const manifestSchema=z.strictObject({version:z.literal(1),scope:z.enum(['shared','personal']),sourceDigest:digestSchema,sourceRevision:z.number().int().nonnegative(),sharedRevision:z.number().int().positive(),cutoff:z.iso.date(),parts:z.array(z.strictObject({key:keySchema,digest:digestSchema,count:z.number().int().positive()})).max(100)})
export type NormalizedManifest=z.infer<typeof manifestSchema>
export type NormalizedArchive={manifest:NormalizedManifest;parts:Record<string,string>}
const bytes=(value:string)=>new TextEncoder().encode(value).length
async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('')}
const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})
function validateRows(key:string,scope:Manifest['scope'],value:unknown,cutoff:string){
 const [kind,year,month]=keySchema.parse(key).split('-'),period=`${year}-${month}`
 const before=(date:string)=>date.startsWith(period+'-')&&date<cutoff
 if(scope==='shared'&&kind==='slots'){
  const rows=z.array(slotSchema).min(1).parse(value)
  if(rows.some(s=>!before(s.date)||s.preparation&&(!s.preparation.locked||s.preparation.eatenBy.length)))throw Error('確定献立の年月または共有範囲が一致しません。')
  return rows
 }
 if(scope==='shared'&&kind==='lots'){
  const rows=z.array(lotSchema).min(1).parse(value)
  if(rows.some(l=>!before(jst.format(new Date(l.at)))||l.grams!==0))throw Error('確定在庫の年月または残量が一致しません。')
  return rows
 }
 if(scope==='personal'&&kind==='external'){
  const rows=z.array(externalMealSchema).min(1).parse(value)
  if(rows.some(r=>!before(r.date)))throw Error('外食記録の年月が一致しません。')
  return rows
 }
 if(scope==='personal'&&kind==='activity'){
  const rows=z.array(activityDaySchema).min(1).parse(value)
  if(rows.some(r=>!before(r.date)))throw Error('活動記録の年月が一致しません。')
  return rows
 }
 if(scope==='personal'&&kind==='weights'){
  const rows=z.array(weightRecordSchema).min(1).parse(value)
  if(rows.some(r=>!before(r.date)))throw Error('体重記録の年月が一致しません。')
  return rows
 }
 if(scope==='personal'&&kind==='eaten')return z.array(z.uuid()).min(1).parse(value)
 throw Error('履歴の種別と共有範囲が一致しません。')
}
async function build(source:ArchiveSnapshot):Promise<NormalizedArchive>{
 const {manifest}=source
 const parts:Record<string,string>={},entries:NormalizedManifest['parts']=[]
 for(const entry of manifest.parts){
  const chunk=await verifyArchivePart(entry,source.parts[entry.key]!)
  const values=z.array(z.strictObject({index:z.number().int().nonnegative(),value:z.unknown()})).min(1).parse(chunk.records).map(r=>r.value)
  const rows=validateRows(entry.key,manifest.scope,values,manifest.cutoff)
  const json=JSON.stringify({records:rows})
  if(bytes(json)>500000)throw Error('正規化履歴文書の容量上限を超えています。')
  parts[entry.key]=json
  entries.push({key:entry.key,digest:await hash(json),count:rows.length})
 }
 return {manifest:manifestSchema.parse({version:1,scope:manifest.scope,sourceDigest:manifest.digest,sourceRevision:manifest.sourceRevision,sharedRevision:manifest.sharedRevision,cutoff:manifest.cutoff,parts:entries}),parts}
}
export async function normalizeArchivePair(shared:ArchiveSnapshot,personal:ArchiveSnapshot,me:HouseholdMember){
 // Verifies source hashes, all original rows, private boundaries, and eaten references.
 await restoreArchiveSnapshots(shared,personal,me)
 return {shared:await build(shared),personal:await build(personal)}
}
export function parseStandaloneNormalizedManifest(json:string,scope:Manifest['scope'],cutoff:string){
 if(bytes(json)>750000)throw Error('正規化履歴索引の容量を超えています。')
 const m=manifestSchema.parse(JSON.parse(json))
 const allowed=scope==='shared'?['slots','lots']:['external','activity','weights','eaten']
 if(m.scope!==scope||m.cutoff!==cutoff||scope==='shared'&&m.sourceRevision!==m.sharedRevision||new Set(m.parts.map(p=>p.key)).size!==m.parts.length||m.parts.some(p=>!allowed.includes(p.key.split('-')[0]!)))throw Error('正規化履歴の索引が一致しません。')
 return m
}
export function parseNormalizedManifest(json:string,source:Manifest){
 const m=parseStandaloneNormalizedManifest(json,source.scope,source.cutoff)
 if(m.scope!==source.scope||m.sourceDigest!==source.digest||m.sourceRevision!==source.sourceRevision||m.sharedRevision!==source.sharedRevision||m.cutoff!==source.cutoff||JSON.stringify(m.parts.map(p=>p.key))!==JSON.stringify(source.parts.map(p=>p.key)))throw Error('正規化履歴と元の索引が一致しません。')
 return m
}
export async function verifyNormalizedPart(manifest:NormalizedManifest,key:string,json:string){
 const entry=manifest.parts.find(p=>p.key===key)
 if(!entry)throw Error('正規化履歴が欠損または変更されています。')
 return verifyNormalizedEntry(manifest.scope,manifest.cutoff,entry,json)
}
export async function verifyNormalizedEntry(scope:Manifest['scope'],cutoff:string,entry:NormalizedManifest['parts'][number],json:string){
 if(bytes(json)>500000||await hash(json)!==entry.digest)throw Error('正規化履歴が欠損または変更されています。')
 const payload=z.strictObject({records:z.unknown()}).parse(JSON.parse(json))
 const rows=validateRows(entry.key,scope,payload.records,cutoff)
 if(rows.length!==entry.count)throw Error('正規化履歴の件数が一致しません。')
 return rows
}
