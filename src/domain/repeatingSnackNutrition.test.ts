import { describe, expect, it } from 'vitest'
import { addSnackPlans, cancelFutureSnackPlans, eligibleSnackPlans, repeatSnackDates } from './snackPlans'
import { snackPlanTotal } from './snackNutrition'
import { defaultState, getSlot, stateSchema } from './state'
import { nutritionWeek } from './nutrition'
import { nutrientAmount } from './composition'
import { recordStockSnack } from './snackConsumption'
import { scoreContext, scoreRecipe } from '../planner/score'
import { evaluateWeek } from '../planner/weekly'
import { findRecipe } from './catalog'

const today='2026-12-01'
describe('repeated snack plans and nutrition',()=>{
 it('expands selected weekdays, rejects overlap and permits cancellation',()=>{
  const dates=[today,'2026-12-03']
  expect(repeatSnackDates(dates,4,today)).toEqual([today,'2026-12-03','2026-12-08','2026-12-10','2026-12-15','2026-12-17','2026-12-22','2026-12-24'])
  const planned=addSnackPlans(defaultState(),'m1','yogurt',100,dates,today,12)
  expect(planned.members[0]?.snackPlans).toHaveLength(24)
  expect(stateSchema.safeParse(planned).success).toBe(true)
  expect(()=>addSnackPlans(planned,'m1','yogurt',100,dates,today,2)).toThrow()
  expect(()=>repeatSnackDates(['2026-12-31'],12,today)).toThrow()
  const expected=planned.members[0]!.snackPlans!
  expect(cancelFutureSnackPlans(planned,'m1','yogurt',today,expected).members[0]?.snackPlans).toEqual([])
 })
 it('counts outstanding planned nutrition but never counts it as actual',()=>{
  const state=addSnackPlans(defaultState(),'m1','rice',100,[today],today)
  const member=state.members[0]!
  const report=nutritionWeek(state,today,today,member)
  expect(report.actual).toEqual([])
  expect(report.snacks).toHaveLength(1)
  expect(snackPlanTotal(report.snacks,'kcal').value).toBe(nutrientAmount('rice','kcal',100))
  const stocked={...state,lots:[{id:'11111111-1111-4111-8111-111111111111',foodId:'rice' as const,grams:100,measured:true,location:'常温' as const,expiry:null,opened:null,source:'manual' as const,at:'2026-12-01T00:00:00.000Z'}]}
  const consumed=recordStockSnack(stocked,'m1','rice',100,today,'22222222-2222-4222-8222-222222222222')
  expect(nutritionWeek(consumed,today,today,consumed.members[0]!).snacks).toEqual([])
  expect(consumed.members[0]?.externalMeals).toHaveLength(1)
 })
 it('includes outstanding snack energy in candidate and weekly limit evaluation',()=>{
  const base=defaultState()
  const target={...base,members:base.members.map(m=>m.id==='m1'?{...m,nutritionTargets:{kcal:{kind:'max' as const,max:100}}}:m)}
  const state=addSnackPlans(target,'m1','rice',150,[today],today)
  const slot=getSlot(state,today,'dinner')
  const recipe=findRecipe('natto-rice')!
  expect(evaluateWeek(state,[],today,today).dailyExcess).toBeGreaterThan(0)
  expect(nutritionWeek(state,today,today,state.members[0]!).dailyLimitAlerts.some(r=>r.nutrient==='kcal')).toBe(true)
  expect(scoreRecipe(state,slot,recipe,scoreContext(state,slot,[],today)).dailyExcess).toBeGreaterThan(0)
  expect(eligibleSnackPlans(state,state.members[1]!,today,today,today)).toEqual([])
 })
})
