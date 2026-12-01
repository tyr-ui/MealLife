import {z} from 'zod'
import {parseArchiveManifest,restoreArchiveSnapshots,type ArchiveSnapshot} from './archiveSnapshot'
import {parseGenerationIndex,type GenerationIndex} from './generationHistory'
import {decodeShared,decodePersonal,sharedDocumentSchema,joinShared,type HouseholdMember} from './sharedState'
import {stateSchema} from '../domain/state'

export const archiveBackupLimit=32*1024*1024
const personalDocument=z.strictObject({revision:z.number().int().min(1).max(2147483647),json:z.string().max(150000)})
const snapshotSchema=z.strictObject({manifest:z.unknown(),parts:z.record(z.string(),z.string().max(500000))})
const backupSchema=z.strictObject({
 format:z.literal('meallife-archive-backup'),version:z.literal(1),member:z.enum(['m1','m2']),
 exportedAt:z.iso.datetime(),index:z.unknown(),
 generations:z.array(z.strictObject({id:z.string(),shared:snapshotSchema,personal:snapshotSchema})).min(1).max(120),
 current:z.strictObject({shared:sharedDocumentSchema,personal:personalDocument}),
})
type BackupInput=z.infer<typeof backupSchema>
export type ArchiveBackup=Omit<BackupInput,'index'|'generations'>&{index:GenerationIndex;generations:{id:string;shared:ArchiveSnapshot;personal:ArchiveSnapshot}[]}
const bytes=(s:string)=>new TextEncoder().encode(s).length
async function hash(s:string){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')
}
function snapshot(value:z.infer<typeof snapshotSchema>):ArchiveSnapshot{
 if(Object.keys(value.parts).length>100||Object.values(value.parts).some(s=>bytes(s)>500000))throw Error('分割文書の容量または件数が上限を超えています。')
 return {manifest:parseArchiveManifest(JSON.stringify(value.manifest)),parts:value.parts}
}
export async function validateArchiveBackup(input:unknown,member?:HouseholdMember):Promise<ArchiveBackup>{
 const raw=backupSchema.parse(input)
 if(member&&raw.member!==member)throw Error('本人のバックアップではありません。')
 const index=parseGenerationIndex(raw.index)
 if(index.generations.length!==raw.generations.length)throw Error('バックアップの世代数が一致しません。')
 const generations:ArchiveBackup['generations']=[]
 for(let i=0;i<raw.generations.length;i++){
  const row=raw.generations[i]!,expected=index.generations[i]!
  const shared=snapshot(row.shared),personal=snapshot(row.personal)
  if(row.id!==expected.id||shared.manifest.cutoff!==expected.cutoff||personal.manifest.cutoff!==expected.cutoff)throw Error('バックアップの世代順または基準日が一致しません。')
  await restoreArchiveSnapshots(shared,personal,raw.member)
  generations.push({id:row.id,shared,personal})
 }
 const shared=decodeShared(raw.current.shared),own=decodePersonal(raw.current.personal.json)
 if(bytes(raw.current.shared.json)>750000||bytes(raw.current.shared.m1)>60000||(raw.current.shared.m2!==null&&bytes(raw.current.shared.m2)>60000)||bytes(raw.current.personal.json)>150000)throw Error('現行文書の容量が上限を超えています。')
 const prep=new Map(shared.slots.flatMap(s=>s.preparation?[[s.preparation.id,s.preparation] as const]:[]))
 if(new Set(own.eaten).size!==own.eaten.length||own.eaten.some(id=>!prep.get(id)?.locked||!prep.get(id)?.people[raw.member]))throw Error('本人の食事確認に対応する調理記録がありません。')
 stateSchema.parse(joinShared(shared,own,raw.member))
 return {...raw,index,generations}
}
export async function encodeArchiveBackup(input:ArchiveBackup){
 const validated=await validateArchiveBackup(input)
 const payload=JSON.stringify(validated)
 if(bytes(payload)>archiveBackupLimit)throw Error('試験バックアップの容量が32 MiBを超えています。')
 const output=JSON.stringify({payload,digest:await hash(payload)})
 if(bytes(output)>archiveBackupLimit)throw Error('試験バックアップの容量が32 MiBを超えています。')
 return output
}
export async function readArchiveBackup(file:Blob,member?:HouseholdMember){
 if(file.size>archiveBackupLimit)throw Error('試験バックアップは32 MiBまで読み込めます。')
 const envelope=z.strictObject({payload:z.string(),digest:z.string().regex(/^[a-f0-9]{64}$/)}).parse(JSON.parse(await file.text()))
 if(await hash(envelope.payload)!==envelope.digest)throw Error('バックアップの照合値が一致しません。')
 return validateArchiveBackup(JSON.parse(envelope.payload),member)
}
