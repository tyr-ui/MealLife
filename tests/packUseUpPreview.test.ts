import { describe, expect, it } from 'vitest'
import { defaultState, getSlot, saveSlot, type State } from '../src/domain/state'
import { shoppingList } from '../src/domain/inventory'
import { addSnackPlans } from '../src/domain/snackPlans'
import { packSurpluses, packUseUpPreview } from '../src/planner/packUseUpPreview'

const today='2026-12-01'
const week='2026-11-30'
function fixture():State{
 const base=defaultState()
 return {...addSnackPlans(base,'m1','rice',100,[today],today),settings:{...base.settings,packs:{rice:500}}}
}
describe('purchase surplus preview',()=>{
 it('never records hypothetical stock or increases selected pack quantity',()=>{
  const state=fixture()
  const before=JSON.stringify(state)
  const item=packSurpluses(shoppingList(state,week,today)).find(row=>row.foodId==='rice')!
  expect(item.needed).toBe(100)
  expect(item.grams).toBe(500)
  const result=packUseUpPreview(state,today,'rice','2026-12-06')
  expect(result.preview.before).toBe(400)
  expect(result.preview.proposed.length).toBeGreaterThan(0)
  expect(result.preview.after).toBeLessThan(400)
  expect(shoppingList(result.state,week,today).find(row=>row.foodId==='rice')!.grams).toBe(500)
  expect(result.state.lots).toEqual(state.lots)
  expect(result.state.members).toEqual(state.members)
  expect(JSON.stringify(state)).toBe(before)
 })
 it('preserves existing meals and rejects deadlines outside the current week',()=>{
  const original=fixture()
  const slot={...getSlot(original,today,'dinner'),recipeId:'natto-rice',fixed:true}
  const state=saveSlot(original,slot)
  const result=packUseUpPreview(state,today,'rice','2026-12-06')
  expect(getSlot(result.state,today,'dinner')).toEqual(slot)
  expect(()=>packUseUpPreview(state,today,'rice','2026-12-07')).toThrow()
  expect(()=>packUseUpPreview(state,today,'rice','2026-11-30')).toThrow()
 })
 it('excludes uncertain stock and refuses assumptions that cannot cover existing needs',()=>{
  const state=fixture()
  const unknown={...state,lots:[{id:'11111111-1111-4111-8111-111111111111',foodId:'rice' as const,grams:null,measured:false,location:'常温' as const,expiry:null,opened:null,source:'manual' as const,at:'2026-12-01T00:00:00Z'}]}
  expect(packSurpluses(shoppingList(unknown,week,today))).toEqual([])
  const future=addSnackPlans(defaultState(),'m1','rice',100,['2026-12-05'],today)
  expect(()=>packUseUpPreview({...future,settings:state.settings},today,'rice',today)).toThrow()
 })
})
