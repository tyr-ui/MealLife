import {z} from 'zod'
import {archiveBackupLimit,validateArchiveCurrent,validateArchiveGeneration,type ArchiveBackup} from './archiveBackup'
import {parseGenerationIndex} from './generationHistory'
import type {HouseholdMember} from './sharedState'

const digestSchema=z.string().regex(/^[a-f0-9]{64}$/)
const memberSchema=z.enum(['m1','m2'])
const headerSchema=z.strictObject({
 format:z.literal('meallife-archive-index'),version:z.literal(2),member:memberSchema,exportedAt:z.iso.datetime(),
 index:z.unknown(),current:z.unknown(),digests:z.array(z.strictObject({id:z.string(),shared:digestSchema,personal:digestSchema})).min(1).max(120),
})
const partSchema=z.strictObject({format:z.literal('meallife-archive-generation'),version:z.literal(2),member:memberSchema,generation:z.unknown()})
const bytes=(s:string)=>new TextEncoder().encode(s).length
async function hash(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')}
async function wrap(value:unknown){
 const payload=JSON.stringify(value),output=JSON.stringify({payload,digest:await hash(payload)})
 if(bytes(output)>archiveBackupLimit)throw Error('1ファイルの容量が32 MiBを超えています。')
 return output
}
async function unwrap(file:Blob){
 if(file.size>archiveBackupLimit)throw Error('1ファイルは32 MiB以内です。')
 const envelope=z.strictObject({payload:z.string(),digest:digestSchema}).parse(JSON.parse(await file.text()))
 if(await hash(envelope.payload)!==envelope.digest)throw Error('バックアップの照合値が一致しません。')
 return JSON.parse(envelope.payload) as unknown
}
export function validateSplitHeader(input:unknown,member?:HouseholdMember){
 const h=headerSchema.parse(input)
 if(member&&member!==h.member)throw Error('本人のバックアップではありません。')
 const index=parseGenerationIndex(h.index)
 if(h.digests.length!==index.generations.length||h.digests.some((d,i)=>d.id!==index.generations[i]!.id))throw Error('バックアップの世代索引が一致しません。')
 return {...h,index,current:validateArchiveCurrent(h.current,h.member)}
}
export type SplitArchiveHeader=ReturnType<typeof validateSplitHeader>
export function splitHeaderFromBackup(backup:ArchiveBackup){
 return validateSplitHeader({format:'meallife-archive-index',version:2,member:backup.member,exportedAt:backup.exportedAt,index:backup.index,current:backup.current,
  digests:backup.generations.map(g=>({id:g.id,shared:g.shared.manifest.digest,personal:g.personal.manifest.digest}))})
}
export const splitIndexName='MealLife-index.json'
export const splitGenerationName=(id:string)=>'MealLife-generation-'+id+'.json'
export async function encodeSplitHeader(header:SplitArchiveHeader){return wrap(validateSplitHeader(header))}
export async function readSplitHeader(file:Blob,member?:HouseholdMember){return validateSplitHeader(await unwrap(file),member)}
async function validatePart(header:SplitArchiveHeader,input:unknown,id:string){
 const part=partSchema.parse(input)
 if(part.member!==header.member)throw Error('本人のバックアップではありません。')
 const i=header.index.generations.findIndex(g=>g.id===id)
 if(i<0)throw Error('世代索引にないファイルです。')
 const generation=await validateArchiveGeneration(part.generation,header.member,header.index.generations[i]!)
 const expected=header.digests[i]!
 if(generation.shared.manifest.digest!==expected.shared||generation.personal.manifest.digest!==expected.personal)throw Error('世代ファイルと索引の照合値が一致しません。')
 return generation
}
export async function encodeSplitGeneration(header:SplitArchiveHeader,generation:ArchiveBackup['generations'][number]){
 const part={format:'meallife-archive-generation',version:2,member:header.member,generation}
 await validatePart(header,part,generation.id)
 return wrap(part)
}
// File names are routing hints only. Every file is independently checked
// against the index, member, cutoff and both immutable manifest digests.
export async function openSplitBackup(files:readonly File[],member?:HouseholdMember){
 if(files.length<2||files.length>121)throw Error('索引と全世代のファイルを選択してください。')
 const map=new Map<string,File>()
 for(const file of files){
  if(map.has(file.name)||file.size>archiveBackupLimit)throw Error('重複ファイルまたは容量上限超過です。')
  map.set(file.name,file)
 }
 const indexFile=map.get(splitIndexName)
 if(!indexFile)throw Error('索引ファイルがありません。')
 const header=await readSplitHeader(indexFile,member)
 if(files.length!==header.index.generations.length+1||header.index.generations.some(g=>!map.has(splitGenerationName(g.id))))throw Error('必要な世代ファイルが不足または重複しています。')
 const loadGeneration=async(id:string)=>{
  const file=map.get(splitGenerationName(id))
  if(!file)throw Error('世代ファイルがありません。')
  return validatePart(header,await unwrap(file),id)
 }
 return {header,loadGeneration}
}
