import { describe, expect, it } from 'vitest'
import { findRecipe, foods } from '../src/domain/catalog'
import { collectDemands } from '../src/domain/plannedDemands'
import { plannedDemands, shoppingList } from '../src/domain/inventory'
import { addSnackPlans } from '../src/domain/snackPlans'
import { defaultState, getSlot, saveSlot, type State } from '../src/domain/state'
import { scoreContext, scoreRecipe } from '../src/planner/score'
import { evaluateWeek } from '../src/planner/weekly'

const today='2026-12-01'
const monday='2026-11-30'
function fixture():State{
 const state=defaultState()
 return {...state,lots:[{id:'11111111-1111-4111-8111-111111111111',foodId:'rice',grams:300,measured:true,location:'常温',expiry:{kind:'賞味期限',date:today},opened:null,source:'manual',at:'2026-12-01T00:00:00Z'}]}
}
describe('shared inventory demands',()=>{
 it('reserves outstanding supplemental plans before scoring another candidate without modifying stock',()=>{
  const state=fixture()
  const planned=addSnackPlans(state,'m1','rice',100,[today],today)
  const slot=getSlot(planned,today,'dinner')
  const recipe=findRecipe('natto-rice')!
  const baseline=scoreContext(state,slot,[],today)
  const context=scoreContext(planned,slot,[],today)
  expect(baseline.pool[0]?.remaining).toBe(300)
  expect(context.pool[0]?.remaining).toBe(200)
  expect(scoreRecipe(planned,slot,recipe,context).stock).toBeLessThan(scoreRecipe(state,slot,recipe,baseline).stock)
  expect(planned.lots[0]?.grams).toBe(300)
 })
 it('counts supplemental purchases in weekly cost and agrees with shopping demand',()=>{
  const state=addSnackPlans(defaultState(),'m1','banana',100,[today],today)
  expect(evaluateWeek(state,[],monday,today).cost).toBeNull()
  const priced={...state,settings:{...state.settings,estimatedPrices:{banana:100}}}
  const list=shoppingList(priced,monday,today)
  expect(list).toHaveLength(1)
  expect(list[0]?.needed).toBe(100)
  expect(evaluateWeek(priced,[],monday,today).cost).toBe(Math.ceil(100/foods.banana.pack)*foods.banana.pack)
 })
 it('shares chronological demand rules and excludes past, prepared and disallowed plans',()=>{
  const recipe=findRecipe('natto-rice')!
  const base=fixture()
  const slot={...getSlot(base,today,'dinner'),recipeId:recipe.id}
  const state=addSnackPlans(saveSlot(base,slot),'m1','rice',100,[today,'2026-12-02'],today)
  expect(collectDemands(state,[{slot,recipe}],today,today,today)).toEqual(plannedDemands(state,today,today))
  const restricted={...state,members:state.members.map(m=>m.id==='m1'?{...m,excludedFoods:['rice' as const]}:m)}
  const prepared={...slot,preparation:{id:'fixture',at:'2026-12-01T10:00:00Z',uses:[],people:{m1:1,m2:1},eatenBy:[]}}
  expect(collectDemands(restricted,[{slot:prepared,recipe}],today,'2026-12-02',today)).toEqual([])
  expect(collectDemands(state,[],monday,monday,today)).toEqual([])
 })
})
