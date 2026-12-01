import { describe, expect, it } from 'vitest'
import { findRecipe } from '../src/domain/catalog'
import { finishCooking } from '../src/domain/inventory'
import { defaultState, getSlot, recipeAmounts, saveSlot, type State } from '../src/domain/state'
import { usagePeriods, usageSummary } from '../src/domain/usageInsights'

const today='2026-12-01'
const recipe=findRecipe('natto-rice')!
function fixture():State{
 const base=defaultState()
 const lots=Object.entries(recipeAmounts(recipe.grams,2)).map(([foodId,grams],i)=>({
  id:'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),foodId:foodId as State['lots'][number]['foodId'],
  grams:grams!*2,measured:true,location:'冷蔵' as const,expiry:null,opened:null,source:'purchase' as const,
  purchase:{grams:grams!*2,spent:Math.round(grams!*2),storeId:null},at:'2026-11-30T15:01:00Z',
 }))
 const slot={...getSlot(base,today,'dinner'),recipeId:recipe.id}
 return finishCooking(saveSlot({...base,lots},slot),slot,recipe.id,2,today,'22222222-2222-4222-8222-222222222222','2026-12-01T10:00:00Z',undefined,[],12)
}
describe('usage insights',()=>{
 it('uses Japan dates and compares the same measured preparations with catalog duration',()=>{
  const state=fixture()
  const result=usageSummary(state,today,today)
  expect(result.purchaseCount).toBe(state.lots.length)
  expect(result.knownPurchaseCount).toBe(state.lots.length)
  expect(result.purchaseYen).toBe(state.lots.reduce((sum,lot)=>sum+lot.purchase!.spent!,0))
  expect(result.cooked).toBe(1)
  expect(result.timed).toBe(1)
  expect(result.actualMinutes).toBe(12)
  expect(result.catalogMinutes).toBe(recipe.minutes)
  expect(result.distinct).toBe(1)
  expect(result.costCount).toBe(1)
  expect(result.costServings).toBe(2)
  expect(result.costPerServing).toBeCloseTo(result.purchaseYen!/4)
  expect(usageSummary(state,'2026-11-01','2026-11-30').purchaseCount).toBe(0)
 })
 it('distinguishes unknown from zero and excludes incomplete or ambiguous meal costs',()=>{
  const state=fixture()
  const unknown={...state,lots:state.lots.map((lot,i)=>i===0?{...lot,purchase:{...lot.purchase!,spent:null}}:lot)}
  const result=usageSummary(unknown,today,today)
  expect(result.knownPurchaseCount).toBe(state.lots.length-1)
  expect(result.costCount).toBe(0)
  expect(result.costPerServing).toBeNull()
  const free={...state,lots:state.lots.map(lot=>({...lot,purchase:{...lot.purchase!,spent:0}}))}
  expect(usageSummary(free,today,today).purchaseYen).toBe(0)
  expect(usageSummary(free,today,today).costPerServing).toBe(0)
  const corrected={...state,lots:state.lots.map((lot,i)=>i===0?{...lot,countId:'33333333-3333-4333-8333-333333333333'}:lot)}
  expect(usageSummary(corrected,today,today).costPerServing).toBeNull()
  const empty=usageSummary(defaultState(),today,today)
  expect(empty.purchaseYen).toBeNull()
  expect(empty.actualMinutes).toBeNull()
 })
 it('reports completed weeks and previous calendar month across year boundaries without mutating data',()=>{
  const p=usagePeriods('2027-01-01')
  expect(p.week).toEqual({start:'2026-12-28',end:'2027-01-01'})
  expect(p.previousMonth).toEqual({start:'2026-12-01',end:'2026-12-31'})
  expect(p.completedWeeks).toHaveLength(8)
  expect(p.completedWeeks[0]).toEqual({start:'2026-12-21',end:'2026-12-27'})
  const state=fixture()
  const before=JSON.stringify(state)
  const result=usageSummary(state,today,today)
  expect(result.dishes[0]?.id).toBe(recipe.id)
  expect(result.foods.reduce((sum,row)=>sum+row.grams,0)).toBe(state.slots[0]!.preparation!.uses.reduce((sum,row)=>sum+row.grams,0))
  expect(result.meanRating).toBeNull()
  expect(JSON.stringify(state)).toBe(before)
 })
})
