import { describe, expect, it } from 'vitest'
import { allergenFoods, findRecipe, foods } from '../src/domain/catalog'
import { nutrientAmount, totalNutrient } from '../src/domain/composition'
import { foodFor } from '../src/domain/ingredientPaste'
import { receiptFood } from '../src/domain/receiptFoodMatch'
import { defaultState, getSlot, saveSlot } from '../src/domain/state'
import { availableRecipes } from '../src/planner/planner'
import { shoppingList } from '../src/domain/inventory'

describe('pasta, milk and maitake catalog',()=>{
 it('uses verified per-100g composition and preserves trace rather than imputing zero',()=>{
  expect(nutrientAmount('pasta','kcal',100)).toBe(347)
  expect(nutrientAmount('pasta','protein',100)).toBe(12.9)
  expect(nutrientAmount('milk','calcium',100)).toBe(110)
  expect(nutrientAmount('maitake','fiber',100)).toBe(3.5)
  expect(nutrientAmount('maitake','calcium',100)).toBeNull()
  expect(foods.pasta.basis).toContain('乾燥重量')
  expect(foods.milk.basis).toContain('重量g')
 })
 it('maintains wheat and milk allergy restrictions',()=>{
  expect(allergenFoods.小麦).toContain('pasta')
  expect(allergenFoods.乳).toContain('milk')
  const base=defaultState()
  const state={...base,members:base.members.map(m=>({...m,allergens:['小麦' as const,'乳' as const]}))}
  expect(availableRecipes(state,getSlot(state,'2026-12-01','dinner')).some(r=>['tuna-tomato-pasta','chicken-maitake-milk'].includes(r.id))).toBe(false)
 })
 it('connects new foods to ingredient matching, shopping and nutrition',()=>{
  expect(foodFor('乾燥パスタ')).toBe('pasta')
  expect(receiptFood('牛乳')).toBe('milk')
  expect(foodFor('舞茸')).toBe('maitake')
  const state=defaultState()
  const plan=saveSlot(state,{...getSlot(state,'2026-12-01','dinner'),recipeId:'tuna-tomato-pasta'})
  expect(shoppingList(plan,'2026-11-30','2026-12-01').find(row=>row.foodId==='pasta')?.needed).toBeGreaterThan(0)
  expect(totalNutrient([{recipe:findRecipe('tuna-tomato-pasta')!,servings:1}],'kcal').value).toBeGreaterThan(300)
 })
})
