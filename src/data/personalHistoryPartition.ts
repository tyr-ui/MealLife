import { stateSchema, type State } from '../domain/state'
import { decodePersonal, joinShared, personalLimit, splitSharedState, type HouseholdMember } from './sharedState'
import { partition, restore, partitionSharedHistory, restoreSharedHistory, archiveCutoff, type ArchiveRetentionDays, type Partition } from './historyPartition'
import { jsonBytes } from './storageCapacity'

type Personal=ReturnType<typeof decodePersonal>
type External=NonNullable<Personal['externalMeals']>[number]
type Activity=NonNullable<Personal['activityDays']>[number]
type Weight=NonNullable<Personal['wellness']>['weights'][number]
type PrivatePartition={
 active:Personal
 external?:Partition<External>
 activity?:Partition<Activity>
 weights?:Partition<Weight>
 eaten:Partition<string>
}
const checked=(personal:Personal)=>decodePersonal(JSON.stringify(personal))

export function restorePersonalHistory(input:PrivatePartition):Personal{
 const {active,external,activity,weights,eaten}=input
 if(Boolean(external)!==(active.externalMeals!==undefined)||
    Boolean(activity)!==(active.activityDays!==undefined)||
    Boolean(weights)!==(active.wellness!==undefined))throw Error('個人履歴の構成が一致しません。')
 return checked({...active,
  externalMeals:external?restore(external):undefined,
  activityDays:activity?restore(activity):undefined,
  wellness:active.wellness&&weights?{...active.wellness,weights:restore(weights)}:undefined,
  eaten:restore(eaten),
 })
}

// Rehearsal from the signed-in user's joined state. No private documents are written.
export function partitionPersonalHistory(state:State,today:string,me:HouseholdMember,days:ArchiveRetentionDays=90){
 const {shared,personal}=splitSharedState(state,me)
 const original=checked(personal)
 const sharedTrial=partitionSharedHistory(state,today,me,days)
 const cutoff=archiveCutoff(today,days)
 const preparations=new Map(shared.slots.flatMap(slot=>slot.preparation?[[slot.preparation.id,slot] as const]:[]))
 const activeIds=new Set(sharedTrial.partitioned.active.slots.flatMap(slot=>slot.preparation?[slot.preparation.id]:[]))
 if(new Set(original.eaten).size!==original.eaten.length||original.eaten.some(id=>{
  const prep=preparations.get(id)?.preparation
  return !prep?.locked||!prep.people[me]
 }))throw Error('食事確認と調理記録の対応を確認してください。')
 const recent=(row:{date:string})=>row.date>=cutoff
 const month=(row:{date:string})=>row.date.slice(0,7)
 const external=original.externalMeals&&partition(original.externalMeals,recent,month)
 const activity=original.activityDays&&partition(original.activityDays,recent,month)
 // Preserve the most recent historical weight even if there is no recent measurement.
 const latest=original.wellness?.weights.filter(row=>row.date<=today).reduce<string|undefined>((date,row)=>!date||row.date>date?row.date:date,undefined)
 const weights=original.wellness&&partition(original.wellness.weights,row=>recent(row)||row.date===latest,month)
 const eaten=partition(original.eaten,id=>activeIds.has(id),id=>preparations.get(id)!.date.slice(0,7))
 const active=checked({...original,externalMeals:external?.active,activityDays:activity?.active,
  wellness:original.wellness&&weights?{...original.wellness,weights:weights.active}:undefined,eaten:eaten.active})
 const partitioned={active,external,activity,weights,eaten}
 const recovered=restorePersonalHistory(partitioned)
 if(JSON.stringify(recovered)!==JSON.stringify(original))throw Error('復元した個人履歴が元の記録と一致しません。')
 const originalJoined=stateSchema.parse(joinShared(shared,original,me))
 const restoredJoined=stateSchema.parse(joinShared(restoreSharedHistory(sharedTrial.partitioned),recovered,me))
 if(JSON.stringify(restoredJoined)!==JSON.stringify(originalJoined))throw Error('共有履歴との再結合結果が一致しません。')
 const activeShared=sharedTrial.partitioned.active
 stateSchema.parse(joinShared(activeShared,active,me))
 const chunks=[...(external?.archived??[]),...(activity?.archived??[]),...(weights?.archived??[]),...eaten.archived]
 return {partitioned,report:{cutoff,originalBytes:jsonBytes(original),activeBytes:jsonBytes(active),limit:personalLimit,
  archivedExternal:(external?.count??0)-(external?.active.length??0),
  archivedActivity:(activity?.count??0)-(activity?.active.length??0),
  archivedWeights:(weights?.count??0)-(weights?.active.length??0),
  archivedEaten:eaten.count-eaten.active.length,
  chunks:chunks.length,largestChunk:Math.max(0,...chunks.map(jsonBytes)),
 }}
}
