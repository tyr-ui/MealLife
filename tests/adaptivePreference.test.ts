import { describe, expect, it } from 'vitest'
import { findRecipe } from '../src/domain/catalog'
import { defaultState, getSlot, type State, type Slot } from '../src/domain/state'
import { learnedPreference, preferenceEvidence } from '../src/planner/adaptivePreference'
import { availableRecipes } from '../src/planner/planner'

const today='2026-12-01'
const candidate=findRecipe('chicken-enoki-steam')!
const ids=['chicken-steam-ginger','chicken-breast-vinegar','pork-ginger']
function sample(rating:number):State {
 const base=defaultState()
 const slots:Slot[]=ids.map((recipeId,i)=>({
  ...getSlot(base,'2026-11-2'+(i+1),'dinner'),recipeId,
  preparation:{id:'fixture-'+i,at:'2026-11-21T10:00:00Z',uses:[],people:{m1:1,m2:1},eatenBy:[]},
 }))
 return {...base,slots,settings:{...base.settings,adaptivePreference:true},recipePreferences:Object.fromEntries(ids.map(id=>[id,{favorite:false,rating}]))}
}
describe('adaptive preference',()=>{
 it('requires explicit opt-in and sufficient distinct rated cooked dishes',()=>{
  const state=sample(5)
  const evidence=preferenceEvidence(state,today)
  expect(evidence.rated).toHaveLength(3)
  expect(learnedPreference(state,candidate,evidence).adjustment).toBeCloseTo(0.08)
  const off={...state,settings:{...state.settings,adaptivePreference:false}}
  expect(learnedPreference(off,candidate,evidence).value).toBe(0.3)
  const sparse={...state,slots:state.slots.slice(0,2)}
  expect(learnedPreference(sparse,candidate,preferenceEvidence(sparse,today)).adjustment).toBe(0)
 })
 it('can lower preference and never overrides explicit ratings or favorites',()=>{
  const state=sample(1)
  const evidence=preferenceEvidence(state,today)
  expect(learnedPreference(state,candidate,evidence).adjustment).toBeCloseTo(-0.08)
  const rated={...state,recipePreferences:{...state.recipePreferences,[candidate.id]:{favorite:false,rating:5}}}
  expect(learnedPreference(rated,candidate,evidence).value).toBe(0.5)
  const favorite={...state,recipePreferences:{...state.recipePreferences,[candidate.id]:{favorite:true,rating:null}}}
  expect(learnedPreference(favorite,candidate,evidence).adjustment).toBe(0)
 })
 it('ignores future and old preparations, unprepared plans and private eaten markers; preserves allergy filtering',()=>{
  const state=sample(5)
  const first=state.slots[0]!
  const next={...state,slots:[...state.slots,{...first,date:today},{...first,date:'2026-09-01'},{...first,date:'2026-11-25',preparation:null}]}
  expect(preferenceEvidence(next,today)).toEqual(preferenceEvidence(state,today))
  const restricted={...next,members:next.members.map(m=>({...m,allergens:['鶏肉' as const]}))}
  expect(availableRecipes(restricted,getSlot(restricted,today,'dinner')).some(r=>r.id===candidate.id)).toBe(false)
 })
})
