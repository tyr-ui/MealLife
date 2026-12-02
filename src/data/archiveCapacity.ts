import { archiveRetentionDays,archiveCutoff,partitionSharedHistory,type ArchiveRetentionDays } from './historyPartition'
import { partitionPersonalHistory } from './personalHistoryPartition'
import { decodePersonal,decodeShared,encodeShared,personalLimit,sharedLimit,memberLimit,sharedDocumentSchema, type HouseholdMember } from './sharedState'
import { type State } from '../domain/state'

const bytes=(s:string)=>new TextEncoder().encode(s).length
// Conservative headroom for ordinary growth; never delete retained records.
export const archiveHeadroomRatio=0.8
export function assertArchiveHeadroom(shared:unknown,personalJson:string){
 const envelope=sharedDocumentSchema.parse(shared)
 const own=decodePersonal(personalJson)
 const state=decodeShared(envelope)
 const entries=[
  ['共有献立・在庫',bytes(envelope.json),sharedLimit],
  ['メンバー1の共有設定',bytes(envelope.m1),memberLimit],
  ['メンバー2の共有設定',bytes(envelope.m2??''),memberLimit],
  ['本人の個人記録',bytes(personalJson),personalLimit],
  ['献立件数',state.slots.length,30000],
  ['在庫件数',state.lots.length,20000],
  ['外食記録件数',own.externalMeals?.length??0,365],
  ['活動記録件数',own.activityDays?.length??0,365],
  ['体重記録件数',own.wellness?.weights.length??0,365],
  ['食事確認件数',own.eaten.length,3500],
 ] as const
 const full=entries.filter(([,used,limit])=>used>Math.floor(limit*archiveHeadroomRatio))
 if(full.length)throw Error('移行後の空き容量が不足しています: '+full.map(([name])=>name).join('、')+'。保持期間を短くするか、残る記録を確認してください。')
}
// Each member checks their own data only. Both must agree to a single cutoff;
// the larger window is preferred, and a failure never falls back to deletion.
export function chooseArchiveRetention(state:State,today:string,me:HouseholdMember,previousCutoff?:string){
 const rejected:{days:ArchiveRetentionDays;reason:string}[]=[]
 for(const days of archiveRetentionDays){
  const cutoff=archiveCutoff(today,days)
  if(previousCutoff&&cutoff<=previousCutoff)continue
  try{
   const shared=partitionSharedHistory(state,today,me,days)
   const own=partitionPersonalHistory(state,today,me,days)
   const common=shared.partitioned.active
   const payload=encodeShared(common,me)
   // In this local check both shared member settings are available, not
   // the other member's private record. Check the actual two envelopes.
   assertArchiveHeadroom({revision:1,...payload,m2:JSON.stringify(common.members[1])},JSON.stringify(own.partitioned.active))
   return {days,cutoff,rejected}
  }catch(err){rejected.push({days,reason:err instanceof Error?err.message:'容量確認に失敗しました。'})}
 }
 return {days:null,cutoff:null,rejected}
}
