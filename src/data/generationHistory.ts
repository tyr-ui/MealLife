import { z } from 'zod'
import { decodePersonal,splitSharedState,type HouseholdMember } from './sharedState'
import { stateSchema,type State,type Slot,type Lot } from '../domain/state'

export const generationEntrySchema=z.strictObject({id:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),cutoff:z.iso.date()})
const generationSchema=z.array(generationEntrySchema).min(1).max(120)
export type Generation=z.infer<typeof generationSchema>[number]
type Personal=ReturnType<typeof decodePersonal>
type Period={shared:State;personal:Personal}
const monthSchema=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})
const lotMonth=(lot:Lot)=>jst.format(new Date(lot.at)).slice(0,7)
const slotKey=(slot:Slot)=>slot.date+'/'+slot.meal
export function validateGenerationSequence(input:Generation[]){
 const rows=z.array(generationEntrySchema).min(1).parse(input)
 if(new Set(rows.map(r=>r.id)).size!==rows.length||rows.some((r,i)=>i>0&&r.cutoff<=rows[i-1]!.cutoff))throw Error('履歴世代の順序またはIDが無効です。')
 return rows
}
export function validateGenerations(input:Generation[]){return validateGenerationSequence(generationSchema.parse(input))}
export function mergeGenerationMonth(input:Generation[],periods:Period[],current:Period,me:HouseholdMember,month:string){
 const chain=validateGenerationSequence(input)
 monthSchema.parse(month)
 if(periods.length!==chain.length)throw Error('履歴世代が不足しています。')
 const slots=new Map<string,Slot>(),lots=new Map<string,Lot>()
 const external=new Map<string,NonNullable<Personal['externalMeals']>[number]>()
 const activity=new Map<string,NonNullable<Personal['activityDays']>[number]>()
 const weights=new Map<string,NonNullable<Personal['wellness']>['weights'][number]>()
 const eaten=new Set<string>()
 // Only archived records are authoritative. Active snapshots may have
 // since been changed or removed, so do not resurrect them.
 for(let i=0;i<chain.length;i++){
  const period=periods[i]!,cutoff=chain[i]!.cutoff
  for(const slot of period.shared.slots){
   if(slot.date>=cutoff||slot.preparation&&!slot.preparation.locked)continue
   if(slots.has(slotKey(slot)))throw Error('確定履歴の献立が重複しています。')
   slots.set(slotKey(slot),slot)
   if(slot.preparation&&period.personal.eaten.includes(slot.preparation.id))eaten.add(slot.preparation.id)
  }
  // Lots may be retained for references or price history. Keep newest known
  // version, then prefer current data for still-active lots.
  for(const lot of period.shared.lots)lots.set(lot.id,lot)
  for(const row of period.personal.externalMeals??[]){
   if(row.date>=cutoff)continue
   if(external.has(row.id))throw Error('個人食事履歴が重複しています。')
   external.set(row.id,row)
  }
  for(const row of period.personal.activityDays??[]){
   if(row.date>=cutoff)continue
   if(activity.has(row.date))throw Error('活動履歴が重複しています。')
   activity.set(row.date,row)
  }
  // Latest historical weight may remain in the active window for several
  // generations. Date-keyed replacement is required, not append.
  for(const row of period.personal.wellness?.weights??[])if(row.date<cutoff)weights.set(row.date,row)
 }
 for(const slot of current.shared.slots.filter(s=>s.date.startsWith(month+'-'))){
  if(slots.has(slotKey(slot)))throw Error('現行と確定履歴の献立が重複しています。')
  slots.set(slotKey(slot),slot)
  if(slot.preparation&&current.personal.eaten.includes(slot.preparation.id))eaten.add(slot.preparation.id)
 }
 for(const lot of current.shared.lots)lots.set(lot.id,lot)
 for(const row of current.personal.externalMeals??[])if(row.date.startsWith(month+'-')){
  if(external.has(row.id))throw Error('現行と確定履歴の個人食事が重複しています。')
  external.set(row.id,row)
 }
 for(const row of current.personal.activityDays??[])if(row.date.startsWith(month+'-')){
  if(activity.has(row.date))throw Error('現行と確定履歴の活動が重複しています。')
  activity.set(row.date,row)
 }
 for(const row of current.personal.wellness?.weights??[])if(row.date.startsWith(month+'-'))weights.set(row.date,row)
 const selectedSlots=[...slots.values()].filter(s=>s.date.startsWith(month+'-')).sort((a,b)=>slotKey(a).localeCompare(slotKey(b)))
 const referenced=new Set(selectedSlots.flatMap(s=>s.preparation?.uses.map(u=>u.lotId)??[]))
 const shared=stateSchema.parse({...current.shared,slots:selectedSlots,lots:[...lots.values()].filter(l=>referenced.has(l.id)||lotMonth(l)===month)})
 const validIds=new Set(shared.slots.flatMap(s=>s.preparation?.locked&&s.preparation.people[me]?[s.preparation.id]:[]))
 const personal=decodePersonal(JSON.stringify({...current.personal,
  externalMeals:current.personal.externalMeals||external.size?[...external.values()].filter(r=>r.date.startsWith(month+'-')):undefined,
  activityDays:current.personal.activityDays||activity.size?[...activity.values()].filter(r=>r.date.startsWith(month+'-')):undefined,
  wellness:current.personal.wellness?{...current.personal.wellness,weights:[...weights.values()].filter(r=>r.date.startsWith(month+'-')).sort((a,b)=>a.date.localeCompare(b.date))}:undefined,
  eaten:[...eaten].filter(id=>validIds.has(id)),
 }))
 if(weights.size&&!current.personal.wellness)throw Error('体重履歴の設定がありません。')
 if(shared.members.some(m=>m.nutritionTargets||m.externalMeals||m.activityDays||m.wellness)||shared.recipeLinks||shared.slots.some(s=>s.preparation?.eatenBy.length))throw Error('共有履歴に個人情報が含まれています。')
 splitSharedState(shared,me)
 return {shared,personal}
}

const indexSchema=z.strictObject({version:z.literal(1),revision:z.number().int().min(1).max(120),generations:generationSchema})
export type GenerationIndex=z.infer<typeof indexSchema>
export function parseGenerationIndex(value:unknown):GenerationIndex{
 const index=indexSchema.parse(value)
 validateGenerations(index.generations)
 if(index.revision!==index.generations.length)throw Error('履歴索引の世代数が一致しません。')
 return index
}
export function appendGeneration(previous:GenerationIndex|undefined,next:Generation):GenerationIndex{
 const generations=previous?parseGenerationIndex(previous).generations:[]
 return parseGenerationIndex({version:1,revision:generations.length+1,generations:[...generations,next]})
}
export function activeGenerationIndex(value:unknown):GenerationIndex{
 const lock=z.object({mode:z.literal('daily'),trial:z.string(),cutoff:z.iso.date(),index:indexSchema}).parse(value)
 const index=parseGenerationIndex(lock.index)
 const latest=index.generations.at(-1)!
 if(latest.id!==lock.trial||latest.cutoff!==lock.cutoff)throw Error('現行の履歴世代が一致しません。')
 return index
}
