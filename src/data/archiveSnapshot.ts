import { z } from 'zod'
import { partitionSharedHistory } from './historyPartition'
import { partitionPersonalHistory } from './personalHistoryPartition'
import { restoreSharedHistory } from './historyPartition'
import { restorePersonalHistory } from './personalHistoryPartition'
import { dataJson, decodePersonal, splitSharedState, type HouseholdMember } from './sharedState'
import { stateSchema, type State } from '../domain/state'

const partLimit=500_000
const batchLimit=4_000_000
const maxParts=100
const names=['slots','lots','external','activity','weights','eaten'] as const
const partName=z.enum(names)
const keySchema=z.string().regex(/^(slots|lots|external|activity|weights|eaten)-\d{4}-\d{2}-[1-9]\d*$/)
const manifestSchema=z.strictObject({
 version:z.literal(1),scope:z.enum(['shared','personal']),sourceRevision:z.number().int().min(0).max(2147483647),sharedRevision:z.number().int().min(1).max(2147483647),
 cutoff:z.iso.date(),header:z.string().max(partLimit),
 parts:z.array(z.strictObject({key:keySchema,digest:z.string().regex(/^[a-f0-9]{64}$/)})).max(maxParts),
 digest:z.string().regex(/^[a-f0-9]{64}$/),
})
export type Manifest=z.infer<typeof manifestSchema>
export function parseArchiveManifest(json:string){
 if(new TextEncoder().encode(json).length>750000)throw Error('履歴索引の容量を超えています。')
 return manifestSchema.parse(JSON.parse(json))
}
export type ArchiveSnapshot={manifest:Manifest;parts:Record<string,string>}
type SharedTrial=ReturnType<typeof partitionSharedHistory>['partitioned']
type PersonalTrial=ReturnType<typeof partitionPersonalHistory>['partitioned']
const bytes=(s:string)=>new TextEncoder().encode(s).length
async function digest(s:string){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

async function encode(scope:Manifest['scope'],revision:number,sharedRevision:number,cutoff:string,input:SharedTrial|PersonalTrial):Promise<ArchiveSnapshot>{
 const header:Record<string,unknown>={active:input.active}
 const parts:Record<string,string>={}
 for(const name of names){
  const section=(input as unknown as Record<string,undefined|{active:unknown[];count:number;archived:{month:string;part:number;records:unknown[]}[]}>)[name]
  if(!section)continue
  header[name]={count:section.count}
  for(const chunk of section.archived){
   const key=keySchema.parse(name+'-'+chunk.month+'-'+chunk.part)
   if(key in parts)throw Error('分割文書の識別子が重複しています。')
   parts[key]=dataJson(chunk,partLimit)
  }
 }
 const entries=Object.entries(parts)
 if(entries.length>maxParts)throw Error('試験保存の文書数上限を超えています。')
 const body={version:1 as const,scope,sourceRevision:revision,sharedRevision,cutoff,header:dataJson(header,partLimit),
  parts:await Promise.all(entries.map(async([key,json])=>({key,digest:await digest(json)})))}
 const manifest=manifestSchema.parse({...body,digest:await digest(JSON.stringify(body))})
 dataJson(manifest,750_000)
 if(bytes(JSON.stringify(manifest))+entries.reduce((sum,[,json])=>sum+bytes(JSON.stringify({json})),0)>batchLimit)throw Error('試験保存の合計容量を超えています。')
 return {manifest,parts}
}

async function decode(snapshot:ArchiveSnapshot,scope:Manifest['scope']){
 const {digest:expected,...body}=manifestSchema.parse(snapshot.manifest)
 if(body.scope!==scope||await digest(JSON.stringify(body))!==expected)throw Error('履歴索引が一致しません。')
 if(new Set(body.parts.map(p=>p.key)).size!==body.parts.length||Object.keys(snapshot.parts).length!==body.parts.length)throw Error('分割文書の件数が一致しません。')
 const header=JSON.parse(body.header)
 const allowed=scope==='shared'?['slots','lots']:['external','activity','weights','eaten']
 if(!header||typeof header!=='object'||Array.isArray(header)||Object.keys(header).some(key=>key!=='active'&&!allowed.includes(key)))throw Error('履歴の構成が無効です。')
 const groups:Record<string,unknown[]>={}
 for(const {key,digest:hash} of body.parts){
  const json=snapshot.parts[key]
  if(typeof json!=='string'||bytes(json)>partLimit||await digest(json)!==hash)throw Error('分割文書が欠損または変更されています。')
  const name=partName.parse(key.split('-')[0])
  if(!allowed.includes(name)||!header[name])throw Error('履歴の種別が一致しません。')
  const chunk=JSON.parse(json)
  if(key!==name+'-'+chunk.month+'-'+chunk.part||!Array.isArray(chunk.records))throw Error('分割文書の識別子が一致しません。')
  ;(groups[name]??=[]).push(chunk)
 }
 const active=header.active
 const section=(name:string,rows:unknown[])=>{
  if(!header[name])return undefined
  const count=z.number().int().min(0).max(30000).parse(header[name].count)
  return {active:rows,count,archived:groups[name]??[]}
 }
 return scope==='shared'?{active,slots:section('slots',active.slots),lots:section('lots',active.lots)}:
  {active,external:section('external',active.externalMeals??[]),activity:section('activity',active.activityDays??[]),weights:section('weights',active.wellness?.weights??[]),eaten:section('eaten',active.eaten)}
}
export async function buildArchiveSnapshots(state:State,today:string,me:HouseholdMember,revisions:{shared:number;personal:number}){
 const shared=partitionSharedHistory(state,today,me)
 const personal=partitionPersonalHistory(state,today,me)
 return {shared:await encode('shared',revisions.shared,revisions.shared,shared.report.cutoff,shared.partitioned),
  personal:await encode('personal',revisions.personal,revisions.shared,personal.report.cutoff,personal.partitioned)}
}
export async function restoreArchiveSnapshots(shared:ArchiveSnapshot,personal:ArchiveSnapshot,me:HouseholdMember){
 if(shared.manifest.cutoff!==personal.manifest.cutoff||shared.manifest.sourceRevision!==shared.manifest.sharedRevision||shared.manifest.sharedRevision!==personal.manifest.sharedRevision)throw Error('履歴の基準日が一致しません。')
 const publicState=restoreSharedHistory(await decode(shared,'shared') as SharedTrial)
 const privateState=restorePersonalHistory(await decode(personal,'personal') as PersonalTrial)
 const clean=splitSharedState(stateSchema.parse(publicState),me)
 if(JSON.stringify(clean.shared)!==JSON.stringify(publicState)||JSON.stringify(decodePersonal(JSON.stringify(clean.personal)))!==JSON.stringify({eaten:[]}))throw Error('共有履歴に個人情報が含まれています。')
 const preparations=new Map(publicState.slots.flatMap(slot=>slot.preparation?[[slot.preparation.id,slot.preparation] as const]:[]))
 if(new Set(privateState.eaten).size!==privateState.eaten.length||privateState.eaten.some(id=>!preparations.get(id)?.locked||!preparations.get(id)?.people[me]))throw Error('個人の食事確認に対応する確定済み調理がありません。')
 return {shared:publicState,personal:privateState}
}
