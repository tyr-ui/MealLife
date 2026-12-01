import { describe, expect, it } from 'vitest'
import { recipes, foodIds, findRecipe, meals, tools, safetyNotes } from '../src/domain/catalog'
import { totalNutrient } from '../src/domain/composition'
import { defaultState, getSlot } from '../src/domain/state'
import { availableRecipes } from '../src/planner/planner'

describe('everyday recipe expansion',()=>{
 it('preserves unique recipe IDs and valid ingredients and preparation metadata across the 100 recipes',()=>{
  expect(recipes.length).toBeGreaterThanOrEqual(100)
  expect(new Set(recipes.map(r=>r.id)).size).toBe(recipes.length)
  for(const recipe of recipes){
   expect(recipe.name.trim()).not.toBe('')
   expect(recipe.steps.length).toBeGreaterThan(0)
   expect(recipe.minutes).toBeGreaterThan(0)
   expect(recipe.meals.length).toBeGreaterThan(0)
   expect(recipe.meals.every(m=>meals.includes(m))).toBe(true)
   expect(recipe.tools.every(t=>tools.includes(t))).toBe(true)
   expect(Object.entries(recipe.grams).length).toBeGreaterThan(0)
   for(const [id,grams] of Object.entries(recipe.grams)){
    expect(foodIds().some(food=>food===id)).toBe(true)
    expect(Number.isInteger(grams)&&grams>0).toBe(true)
   }
  }
 })
 it('calculates energy and protein from registered food composition for the new dishes',()=>{
  const ids=['chicken-breast-miso','chicken-thigh-tomato','pork-eggplant-miso','ground-pork-pepper-stuff','beef-enoki-simmer','salmon-miso-pan','mackerel-potato','firm-tofu-pork-patties','egg-potato-omelet','chicken-komatsuna-udon','mackerel-ginger-rice','tofu-egg-rice-bowl','pork-egg-brown-rice','tuna-oats-porridge','enoki-sesame-side','pepper-tuna-side','daikon-sesame-side','potato-corn-side','pumpkin-yogurt-side','sprout-wakame-soup','pork-root-miso','cabbage-corn-soup']
  expect(ids).toHaveLength(22)
  for(const id of ids){
   const recipe=findRecipe(id)!
   expect(recipe).toBeDefined()
   for(const key of ['kcal','protein'] as const){
    const amount=totalNutrient([{recipe,servings:1}],key)
    expect(amount.missing).toBe(0)
    expect(amount.value).toBeGreaterThan(0)
   }
  }
 })
 it('keeps new main dishes subject to allergy constraints and cooking guidance',()=>{
  const state=defaultState()
  const excluded={...state,members:state.members.map(m=>({...m,allergens:['鶏肉' as const]}))}
  const slot=getSlot(excluded,'2026-12-01','dinner')
  expect(availableRecipes(excluded,slot).some(r=>r.id==='chicken-breast-miso')).toBe(false)
  expect(safetyNotes(findRecipe('chicken-breast-miso')!).some(note=>note.includes('75℃'))).toBe(true)
  expect(safetyNotes(findRecipe('egg-potato-omelet')!).some(note=>note.includes('黄身'))).toBe(true)
 })
})
