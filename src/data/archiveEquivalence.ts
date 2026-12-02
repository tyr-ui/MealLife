// Offline audit. Never writes to Firestore or authorizes deletion.
// Compare the same live snapshot and complete immutable generation sequence.
import {validateArchiveCurrent,validateArchiveGeneration,type ArchiveBackup} from './archiveBackup'
import {openSplitBackup} from './archiveSplitBackup'
import {normalizeArchivePair} from './normalizedArchive'
import {openNormalizedBackup,verifyNormalizedBackup,type NormalizedHeader,type NormalizedGeneration} from './normalizedSplitBackup'
import {restoreArchiveSnapshots} from './archiveSnapshot'
import {readArchivePeriod} from './archivePeriod'
import {mergeGenerationMonth} from './generationHistory'
import {readStandaloneNormalizedMonth} from './standaloneNormalizedHistory'
import {comparableMonth} from './normalizedHistory'
import {decodeShared,decodePersonal,type HouseholdMember} from './sharedState'
import type {State} from '../domain/state'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})
type Personal=ReturnType<typeof decodePersonal>
type LegacySource={header:{member:HouseholdMember;index:{generations:ArchiveBackup['index']['generations']};current:ArchiveBackup['current']};loadGeneration:(id:string)=>Promise<ArchiveBackup['generations'][number]>}
type NormalizedSource={header:NormalizedHeader;loadGeneration:(id:string)=>Promise<NormalizedGeneration>}
function addMonths(months:Set<string>,shared:State,personal:Personal){
 for(const row of [...shared.slots,...personal.externalMeals??[],...personal.activityDays??[],...personal.wellness?.weights??[]])months.add(row.date.slice(0,7))
 for(const lot of shared.lots)months.add(jst.format(new Date(lot.at)).slice(0,7))
}
export async function auditArchiveEquivalence(legacy:LegacySource,normalized:NormalizedSource,onMonth?:(done:number,total:number)=>void){
 const h=normalized.header,old=legacy.header,member=h.member
 const current=validateArchiveCurrent(h.current,member)
 if(old.member!==member||!same(old.index.generations,h.generations)||!same(validateArchiveCurrent(old.current,member),current))throw Error('同じ本人・全世代・最新文書のバックアップが必要です。')
 const live={shared:decodeShared(current.shared),personal:decodePersonal(current.personal.json)}
 const months=new Set<string>()
 addMonths(months,live.shared,live.personal)
 const checked=await verifyNormalizedBackup(h,id=>normalized.loadGeneration(id))
 for(const month of checked.recordMonths)months.add(month)
 // Recover old headers as well as removed chunks. A month that was
 // present only in an old active header must not escape the comparison.
 for(const generation of h.generations){
  const oldGeneration=await validateArchiveGeneration(await legacy.loadGeneration(generation.id),member,generation)
  const candidate=await normalized.loadGeneration(generation.id)
  const expected=await normalizeArchivePair(oldGeneration.shared,oldGeneration.personal,member)
  if(!same(expected.shared,candidate.shared)||!same(expected.personal,candidate.personal))throw Error('正規化世代が元履歴と一致しません。')
  const restored=await restoreArchiveSnapshots(oldGeneration.shared,oldGeneration.personal,member)
  addMonths(months,restored.shared,restored.personal)
 }
 const recordMonths=[...months].sort()
 // Compare full monthly content, including linked cross-month lots. Only
 // one generation's file bodies are loaded at a time by the legacy reader.
 for(let i=0;i<recordMonths.length;i++){
  const month=recordMonths[i]!
  const periods=[]
  for(const g of h.generations){
   const row=await legacy.loadGeneration(g.id)
   periods.push(await readArchivePeriod(row.shared.manifest,row.personal.manifest,member,month,async key=>row.shared.parts[key]!,async key=>row.personal.parts[key]!))
  }
  const previous=mergeGenerationMonth(h.generations,periods,live,member,month)
  const independent=await readStandaloneNormalizedMonth(h.generations,current,member,month,g=>normalized.loadGeneration(g.id))
  if(!same(comparableMonth(previous),comparableMonth(independent)))throw Error(month+'の履歴が一致しません。')
  onMonth?.(i+1,recordMonths.length)
 }
 return {matched:true as const,generations:h.generations.length,recordMonths,member,canDeleteSource:false as const}
}
export async function auditArchiveFiles(legacyFiles:readonly File[],normalizedFiles:readonly File[],member:HouseholdMember,onMonth?:(done:number,total:number)=>void){
 const old=await openSplitBackup(legacyFiles,member),candidate=await openNormalizedBackup(normalizedFiles,member)
 return auditArchiveEquivalence(old,candidate,onMonth)
}
