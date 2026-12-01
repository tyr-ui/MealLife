import { describe, expect, it } from 'vitest'
import { defaultState } from '../src/domain/state'
import { scoreWeights } from '../src/planner/score'
import { assessWeightTrial, reviewWeights, weightReview } from '../src/planner/weightReview'
import type { simulateWeek } from '../src/planner/weeklyLearningComparison'

type Metrics=ReturnType<typeof simulateWeek>
const base:Metrics={filled:3,unfilled:0,cost:2000,unknownPrices:0,minutes:60,estimatedMinutes:65,measuredMenuCount:2,stockCoverage:0.5,expiringRemaining:200,distinct:3,ratedCount:3,meanRating:4,nutritionDeviation:0.2,nutritionMeasurements:2,unknownMeasurements:0,dailyExcess:0,dailyLimits:{'m1/2026-12-01/salt':{excess:0,missing:0}},meals:[]}

describe('weight review',()=>{
 it('preserves total and nutrition, preference and variety weights with bounded reversible moves',()=>{
  const state=defaultState()
  for(const profile of ['price','stock','time'] as const){
   const result=reviewWeights(state,profile)!
   expect(result[profile]).toBe(scoreWeights[profile]+5)
   expect(Object.values(result).reduce((a,b)=>a+b,0)).toBe(100)
   expect(result.nutrition).toBe(scoreWeights.nutrition)
   expect(result.preference).toBe(scoreWeights.preference)
   expect(result.variety).toBe(scoreWeights.variety)
  }
  expect(reviewWeights({...state,settings:{...state.settings,plannerWeights:{price:0}}},'price')).toBeNull()
 })
 it('requires clear improvement without other metric degradation or missing data',()=>{
  expect(assessWeightTrial(base,{...base,cost:1800},'price').eligible).toBe(true)
  expect(assessWeightTrial(base,{...base,cost:1800,estimatedMinutes:66},'price').eligible).toBe(false)
  expect(assessWeightTrial(base,{...base,cost:1800,ratedCount:2},'price').eligible).toBe(false)
  expect(assessWeightTrial(base,{...base,cost:1800,nutritionDeviation:0.3},'price').eligible).toBe(false)
  expect(assessWeightTrial(base,{...base,cost:null,unknownPrices:1},'price').eligible).toBe(false)
  expect(assessWeightTrial(base,{...base,cost:1800,dailyLimits:{'m1/2026-12-01/salt':{excess:0,missing:1}}},'price').eligible).toBe(false)
  expect(assessWeightTrial(base,base,'price').eligible).toBe(false)
 })
 it('does not simulate or mutate settings without enough actual records',()=>{
  const state=defaultState()
  const before=JSON.stringify(state)
  const result=weightReview(state,'2026-12-01','price')
  expect(result.trial).toBeNull()
  expect(result.blockers.length).toBeGreaterThan(0)
  expect(JSON.stringify(state)).toBe(before)
 })
})
