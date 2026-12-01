import { z } from 'zod'
import { verifyArchiveManifest,verifyArchivePart,type Manifest } from './archiveSnapshot'
import { decodePersonal,splitSharedState,type HouseholdMember } from './sharedState'
import { stateSchema,slotSchema,lotSchema,type Lot,type Slot } from '../domain/state'

type FetchPart=(key:string)=>Promise<string>
const monthSchema=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})
const monthOfLot=(lot:Lot)=>jst.format(new Date(lot.at)).slice(0,7)

export async function readArchivePeriod(shared:Manifest,personal:Manifest,me:HouseholdMember,month:string,fetchShared:FetchPart,fetchPersonal:FetchPart){
 monthSchema.parse(month)
 if(shared.cutoff!==personal.cutoff||shared.sourceRevision!==shared.sharedRevision||shared.sharedRevision!==personal.sharedRevision)throw Error('履歴の基準日またはリビジョンが一致しません。')
 const [pub,priv]=await Promise.all([verifyArchiveManifest(shared,'shared'),verifyArchiveManifest(personal,'personal')])
 const base=stateSchema.parse(pub.header.active)
 if(base.members.some(m=>m.nutritionTargets||m.externalMeals||m.activityDays||m.wellness)||base.recipeLinks||base.slots.some(s=>s.preparation?.eatenBy.length))throw Error('共有履歴に個人情報が含まれています。')
 const own=decodePersonal(JSON.stringify(priv.header.active))
 const fetchedShared=new Map<string,unknown[]>(),fetchedPersonal=new Map<string,unknown[]>()
 async function load(entry:Manifest['parts'][number],fetch:FetchPart,cache:Map<string,unknown[]>){
  const existing=cache.get(entry.key)
  if(existing)return existing
  const chunk=await verifyArchivePart(entry,await fetch(entry.key))
  const rows=z.array(z.strictObject({index:z.number().int().nonnegative(),value:z.unknown()})).parse(chunk.records).map(row=>row.value)
  cache.set(entry.key,rows)
  return rows
 }
 const monthParts=(manifest:Manifest,kind:string)=>manifest.parts.filter(p=>p.key.startsWith(kind+'-'+month+'-'))
 async function publicRows<T>(kind:string,parse:(value:unknown)=>T){
  return (await Promise.all(monthParts(shared,kind).map(p=>load(p,fetchShared,fetchedShared)))).flat().map(parse)
 }
 const slots:Slot[]=[...base.slots.filter(s=>s.date.startsWith(month+'-')),...await publicRows('slots',v=>slotSchema.parse(v))]
 if(slots.some(s=>!s.date.startsWith(month+'-')))throw Error('献立の年月が一致しません。')
 const monthLots=await publicRows('lots',v=>lotSchema.parse(v))
 if(monthLots.some(l=>monthOfLot(l)!==month))throw Error('購入記録の年月が一致しません。')
 const required=new Set(slots.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
 const initialLots=[...base.lots,...monthLots]
 const known=new Map(initialLots.map(l=>[l.id,l]))
 if(known.size!==initialLots.length)throw Error('在庫記録が重複しています。')
 for(const id of required){
  if(known.has(id))continue
  const entry=shared.parts.find(p=>p.lotIds?.includes(id))
  if(!entry)throw Error('調理に必要な在庫の索引がありません。')
  for(const raw of await load(entry,fetchShared,fetchedShared)){
   const lot=lotSchema.parse(raw)
   if(known.has(lot.id)||monthOfLot(lot)!==entry.key.slice(5,12))throw Error('在庫記録が重複または年月不一致です。')
   known.set(lot.id,lot)
  }
  if(!known.has(id))throw Error('調理に必要な在庫がありません。')
 }
 const lots=[...known.values()].filter(l=>required.has(l.id)||monthOfLot(l)===month)
 const selected=stateSchema.parse({...base,slots,lots})
 const personalRows=async(kind:string)=>(await Promise.all(monthParts(personal,kind).map(p=>load(p,fetchPersonal,fetchedPersonal)))).flat()
 const [external,activity,weights,eaten]=await Promise.all(['external','activity','weights','eaten'].map(personalRows))
 const preparationIds=new Set(slots.flatMap(s=>s.preparation?.locked&&s.preparation.people[me]?[s.preparation.id]:[]))
 const filtered=decodePersonal(JSON.stringify({...own,
  externalMeals:own.externalMeals||external!.length?[...(own.externalMeals??[]).filter(r=>r.date.startsWith(month+'-')),...external!]:undefined,
  activityDays:own.activityDays||activity!.length?[...(own.activityDays??[]).filter(r=>r.date.startsWith(month+'-')),...activity!]:undefined,
  wellness:own.wellness?{...own.wellness,weights:[...own.wellness.weights.filter(r=>r.date.startsWith(month+'-')),...weights!]}:undefined,
  eaten:[...own.eaten.filter(id=>preparationIds.has(id)),...eaten!],
 }))
 if(weights!.length&&!own.wellness)throw Error('体重記録の設定がありません。')
 if([...(filtered.externalMeals??[]),...(filtered.activityDays??[]),...(filtered.wellness?.weights??[])].some(r=>!r.date.startsWith(month+'-'))||filtered.eaten.some(id=>!preparationIds.has(id))||new Set(filtered.eaten).size!==filtered.eaten.length)throw Error('個人履歴の年月または食事確認が一致しません。')
 // Verify privacy and references again after selecting the period. This is a read-only historical subset.
 if(selected.slots.some(s=>s.preparation?.eatenBy.length))throw Error('共有履歴に個人の食事確認が含まれています。')
 splitSharedState(selected,me)
 return {shared:selected,personal:filtered,reads:{sharedParts:fetchedShared.size,personalParts:fetchedPersonal.size,manifests:2}}
}
