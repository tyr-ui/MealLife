import { describe, expect, it } from 'vitest'
import { findRecipe } from '../src/domain/catalog'
import { expiryForecast } from '../src/domain/inventory'
import { defaultState, getSlot, saveSlot, type State } from '../src/domain/state'
import { addSnackPlans } from '../src/domain/snackPlans'
import { useUpPreview } from '../src/planner/useUpPreview'
import { constraints } from '../src/planner/planner'

const today='2026-12-01'
const id='11111111-1111-4111-8111-111111111111'
function fixture():State{
 return {...defaultState(),lots:[{id,foodId:'rice',grams:1200,measured:true,location:'常温',expiry:{kind:'賞味期限',date:'2026-12-04'},opened:null,source:'manual',at:'2026-12-01T00:00:00Z'}]}
}

describe('use-up meal preview',()=>{
 it('reduces forecast remaining grams with at most three meals and preserves existing plans and stock',()=>{
  const original=fixture()
  const fixed={...getSlot(original,today,'dinner'),recipeId:'natto-rice',fixed:true}
  const state=saveSlot(original,fixed)
  const before=JSON.stringify(state)
  const {state:next,preview}=useUpPreview(state,today,id)
  expect(preview.proposed.length).toBeGreaterThan(0)
  expect(preview.proposed.length).toBeLessThanOrEqual(3)
  expect(preview.after).toBeLessThan(preview.before)
  expect(preview.before-preview.after).toBe(preview.proposed.reduce((sum,row)=>sum+row.used,0))
  expect(expiryForecast(next,today).find(row=>row.lot.id===id)?.left).toBe(preview.after)
  expect(getSlot(next,today,'dinner')).toEqual(fixed)
  expect(next.lots).toEqual(state.lots)
  expect(JSON.stringify(state)).toBe(before)
  for(const row of preview.proposed){
   expect(row.date <= '2026-12-04').toBe(true)
   expect(constraints(next,getSlot(next,row.date,row.meal),findRecipe(row.recipeId)!)).toEqual([])
  }
 })
 it('includes supplemental plans and reports extra ingredients instead of assuming no additional shopping',()=>{
  const state=addSnackPlans(fixture(),'m1','rice',100,[today],today)
  const result=useUpPreview(state,today,id)
  expect(result.preview.before).toBe(1100)
  expect(result.preview.proposed.length).toBeGreaterThan(0)
  expect(result.preview.extra.length).toBeGreaterThan(0)
  expect(result.state.members).toEqual(state.members)
  expect(result.preview.extra.every(row=>row.grams>0)).toBe(true)
 })
 it('can prevent any new shortage of the target food while allowing an explicit relaxed trial',()=>{
  const original=fixture()
  const state={...original,lots:[{...original.lots[0]!,grams:1}]}
  const before=JSON.stringify(state)
  const strict=useUpPreview(state,today,id,today,0)
  expect(strict.preview.proposed).toEqual([])
  expect(strict.preview.after).toBe(1)
  expect(strict.preview.extra).toEqual([])
  const relaxed=useUpPreview(state,today,id,today,Infinity)
  expect(relaxed.preview.proposed.length).toBeGreaterThan(0)
  expect(relaxed.preview.after).toBe(0)
  expect(relaxed.preview.extra.find(row=>row.foodId==='rice')?.grams).toBeGreaterThan(0)
  expect(JSON.stringify(state)).toBe(before)
  const sufficient=useUpPreview(original,today,id,today,0)
  expect(sufficient.preview.proposed.length).toBeGreaterThan(0)
  expect(sufficient.preview.extra.some(row=>row.foodId==='rice')).toBe(false)
 })
 it('rejects expired and unknown lots and respects exclusions and lack of available slots',()=>{
  const state=fixture()
  expect(()=>useUpPreview({...state,lots:[{...state.lots[0]!,expiry:{kind:'消費期限',date:'2026-11-30'}}]},today,id)).toThrow()
  expect(()=>useUpPreview({...state,lots:[{...state.lots[0]!,grams:null,measured:false}]},today,id)).toThrow()
  const restricted={...state,members:state.members.map(m=>({...m,excludedFoods:['rice' as const]}))}
  const result=useUpPreview(restricted,today,id)
  expect(result.preview.proposed).toEqual([])
  expect(result.preview.after).toBe(result.preview.before)
  expect(result.state).toBe(restricted)
 })
})
