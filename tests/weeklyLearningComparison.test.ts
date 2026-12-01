import { describe, expect, it } from 'vitest'
import { addDays } from '../src/domain/dates'
import { foodIds } from '../src/domain/catalog'
import { defaultState, getSlot, saveSlot, type State } from '../src/domain/state'
import { addSnackPlans } from '../src/domain/snackPlans'
import { compareWeeklyLearning } from '../src/planner/weeklyLearningComparison'

const today='2026-12-01'
function oneMeal():State{
 let state=defaultState()
 for(let i=0;i<6;i++){
  const date=addDays(today,i)
  state=saveSlot(state,{...getSlot(state,date,'dinner'),fixed:true,people:i?{m1:{status:'off',servings:1},m2:{status:'off',servings:1}}:{},recipeId:i?null:'natto-rice'})
 }
 return {...state,lots:[{id:'11111111-1111-4111-8111-111111111111',foodId:'rice',grams:300,measured:true,location:'常温',expiry:{kind:'賞味期限',date:today},opened:null,source:'manual',at:'2026-12-01T00:00:00Z'}]}
}

describe('weekly learning comparison',()=>{
 it('does not mutate state or replace existing fixed meals, and matches modes without evidence',()=>{
  const state=oneMeal()
  const before=JSON.stringify(state)
  const report=compareWeeklyLearning(state,today)
  expect(report.baseline).toEqual(report.learned)
  expect(report.changed).toBe(0)
  expect(report.baseline.filled).toBe(1)
  expect(report.baseline.meals[0]?.recipeId).toBe('natto-rice')
  expect(report.baseline.minutes).toBe(6)
  expect(report.baseline.unfilled).toBe(0)
  expect(report.baseline.nutritionDeviation).toBeNull()
  expect(JSON.stringify(state)).toBe(before)
 })
 it('counts missing prices as unknown, not zero, and includes snacks in shopping and stock demand',()=>{
  const state=oneMeal()
  const unknown=compareWeeklyLearning(state,today).baseline
  expect(unknown.cost).toBeNull()
  expect(unknown.unknownPrices).toBe(3)
  const priced={...state,settings:{...state.settings,estimatedPrices:Object.fromEntries(foodIds().map(id=>[id,100]))}}
  const a=compareWeeklyLearning(priced,today).baseline
  expect(a.cost).toBe(620)
  expect(a.stockCoverage).toBeCloseTo(300/588)
  expect(a.expiringRemaining).toBe(0)
  const withSnack=addSnackPlans(priced,'m1','banana',100,[today],today)
  const b=compareWeeklyLearning(withSnack,today).baseline
  expect(b.cost).toBe(720)
  expect(b.stockCoverage).toBeCloseTo(300/688)
  expect(b.minutes).toBe(a.minutes)
 })
 it('reports empty demand and absence of nutrition targets without an invented success metric',()=>{
  const state=oneMeal()
  const empty=saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:null,people:{m1:{status:'off',servings:1},m2:{status:'off',servings:1}}})
  const result=compareWeeklyLearning(empty,today)
  expect(result.baseline.filled).toBe(0)
  expect(result.baseline.stockCoverage).toBeNull()
  expect(result.baseline.cost).toBe(0)
  expect(result.baseline.meanRating).toBeNull()
  expect(result.baseline.nutritionDeviation).toBeNull()
  expect(result.baseline.expiringRemaining).toBe(300)
 })
})
