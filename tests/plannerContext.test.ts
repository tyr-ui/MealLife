import { describe, expect, it } from 'vitest'
import { findRecipe } from '../src/domain/catalog'
import { totalNutrient } from '../src/domain/composition'
import { addSnackPlans } from '../src/domain/snackPlans'
import { defaultState, getSlot } from '../src/domain/state'
import { componentPoints, scoreContext, scoreRecipe } from '../src/planner/score'

const today='2026-12-01'
describe('reused planner context',()=>{
 it('includes shared daily totals and activity adjustments once without mutating inputs',()=>{
  const original=defaultState()
  original.members[0]!.nutritionTargets={kcal:{kind:'range',min:1800,max:2200},salt:{kind:'max',max:6}}
  original.members[0]!.activityDays=[{date:today,kind:'training',extraKcal:200}]
  original.members[0]!.externalMeals=[{id:'11111111-1111-4111-8111-111111111111',date:today,title:'架空の昼食',kind:'restaurant',accuracy:'estimate',amounts:{kcal:600,salt:2}}]
  const state=addSnackPlans(original,'m1','banana',100,[today],today)
  const slot=getSlot(state,today,'dinner')
  const ctx=scoreContext(state,slot,[],today)
  const energy=ctx.nutrition.find(row=>row.nutrient==='kcal')!
  expect(energy.days).toBe(1)
  expect(energy.target).toEqual({kind:'range',min:2000,max:2400})
  expect(energy.base.value).toBeGreaterThan(600)
  const before=JSON.stringify(state)
  const baseline=JSON.stringify(ctx.nutrition)
  for(const id of ['natto-rice','salmon-shio']){
   const recipe=findRecipe(id)!
   expect(scoreRecipe(state,slot,recipe,ctx)).toEqual(scoreRecipe(state,slot,recipe,scoreContext(state,slot,[],today)))
  }
  expect(JSON.stringify(ctx.nutrition)).toBe(baseline)
  expect(JSON.stringify(state)).toBe(before)
 })
 it('retains prepared same-day nutrients and checks the incremental daily upper limit',()=>{
  const state=defaultState()
  state.members[0]!.nutritionTargets={salt:{kind:'max',max:1}}
  const recipe=findRecipe('natto-rice')!
  const lunch={...getSlot(state,today,'lunch'),recipeId:recipe.id,people:{m1:{status:'home' as const,servings:1}}}
  const slot=getSlot(state,today,'dinner')
  const ctx=scoreContext(state,slot,[{slot:lunch,recipe}],today)
  const salt=totalNutrient([{recipe,servings:1}],'salt').value!
  expect(ctx.nutrition[0]?.daily.value).toBeCloseTo(salt)
  const expected=Math.max(0,2*salt-1)-Math.max(0,salt-1)
  expect(scoreRecipe(state,slot,recipe,ctx).dailyExcess).toBeCloseTo(expected)
 })
 it('leaves nutrition neutral without configured targets',()=>{
  const state=defaultState()
  const slot=getSlot(state,today,'dinner')
  const ctx=scoreContext(state,slot,[],today)
  expect(ctx.nutrition).toEqual([])
  expect(scoreRecipe(state,slot,findRecipe('natto-rice')!,ctx).nutrition).toBe(0.5)
 })
})

describe('component price weighting',()=>{
 const options=[{nutrition:0.6,stock:0.5,time:0.6,cost:300},{nutrition:0.6,stock:0.5,time:0.4,cost:100}]
 const baseline=options.map(option=>option.nutrition*2+option.stock+option.time/2)
 it('prefers a cheaper eligible combination when price weighting is enabled',()=>{
  const points=componentPoints(options,20)
  expect(points[1]).toBeGreaterThan(points[0]!)
  expect(componentPoints(options,0)).toEqual(baseline)
 })
 it('does not treat unknown price as free or penalize it selectively',()=>{
  expect(componentPoints([options[0]!,{...options[1]!,cost:null}],100)).toEqual(baseline)
  expect(componentPoints(options.map(option=>({...option,cost:0})),20)[0]).toBeGreaterThan(componentPoints(options.map(option=>({...option,cost:0})),20)[1]!)
  expect(componentPoints([],20)).toEqual([])
 })
})
