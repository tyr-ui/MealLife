import { describe, expect, it } from 'vitest'
import { combineMenu, findRecipe } from '../src/domain/catalog'
import { defaultState, getSlot, saveSlot, type Slot, type State } from '../src/domain/state'
import { finishCooking, undoCooking } from '../src/domain/inventory'
import { cookingTimeEvidence, estimatedCookingTime, validCookingMinutes } from '../src/planner/cookingTime'
import { constraints } from '../src/planner/planner'

const today='2026-12-01'
const recipe=findRecipe('natto-rice')!
function sample():State{
 const base=defaultState()
 const slots:Slot[]=[12,12,480].map((actualMinutes,i)=>({
  ...getSlot(base,'2026-11-2'+(i+1),'dinner'),recipeId:recipe.id,
  preparation:{id:'fixture-'+i,at:'2026-11-21T10:00:00Z',uses:[],people:{m1:1,m2:1},eatenBy:[],actualMinutes},
 }))
 return {...base,slots}
}
describe('actual cooking time',()=>{
 it('accepts optional integer minutes only and applies bounded median estimates after three comparable records',()=>{
  for(const value of [undefined,1,480])expect(validCookingMinutes(value)).toBe(true)
  for(const value of [0,481,1.5,Infinity,NaN])expect(validCookingMinutes(value)).toBe(false)
  const state=sample(),slot=getSlot(state,today,'dinner')
  const evidence=cookingTimeEvidence(state,today)
  expect(estimatedCookingTime(recipe,slot,2,evidence,true)).toEqual({minutes:9,count:3})
  expect(estimatedCookingTime(recipe,slot,2,evidence,false).minutes).toBe(6)
  expect(estimatedCookingTime(recipe,slot,1,evidence,true).minutes).toBe(6)
  expect(estimatedCookingTime(recipe,slot,2,cookingTimeEvidence({...state,slots:state.slots.slice(0,2)},today),true)).toEqual({minutes:6,count:2})
  expect(estimatedCookingTime(combineMenu(recipe,['plain-rice']),{...slot,componentIds:['plain-rice']},2,evidence,true).count).toBe(0)
 })
 it('excludes today, old records, guests and unmeasured durations without weakening constraints',()=>{
  const state=sample(),first=state.slots[0]!
  const next={...state,slots:[...state.slots,{...first,date:today},{...first,date:'2026-09-01'},{...first,date:'2026-11-26',guests:1},{...first,date:'2026-11-27',preparation:{...first.preparation!,actualMinutes:undefined}}]}
  expect(cookingTimeEvidence(next,today).count).toBe(3)
  const restricted={...next,settings:{...next.settings,weekdayMinutes:5,adaptiveCookingTime:true}}
  expect(constraints(restricted,getSlot(restricted,today,'dinner'),recipe)).not.toHaveLength(0)
 })
 it('stores elapsed time atomically with inventory and removes it on cooking cancellation',()=>{
  const base=defaultState()
  const state=saveSlot({...base,lots:Object.entries(recipe.grams).map(([foodId,grams],i)=>({
   id:'lot-'+i,foodId:foodId as State['lots'][number]['foodId'],grams:grams!*2,measured:true,location:'冷蔵' as const,expiry:null,opened:null,source:'manual' as const,at:'2026-12-01T00:00:00Z'
  }))},{...getSlot(base,today,'dinner'),recipeId:recipe.id})
  const slot=getSlot(state,today,'dinner')
  const finish=(minutes?:number)=>finishCooking(state,slot,recipe.id,2,today,'cook','2026-12-01T10:00:00Z',undefined,[],minutes)
  expect(()=>finish(0)).toThrow()
  const done=finish(15)
  expect(getSlot(done,today,'dinner').preparation?.actualMinutes).toBe(15)
  expect(done.lots.every(lot=>lot.grams===0)).toBe(true)
  expect(getSlot(finish(),today,'dinner').preparation?.actualMinutes).toBeUndefined()
  const undone=undoCooking(done,getSlot(done,today,'dinner'),'cook')
  expect(getSlot(undone,today,'dinner').preparation).toBeNull()
  expect(undone.lots).toEqual(state.lots)
 })
})
