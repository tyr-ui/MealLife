import { describe, expect, it } from 'vitest'
import { mealEnergyShare, personalMealOptions } from './personalMealOptions'
import { defaultState, getSlot } from './state'
import { recipes } from './catalog'

const today='2026-12-01'
const recipe=recipes.find(r=>r.id==='natto-rice')!
describe('personal meal options',()=>{
 it('uses explicit share of a lower or range energy target only',()=>{
  expect(mealEnergyShare({kind:'range',min:2000,max:2200},33)).toEqual({low:660,high:726})
  expect(mealEnergyShare({kind:'min',min:2000},25)).toEqual({low:500,high:500})
  expect(mealEnergyShare({kind:'max',max:2200},50)).toBeNull()
  expect(mealEnergyShare(undefined,25)).toBeNull()
 })
 it('excludes allergy and personal exclusions from supplemental options',()=>{
  const state=defaultState()
  const member={...state.members[0]!,allergens:['乳' as const],excludedFoods:['banana' as const]}
  const slot={...getSlot(state,today,'dinner'),recipeId:recipe.id}
  const base=personalMealOptions(state,slot,recipe,member,today,600)
  expect(base).not.toBeNull()
  const result=personalMealOptions(state,slot,recipe,member,today,base!.currentKcal+150)
  expect(result?.supplements.some(s=>s.foodId==='rice')).toBe(true)
  expect(result?.supplements.some(s=>['bread','yogurt','banana'].includes(s.foodId))).toBe(false)
 })
 it('does not suggest an addition that worsens a known upper limit',()=>{
  const state=defaultState()
  const member={...state.members[0]!,nutritionTargets:{kcal:{kind:'max' as const,max:1}}}
  const slot={...getSlot(state,today,'dinner'),recipeId:recipe.id}
  const result=personalMealOptions(state,slot,recipe,member,today,2000,2)
  expect(result?.portionLimits?.exceeded).toContain('kcal')
  expect(result?.supplements).toEqual([])
  expect(personalMealOptions(state,slot,recipe,member,today,2000,0.5)?.portionLimits?.exceeded).toEqual([])
 })
})
