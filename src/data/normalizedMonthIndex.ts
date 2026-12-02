// Compact routing metadata only: no duplicated historical records or live headers.
import {z} from 'zod'
import {generationEntrySchema,parseGenerationIndex,validateGenerationSequence,type Generation,type GenerationIndex} from './generationHistory'
import type {Manifest} from './archiveSnapshot'
import {parseNormalizedManifest,type NormalizedManifest} from './normalizedArchive'
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const entry=z.strictObject({generation:id,cutoff:z.iso.date(),key:z.string().regex(/^(slots|lots|external|activity|weights|eaten)-\d{4}-(0[1-9]|1[0-2])-[1-9]\d*$/),digest,count:z.number().int().positive()})
const body=z.strictObject({version:z.literal(1),scope:z.enum(['shared','personal']),month,latest:id,chainDigest:digest,entries:z.array(entry).max(2000)})
const schema=body.extend({digest})
export type MonthRouteEntry=z.infer<typeof entry>
export type MonthRoute=z.infer<typeof schema>
// Canonical route identity depends on the generation sequence, not the
// storage format of the active lock. Existing <=120 routes keep their hashes.
const longChainSchema=z.strictObject({version:z.literal(2),revision:z.number().int().min(121).max(2147483647),generations:z.array(generationEntrySchema).min(121)})
export type MonthRouteChain=GenerationIndex|z.infer<typeof longChainSchema>
function checkedChain(input:MonthRouteChain):MonthRouteChain{
 if(input.version===1)return parseGenerationIndex(input)
 const chain=longChainSchema.parse(input)
 validateGenerationSequence(chain.generations)
 if(chain.revision!==chain.generations.length)throw Error('月別索引の世代数が一致しません。')
 return chain
}
export function monthRouteChain(generations:Generation[]):MonthRouteChain{
 return checkedChain({version:generations.length<=120?1:2,revision:generations.length,generations})
}
const bytes=(s:string)=>new TextEncoder().encode(s).length
async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('')}
export type RoutingSource={id:string,source:Manifest,normalized:NormalizedManifest}
export function selectMonthEntries(source:RoutingSource,scope:Manifest['scope'],targetMonth:string,requiredLots:ReadonlySet<string>):MonthRouteEntry[]{
 month.parse(targetMonth)
 const normalized=parseNormalizedManifest(JSON.stringify(source.normalized),source.source)
 if(normalized.scope!==scope)throw Error('月別索引の共有範囲が一致しません。')
 return normalized.parts.flatMap((p,i)=>{
  const [kind,year,m]=p.key.split('-')
  const sameMonth=year+'-'+m===targetMonth
  const linked=scope==='shared'&&kind==='lots'&&source.source.parts[i]?.lotIds?.some(lotId=>requiredLots.has(lotId))
  return sameMonth||linked?[{...p,generation:source.id,cutoff:normalized.cutoff}]:[]
 })
}
function checkEntries(route:z.infer<typeof body>,index:MonthRouteChain){
 const positions=new Map(index.generations.map((g,i)=>[g.id,{cutoff:g.cutoff,i}]))
 const seen=new Set<string>()
 let last=-1
 for(const e of route.entries){
  const g=positions.get(e.generation),key=e.generation+'/'+e.key
  const kind=e.key.split('-')[0]!
  const allowed=route.scope==='shared'?['slots','lots']:['external','activity','weights','eaten']
  if(!g||g.cutoff!==e.cutoff||g.i<last||seen.has(key)||!allowed.includes(kind)||(kind!=='lots'&&e.key.slice(kind.length+1,kind.length+8)!==route.month))throw Error('月別索引の参照先が一致しません。')
  seen.add(key);last=g.i
 }
}
export async function makeMonthRoute(index:MonthRouteChain,scope:Manifest['scope'],targetMonth:string,entries:MonthRouteEntry[]){
 const checked=checkedChain(index)
 const value=body.parse({version:1,scope,month:targetMonth,latest:checked.generations.at(-1)!.id,chainDigest:await hash(JSON.stringify(checked)),entries})
 checkEntries(value,checked)
 const result=schema.parse({...value,digest:await hash(JSON.stringify(value))})
 if(bytes(JSON.stringify(result))>750000)throw Error('月別索引の容量上限を超えています。')
 return result
}
export async function readMonthRoute(json:string,index:MonthRouteChain,scope:Manifest['scope'],targetMonth:string){
 if(bytes(json)>750000)throw Error('月別索引の容量上限を超えています。')
 const {digest:expected,...value}=schema.parse(JSON.parse(json))
 const checked=checkedChain(index)
 if(value.scope!==scope||value.month!==targetMonth||value.latest!==checked.generations.at(-1)!.id||value.chainDigest!==await hash(JSON.stringify(checked))||expected!==await hash(JSON.stringify(value)))throw Error('月別索引が欠損または変更されています。')
 checkEntries(value,checked)
 return {...value,digest:expected}
}
