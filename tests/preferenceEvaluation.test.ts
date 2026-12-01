import { describe, expect, it } from 'vitest'
import { defaultState, getSlot, type State, type Slot } from '../src/domain/state'
import { evaluatePreference } from '../src/planner/preferenceEvaluation'

const today='2026-12-01'
const ids=['chicken-steam-ginger','chicken-breast-vinegar','chicken-enoki-steam','chicken-rice-bowl']
function fixture(ratings:number[]):State{
 const base=defaultState()
 const slots:Slot[]=ids.slice(0,ratings.length).map((recipeId,i)=>({
  ...getSlot(base,'2026-11-2'+(i+1),'dinner'),recipeId,
  preparation:{id:'fixture-'+i,at:'2026-11-21T10:00:00Z',uses:[],people:{m1:1,m2:1},eatenBy:[]},
 }))
 return {...base,slots,recipePreferences:Object.fromEntries(ids.slice(0,ratings.length).map((id,i)=>[id,{favorite:true,rating:ratings[i]!}]))}
}
describe('preference evaluation',()=>{
 it('requires four distinct rated recipes and reports unavailable metrics without imputation',()=>{
  const result=evaluatePreference(fixture([5,4,5]),today)
  expect(result.rated).toBe(3)
  expect(result.count).toBe(0)
  expect(result.learnedError).toBeNull()
  expect(result.neutralError).toBeNull()
 })
 it('compares the exact same held-out recipes with two baselines without mutating preferences',()=>{
  const state=fixture([5,5,5,5])
  const before=JSON.stringify(state)
  const result=evaluatePreference(state,today)
  expect(result.count).toBe(4)
  expect(result.neutralError).toBe(2)
  expect(result.meanError).toBe(0)
  expect(result.learnedError).toBeCloseTo(1.2)
  expect(result.improved).toBe(4)
  expect(JSON.stringify(state)).toBe(before)
 })
 it('does not leak the held-out rating or favorite flag and can report worsening',()=>{
  const low=evaluatePreference(fixture([1,5,5,5]),today)
  const high=evaluatePreference(fixture([5,5,5,5]),today)
  expect(low.rows.find(r=>r.id===ids[0])?.predicted).toBe(high.rows.find(r=>r.id===ids[0])?.predicted)
  expect(low.worsened).toBeGreaterThan(0)
 })
})
