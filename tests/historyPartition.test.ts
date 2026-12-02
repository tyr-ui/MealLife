import { describe, expect, it } from 'vitest'
import { findRecipe } from '../src/domain/catalog'
import { finishCooking } from '../src/domain/inventory'
import { defaultState, getSlot, recipeAmounts, saveSlot, stateSchema, type Lot, type State } from '../src/domain/state'
import { partitionSharedHistory, restoreSharedHistory } from '../src/data/historyPartition'
import { partitionPersonalHistory, restorePersonalHistory } from '../src/data/personalHistoryPartition'
import { splitSharedState, decodePersonal } from '../src/data/sharedState'
import { jsonBytes } from '../src/data/storageCapacity'
import { chooseArchiveRetention,assertArchiveHeadroom } from '../src/data/archiveCapacity'
import { archiveCutoff,retentionForCutoff } from '../src/data/historyPartition'
import { encodeShared } from '../src/data/sharedState'

const today='2026-12-01'
const uuid=(i:number)=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0')
function lot(i:number,grams:number|null,date='2026-05-01'):Lot{
 return {id:uuid(i),foodId:'rice',grams,measured:grams!==null,location:'常温',expiry:null,opened:null,source:'manual',at:date+'T00:00:00Z'}
}
function cooked(state:State,date:string,base:number,locked:boolean){
 const recipe=findRecipe('natto-rice')!
 const lots=Object.entries(recipeAmounts(recipe.grams,2)).map(([foodId,grams],i)=>({...lot(base+i,grams!,date),foodId:foodId as Lot['foodId']}))
 const slot={...getSlot(state,date,'dinner'),recipeId:recipe.id}
 const result=finishCooking(saveSlot({...state,lots:[...state.lots,...lots]},slot),slot,recipe.id,2,date,uuid(base+50),date+'T10:00:00Z')
 const recorded=getSlot(result,date,'dinner')
 return saveSlot(result,{...recorded,preparation:{...recorded.preparation!,locked,eatenBy:locked?['m1']:[]}})
}
describe('shared history partition rehearsal',()=>{
 it('keeps active inventory, recent meals and unlocked cooking references and restores all history in original order',()=>{
  let state=cooked(defaultState(),'2026-05-01',100,true)
  state=cooked(state,'2026-06-01',200,false)
  const recent={...getSlot(state,'2026-11-30','dinner'),recipeId:'natto-rice'}
  state=saveSlot({...state,lots:[...state.lots,lot(1,20),lot(2,null),lot(3,0,'2026-11-30')]},recent)
  state.members[0]!.wellness={goal:'maintain',weights:[{date:today,kg:60}]}
  const before=JSON.stringify(state)
  const {partitioned,report}=partitionSharedHistory(state,today,'m1')
  expect(report.archivedSlots).toBe(1)
  expect(report.archivedLots).toBeGreaterThan(0)
  expect(report.activeBytes).toBeLessThan(report.originalBytes)
  expect(partitioned.active.slots.map(s=>s.date)).toEqual(['2026-06-01','2026-11-30'])
  expect(partitioned.active.lots).toEqual(expect.arrayContaining(state.lots.filter(l=>[uuid(1),uuid(2),uuid(3)].includes(l.id))))
  expect(stateSchema.safeParse(partitioned.active).success).toBe(true)
  expect(restoreSharedHistory(partitioned)).toEqual(stateSchema.parse(splitSharedState(state,'m1').shared))
  expect(JSON.stringify(partitioned)).not.toContain('wellness')
  expect(partitioned.slots.archived[0]?.records[0]?.value.preparation?.eatenBy).toEqual([])
  expect(JSON.stringify(state)).toBe(before)
 })
 it('retains the newest known price source for each store and food even when stock is empty',()=>{
  const state=defaultState()
  const storeId=uuid(900)
  state.stores=[{id:storeId,name:'架空店舗',channel:'store',minimum:0,deliveryFee:0,freeDeliveryAt:null,serviceFee:0,extraMembership:0,transport:0,minutes:0,deliveryConfirmed:false,coupon:null,pointsUsed:0,earnRate:0}]
  state.lots=[{...lot(1,0),source:'purchase',purchase:{grams:100,spent:100,storeId}},{...lot(2,0,'2026-06-01'),source:'purchase',purchase:{grams:100,spent:110,storeId}}]
  const result=partitionSharedHistory(state,today,'m1')
  expect(result.partitioned.active.lots.map(l=>l.id)).toEqual([uuid(2)])
  expect(result.report.archivedLots).toBe(1)
 })
 it('splits a large month within the byte budget and rejects missing or duplicate records',()=>{
  const state={...defaultState(),lots:Array.from({length:3000},(_,i)=>lot(i+1,0))}
  const {partitioned,report}=partitionSharedHistory(state,today,'m1')
  expect(report.archivedLots).toBe(3000)
  expect(report.chunks).toBeGreaterThan(1)
  expect(partitioned.lots.archived.every(chunk=>jsonBytes(chunk)<=500000)).toBe(true)
  expect(restoreSharedHistory(partitioned).lots).toEqual(state.lots)
  expect(()=>restoreSharedHistory({...partitioned,lots:{...partitioned.lots,archived:partitioned.lots.archived.slice(1)}})).toThrow()
  const chunks=structuredClone(partitioned.lots.archived)
  chunks[0]!.records[1]!.index=chunks[0]!.records[0]!.index
  expect(()=>restoreSharedHistory({...partitioned,lots:{...partitioned.lots,archived:chunks}})).toThrow()
 })
})

describe('personal history partition rehearsal',()=>{
 it('retains own current targets and latest weight, restores archived meal IDs and excludes the partner',()=>{
  let state=cooked(defaultState(),'2026-05-01',100,true)
  state=cooked(state,'2026-11-30',200,true)
  const member=state.members[0]!
  member.nutritionTargets={kcal:{kind:'min',min:1800}}
  member.wellness={goal:'maintain',weights:[{date:'2026-05-01',kg:60},{date:'2026-07-01',kg:61}]}
  member.activityDays=[{date:today,kind:'usual',extraKcal:0},{date:'2026-05-01',kind:'training',extraKcal:200}]
  member.externalMeals=[{id:uuid(800),date:'2026-05-01',title:'架空の食事',kind:'restaurant',accuracy:'estimate',amounts:{kcal:500}}]
  state.members[1]!.externalMeals=[{id:uuid(801),date:today,title:'相手の非公開記録',kind:'other',accuracy:'estimate',amounts:{}}]
  const before=JSON.stringify(state)
  const {partitioned,report}=partitionPersonalHistory(state,today,'m1')
  expect(report.archivedEaten).toBe(1)
  expect(report.archivedExternal).toBe(1)
  expect(report.archivedActivity).toBe(1)
  expect(report.archivedWeights).toBe(1)
  expect(partitioned.active.wellness?.weights).toEqual([{date:'2026-07-01',kg:61}])
  expect(partitioned.active.targets).toEqual(member.nutritionTargets)
  expect(partitioned.active.eaten).toEqual([uuid(250)])
  expect(restorePersonalHistory(partitioned)).toEqual(decodePersonal(JSON.stringify(splitSharedState(state,'m1').personal)))
  expect(JSON.stringify(partitioned)).not.toContain('相手の非公開記録')
  expect(JSON.stringify(partitionSharedHistory(state,today,'m1').partitioned)).not.toContain('架空の食事')
  expect(JSON.stringify(state)).toBe(before)
 })
 it('preserves optional histories and rejects incomplete archive sets',()=>{
  const empty=partitionPersonalHistory(defaultState(),today,'m1').partitioned
  expect(restorePersonalHistory(empty)).toEqual({eaten:[]})
  const state=defaultState()
  state.members[0]!.activityDays=[{date:'2026-05-01',kind:'usual',extraKcal:0}]
  const {partitioned}=partitionPersonalHistory(state,today,'m1')
  expect(()=>restorePersonalHistory({...partitioned,activity:{...partitioned.activity!,archived:[]}})).toThrow()
 })
})

it('容量に余裕がない場合は短い保持期間を選び、元データを失わない',()=>{
 const state=defaultState()
 state.members[0]!.externalMeals=Array.from({length:330},(_,i)=>({id:uuid(i+1000),date:i<250?'2026-10-01':'2026-11-25',title:'架空の食事',kind:'restaurant' as const,accuracy:'estimate' as const,amounts:{kcal:500}}))
 const before=JSON.stringify(state)
 const choice=chooseArchiveRetention(state,today,'m1')
 expect(choice.days).toBe(60)
 expect(choice.rejected.map(x=>x.days)).toEqual([90])
 const partition=partitionPersonalHistory(state,today,'m1',60).partitioned
 expect(partition.active.externalMeals).toHaveLength(80)
 expect(restorePersonalHistory(partition).externalMeals).toEqual(state.members[0]!.externalMeals)
 expect(JSON.stringify(state)).toBe(before)
 expect(retentionForCutoff(today,archiveCutoff(today,30))).toBe(30)
 expect(()=>retentionForCutoff(today,'2026-11-30')).toThrow()
})
it('短い期間でも減らせない本人記録は容量不足として停止する',()=>{
 const state=defaultState()
 state.members[0]!.externalMeals=Array.from({length:330},(_,i)=>({id:uuid(i+1000),date:today,title:'架空の食事',kind:'restaurant' as const,accuracy:'estimate' as const,amounts:{kcal:500}}))
 expect(chooseArchiveRetention(state,today,'m1').days).toBeNull()
 expect(chooseArchiveRetention(state,today,'m2').days).toBe(90)
 const split=splitSharedState(state,'m1')
 expect(()=>assertArchiveHeadroom({revision:1,...encodeShared(split.shared,'m1')},JSON.stringify(split.personal))).toThrow('外食記録件数')
})
