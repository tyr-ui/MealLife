import { describe, expect, it } from 'vitest'
import { findRecipe } from '../src/domain/catalog'
import { finishCooking } from '../src/domain/inventory'
import { defaultState, getSlot, recipeAmounts, saveSlot, stateSchema, type Lot, type State } from '../src/domain/state'
import { partitionSharedHistory, restoreSharedHistory } from '../src/data/historyPartition'
import { splitSharedState } from '../src/data/sharedState'
import { jsonBytes } from '../src/data/storageCapacity'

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
