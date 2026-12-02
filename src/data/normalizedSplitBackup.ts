import {z} from 'zod'
import {archiveBackupLimit,validateArchiveCurrent} from './archiveBackup'
import {archiveFileDigest,wrapArchiveFile,unwrapArchiveFile,splitGenerationLimit} from './archiveSplitBackup'
import {generationEntrySchema,validateGenerationSequence,type Generation} from './generationHistory'
import {parseStandaloneNormalizedManifest,type NormalizedArchive} from './normalizedArchive'
import {validateNormalizedPair,readStandaloneNormalizedMonth} from './standaloneNormalizedHistory'
import {decodeShared,decodePersonal,type HouseholdMember} from './sharedState'

const digest=z.string().regex(/^[a-f0-9]{64}$/)
const headerSchema=z.strictObject({format:z.literal('meallife-normalized-index'),version:z.literal(1),member:z.enum(['m1','m2']),exportedAt:z.iso.datetime(),generations:z.array(generationEntrySchema).min(1).max(splitGenerationLimit),current:z.unknown(),digests:z.array(z.strictObject({id:z.string(),shared:digest,personal:digest})).min(1).max(splitGenerationLimit)})
const snapshot=z.strictObject({manifest:z.unknown(),parts:z.record(z.string(),z.string().max(500000))})
const generationSchema=z.strictObject({id:z.string(),shared:snapshot,personal:snapshot})
export type NormalizedGeneration={id:string;shared:NormalizedArchive;personal:NormalizedArchive}
export function validateNormalizedHeader(value:unknown,member?:HouseholdMember){
 const h=headerSchema.parse(value)
 if(member&&h.member!==member)throw Error('本人のバックアップではありません。')
 validateGenerationSequence(h.generations)
 if(h.digests.length!==h.generations.length||h.digests.some((d,i)=>d.id!==h.generations[i]!.id))throw Error('正規化バックアップの世代索引が一致しません。')
 return {...h,current:validateArchiveCurrent(h.current,h.member)}
}
export type NormalizedHeader=ReturnType<typeof validateNormalizedHeader>
export async function normalizedGenerationDigest(value:NormalizedGeneration){
 return {id:value.id,shared:await archiveFileDigest(JSON.stringify(value.shared.manifest)),personal:await archiveFileDigest(JSON.stringify(value.personal.manifest))}
}
async function validateGeneration(input:unknown,g:Generation,member:HouseholdMember){
 const row=generationSchema.parse(input)
 if(row.id!==g.id)throw Error('正規化バックアップの世代が一致しません。')
 function parse(value:z.infer<typeof snapshot>,scope:'shared'|'personal'):NormalizedArchive{
  if(Object.keys(value.parts).length>100)throw Error('正規化履歴の文書数が上限を超えています。')
  return {manifest:parseStandaloneNormalizedManifest(JSON.stringify(value.manifest),scope,g.cutoff),parts:value.parts}
 }
 const result={id:row.id,shared:parse(row.shared,'shared'),personal:parse(row.personal,'personal')}
 const records=await validateNormalizedPair(result,g,member)
 return {result,records}
}
// Validate cross-generation references without loading all file bodies at once.
export async function verifyNormalizedBackup(header:NormalizedHeader,load:(id:string)=>Promise<NormalizedGeneration>){
 const h=validateNormalizedHeader(header)
 const live=decodeShared(h.current.shared),own=decodePersonal(h.current.personal.json)
 const lots=new Set(live.lots.map(l=>l.id)),slots=new Set(live.slots.map(s=>s.date+'/'+s.meal))
 const preparations=new Set(live.slots.flatMap(s=>s.preparation?[s.preparation.id]:[]))
 const external=new Set((own.externalMeals??[]).map(r=>r.id)),activity=new Set((own.activityDays??[]).map(r=>r.date))
 const required=new Set(live.slots.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
 const months=new Set<string>()
 const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})
 const digests=new Map(h.digests.map(d=>[d.id,d]))
 const add=(set:Set<string>,key:string)=>{if(set.has(key))throw Error('世代をまたぐ記録が重複しています。');set.add(key)}
 for(const g of h.generations){
  const {result,records}=await validateGeneration(await load(g.id),g,h.member)
  const actual=await normalizedGenerationDigest(result),expected=digests.get(g.id)!
  if(actual.shared!==expected.shared||actual.personal!==expected.personal)throw Error('正規化世代の照合値が一致しません。')
  for(const l of records.lots){lots.add(l.id);months.add(jst.format(new Date(l.at)).slice(0,7))}
  for(const s of records.slots){
   add(slots,s.date+'/'+s.meal);months.add(s.date.slice(0,7))
   if(s.preparation){add(preparations,s.preparation.id);for(const u of s.preparation.uses)required.add(u.lotId)}
  }
  for(const r of records.external){add(external,r.id);months.add(r.date.slice(0,7))}
  for(const r of records.activity){add(activity,r.date);months.add(r.date.slice(0,7))}
  for(const r of records.weights)months.add(r.date.slice(0,7))
  if(records.weights.length&&!own.wellness)throw Error('体重履歴の設定がありません。')
 }
 if([...required].some(id=>!lots.has(id)))throw Error('世代をまたぐ調理の在庫参照が不足しています。')
 return {verified:true as const,generations:h.generations.length,recordMonths:[...months].sort()}
}
export const normalizedIndexName='MealLife-normalized-index.json'
export const normalizedGenerationName=(id:string)=>'MealLife-normalized-generation-'+id+'.json'
export const encodeNormalizedHeader=(header:NormalizedHeader)=>wrapArchiveFile(validateNormalizedHeader(header))
async function checkedPart(header:NormalizedHeader,input:unknown,id:string){
 const value=z.strictObject({format:z.literal('meallife-normalized-generation'),version:z.literal(1),member:z.enum(['m1','m2']),generation:z.unknown()}).parse(input)
 if(value.member!==header.member)throw Error('本人のバックアップではありません。')
 const i=header.generations.findIndex(g=>g.id===id)
 if(i<0)throw Error('世代索引にないファイルです。')
 const {result}=await validateGeneration(value.generation,header.generations[i]!,header.member)
 const actual=await normalizedGenerationDigest(result),expected=header.digests[i]!
 if(actual.shared!==expected.shared||actual.personal!==expected.personal)throw Error('正規化世代の照合値が一致しません。')
 return result
}
export async function encodeNormalizedGeneration(header:NormalizedHeader,generation:NormalizedGeneration){
 const value={format:'meallife-normalized-generation',version:1,member:header.member,generation}
 await checkedPart(validateNormalizedHeader(header),value,generation.id)
 return wrapArchiveFile(value)
}
export async function openNormalizedBackup(files:readonly File[],member?:HouseholdMember){
 if(files.length<2||files.length>splitGenerationLimit+1)throw Error('索引と全世代のファイルを選択してください。')
 const map=new Map<string,File>()
 for(const file of files){
  if(map.has(file.name)||file.size>archiveBackupLimit)throw Error('重複ファイルまたは容量上限超過です。')
  map.set(file.name,file)
 }
 const index=map.get(normalizedIndexName)
 if(!index)throw Error('正規化索引ファイルがありません。')
 const header=validateNormalizedHeader(await unwrapArchiveFile(index),member)
 if(files.length!==header.generations.length+1||header.generations.some(g=>!map.has(normalizedGenerationName(g.id))))throw Error('必要な正規化世代ファイルが不足または重複しています。')
 const loadGeneration=async(id:string)=>{
  const file=map.get(normalizedGenerationName(id))
  if(!file)throw Error('正規化世代ファイルがありません。')
  return checkedPart(header,await unwrapArchiveFile(file),id)
 }
 return {header,loadGeneration,verify:()=>verifyNormalizedBackup(header,loadGeneration),
  readMonth:(month:string)=>readStandaloneNormalizedMonth(header.generations,header.current,header.member,month,g=>loadGeneration(g.id))}
}
