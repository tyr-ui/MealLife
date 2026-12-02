import { addDays } from '../domain/dates'
import { z } from 'zod'
import { stateSchema, type Lot, type Slot, type State } from '../domain/state'
import { splitSharedState, sharedLimit, type HouseholdMember } from './sharedState'
import { jsonBytes } from './storageCapacity'

const maxChunkBytes = 500_000
const jstDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})
type Indexed<T> = { index:number; value:T }
type Chunk<T> = { month:string; part:number; records:Indexed<T>[] }
export type Partition<T> = { active:T[]; archived:Chunk<T>[]; count:number }

export function partition<T>(rows:T[], keep:(row:T)=>boolean, monthOf:(row:T)=>string):Partition<T>{
 const active:T[]=[]
 const groups=new Map<string,Indexed<T>[]>()
 rows.forEach((value,index)=>{
  if(keep(value)){active.push(value);return}
  const month=monthOf(value)
  const group=groups.get(month)??[]
  group.push({index,value})
  groups.set(month,group)
 })
 const archived:Chunk<T>[]=[]
 for(const [month,records] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
  let chunk:Chunk<T>={month,part:1,records:[]}
  let size=jsonBytes(chunk)
  for(const record of records){
   const bytes=jsonBytes(record)
   // Reserve room for the comma and changing part number; verify exact size below.
   if(size+bytes+1>maxChunkBytes&&chunk.records.length){
    archived.push(chunk)
    chunk={month,part:chunk.part+1,records:[]}
    size=jsonBytes(chunk)
   }
   if(size+bytes+1>maxChunkBytes)throw Error('単一の履歴が試算用文書の容量を超えています。')
   size+=bytes+1
   chunk.records.push(record)
  }
  if(chunk.records.length)archived.push(chunk)
 }
 if(archived.some(chunk=>jsonBytes(chunk)>maxChunkBytes))throw Error('分割後の文書容量が上限を超えています。')
 return {active,archived,count:rows.length}
}

export function restore<T>(part:Partition<T>):T[]{
 if(part.active.length+part.archived.reduce((n,chunk)=>n+chunk.records.length,0)!==part.count)throw Error('履歴件数が一致しません。')
 const rows=new Map<number,T>()
 for(const chunk of part.archived){
  for(const {index,value} of chunk.records){
   if(!Number.isInteger(index)||index<0||index>=part.count||rows.has(index))throw Error('履歴の位置が重複または範囲外です。')
   rows.set(index,value)
  }
 }
 let next=0
 return Array.from({length:part.count},(_,i)=>rows.has(i)?rows.get(i)!:part.active[next++]!)
}

function latestPriceLots(lots:Lot[],today:string){
 const seen=new Set<string>(), keep=new Set<string>()
 for(const lot of [...lots].sort((a,b)=>b.at.localeCompare(a.at))){
  const p=lot.purchase
  if(!p?.storeId||p.spent===null||jstDate.format(new Date(lot.at))>today)continue
  const key=p.storeId+':'+lot.foodId
  if(seen.has(key))continue
  seen.add(key);keep.add(lot.id)
 }
 return keep
}

export const archiveRetentionDays=[90,60,30] as const
export type ArchiveRetentionDays=typeof archiveRetentionDays[number]
export function archiveCutoff(today:string,days:ArchiveRetentionDays=90){
 z.iso.date().parse(today)
 if(!archiveRetentionDays.includes(days))throw Error('保持期間は30・60・90日のいずれかです。')
 return addDays(today,-days)
}
export function retentionForCutoff(today:string,cutoff:string){
 const days=archiveRetentionDays.find(days=>archiveCutoff(today,days)===cutoff)
 if(days===undefined)throw Error('繰越の承認基準日が一致しません。')
 return days
}

// Rehearsal only: no live data writes and no removal of history.
export function partitionSharedHistory(state:State,today:string,me:HouseholdMember,days:ArchiveRetentionDays=90){
 const {shared}=splitSharedState(state,me)
 const original=stateSchema.parse(shared)
 const cutoff=archiveCutoff(today,days)
 const slots=partition(original.slots,slot=>slot.date>=cutoff||Boolean(slot.preparation&&!slot.preparation.locked),slot=>slot.date.slice(0,7))
 const linked=new Set(slots.active.flatMap(slot=>slot.preparation?.uses.map(use=>use.lotId)??[]))
 const priceLots=latestPriceLots(original.lots,today)
 const lots=partition(original.lots,lot=>lot.grams!==0||linked.has(lot.id)||priceLots.has(lot.id)||jstDate.format(new Date(lot.at))>=cutoff,lot=>jstDate.format(new Date(lot.at)).slice(0,7))
 const active=stateSchema.parse({...original,slots:slots.active,lots:lots.active})
 const partitioned={active,slots,lots}
 const recovered=restoreSharedHistory(partitioned)
 if(JSON.stringify(recovered)!==JSON.stringify(original))throw Error('復元した履歴が元の記録と一致しません。')
 const planBytes=(value:State)=>jsonBytes({...value,members:undefined})
 const chunks=[...slots.archived,...lots.archived]
 return {partitioned,report:{
  cutoff,originalBytes:planBytes(original),activeBytes:planBytes(active),limit:sharedLimit,
  archivedSlots:slots.count-slots.active.length,archivedLots:lots.count-lots.active.length,
  chunks:chunks.length,largestChunk:Math.max(0,...chunks.map(jsonBytes)),
  months:[...new Set(chunks.map(chunk=>chunk.month))].sort(),
 }}
}

export function restoreSharedHistory(input:{active:State;slots:Partition<Slot>;lots:Partition<Lot>}){
 return stateSchema.parse({...input.active,slots:restore(input.slots),lots:restore(input.lots)})
}
