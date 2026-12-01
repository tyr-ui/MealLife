import { eligibleSnackPlans } from './snackPlans'
import { snackPlanTotal } from './snackNutrition'
import { allergenFoods, foods, type FoodId, type Recipe } from './catalog'
import { nutrientAmount, totalNutrient } from './composition'
import { activityTarget } from './activity'
import { combinedTotal, externalTotal } from './externalMeals'
import { targetNutrients, type Target } from './targets'
import { portions, type Member, type Slot, type State } from './state'
import { plannedRecipe } from '../planner/planner'

export const mealShares = [25, 33, 50] as const
export type MealShare = typeof mealShares[number]

export function mealEnergyShare(target: Target | undefined, share: MealShare) {
  if (!target || target.kind === 'max' || !mealShares.includes(share)) return null
  const low = Math.round(target.min * share / 100)
  const high = target.kind === 'range' ? Math.round(target.max * share / 100) : low
  return low > 0 && high <= 3000 ? { low, high } : null
}

import { easyFoods } from './snackPlans'
export { easyFoods } from './snackPlans'

export function personalMealOptions(state: State, slot: Slot, menu: Recipe, member: Member, today: string, requestedKcal: number, nextServings?: number) {
  const servings = portions(state, slot).people[member.id]
  if (!servings || !Number.isFinite(requestedKcal) || requestedKcal <= 0 || requestedKcal > 3000) return null
  const current = totalNutrient([{ recipe: menu, servings }], 'kcal')
  if (current.value === null || current.missing) return null
  const otherMeals = state.slots.filter(s => s.date === slot.date && s.meal !== slot.meal).flatMap(s => {
    const recipe = plannedRecipe(state, s)
    const quantity = portions(state, s).people[member.id]
    return recipe && quantity ? [{ recipe, servings: quantity }] : []
  })
  const outside = (member.externalMeals ?? []).filter(row => row.date === slot.date && row.date <= today)
  const snacks = eligibleSnackPlans(state,member,slot.date,slot.date,today)
  const otherEnergy = combinedTotal(combinedTotal(totalNutrient(otherMeals, 'kcal'), externalTotal(outside, 'kcal')),snackPlanTotal(snacks,'kcal'))
  // Bounds are comparisons of the known recorded/planned amounts, never proof of actual intake.
  const limits = (candidateServings: number, supplement?: { foodId: FoodId; grams: number }) => {
    const exceeded: string[] = []
    let incomplete = false
    for (const key of targetNutrients) {
      const target = activityTarget(member, key, slot.date)
      if (!target || !('max' in target)) continue
      const prior = combinedTotal(combinedTotal(totalNutrient([...otherMeals, { recipe: menu, servings }], key), externalTotal(outside, key)),snackPlanTotal(snacks,key))
      const next = combinedTotal(combinedTotal(totalNutrient([...otherMeals, { recipe: menu, servings: candidateServings }], key), externalTotal(outside, key)),snackPlanTotal(snacks,key))
      const extra = supplement ? nutrientAmount(supplement.foodId, key, supplement.grams) : 0
      if (prior.missing || next.missing || next.value === null || extra === null) incomplete = true
      const nextKnown = (next.value ?? 0) + (extra ?? 0)
      if (nextKnown > target.max && nextKnown > (prior.value ?? 0) + 1e-8) exceeded.push(key)
    }
    return { exceeded, incomplete }
  }
  const excluded = new Set<FoodId>(member.excludedFoods)
  for (const allergen of member.allergens) for (const food of allergenFoods[allergen]) excluded.add(food)
  const gap = requestedKcal - current.value
  const supplements = gap > 0 ? easyFoods.flatMap(foodId => {
    if (excluded.has(foodId)) return []
    const energy = nutrientAmount(foodId, 'kcal', 100)
    if (!energy || energy <= 0) return []
    const grams = Math.round(gap / energy * 10) * 10
    if (grams < 10 || grams > 250) return []
    const warning = limits(servings, { foodId, grams })
    if (warning.exceeded.length || warning.incomplete) return []
    return [{ foodId, name: foods[foodId].name, grams, kcal: energy * grams / 100,
      protein: nutrientAmount(foodId, 'protein', grams), basis: foods[foodId].basis }]
  }) : []
  return { currentKcal: current.value, otherEnergy, supplements, portionLimits: nextServings === undefined ? null : limits(nextServings) }
}
