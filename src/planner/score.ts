import { cookingTimeEvidence, estimatedCookingTime } from './cookingTime'
import { learnedPreference, preferenceEvidence } from './adaptivePreference'
import { eligibleSnackPlans } from '../domain/snackPlans'
import { snackPlanTotal } from '../domain/snackNutrition'
import { allocate, inventoryPool } from '../domain/allocation'
import { collectDemands } from '../domain/plannedDemands'
import { combineMenu, findRecipe, foodIds, type Recipe } from '../domain/catalog'
import { totalNutrient } from '../domain/composition'
import { combinedTotal, externalTotal } from '../domain/externalMeals'
import { addDays, weekStarting } from '../domain/dates'
import { pricesWithHistory } from '../domain/pricing'
import { portions, recipeAmounts, type Slot, type State } from '../domain/state'
import { targetDeviation, targetNutrients } from '../domain/targets'
import {activityTarget,periodTarget} from '../domain/activity'

export const scoreKeys = ['nutrition', 'price', 'preference', 'stock', 'time', 'variety'] as const
export const scoreWeights = { nutrition: 30, price: 20, preference: 15, stock: 15, time: 15, variety: 5 }
export const comparisonTolerance = 1e-8

// Compute candidate-independent nutrition inputs once per slot/context.
// The context is a short-lived snapshot, never a persistent cache of household data.
function nutritionContext(state: State, slot: Slot, week: {slot:Slot;recipe:Recipe}[], today: string, servings: ReturnType<typeof portions>) {
  const start = weekStarting(slot.date)
  const end = addDays(start,6)
  return state.members.flatMap(member => {
    const quantity = servings.people[member.id]
    if (!quantity || !member.nutritionTargets) return []
    const dates = new Set([slot.date])
    const entries = week.flatMap(({slot:other,recipe}) => {
      const count = portions(state,other).people[member.id]
      if (!count || (other.date < today && !other.preparation?.eatenBy.includes(member.id))) return []
      dates.add(other.date)
      return [{recipe,servings:count,date:other.date}]
    })
    const sameDay = entries.filter(entry=>entry.date===slot.date)
    const outside = (member.externalMeals ?? []).filter(row=>row.date>=start&&row.date<=end&&row.date<=today)
    for (const row of outside) dates.add(row.date)
    const outsideToday = outside.filter(row=>row.date===slot.date)
    const snacks = eligibleSnackPlans(state,member,start,end,today)
    const snacksToday = snacks.filter(row=>row.date===slot.date)
    for (const row of snacks) dates.add(row.date)
    return targetNutrients.flatMap(nutrient=>{
      const target = activityTarget(member,nutrient,slot.date)
      if (!target) return []
      const previous = combinedTotal(combinedTotal(totalNutrient(entries,nutrient),externalTotal(outside,nutrient)),snackPlanTotal(snacks,nutrient))
      const daily = combinedTotal(combinedTotal(totalNutrient(sameDay,nutrient),externalTotal(outsideToday,nutrient)),snackPlanTotal(snacksToday,nutrient))
      const useDaily = ((outsideToday.length>0||snacksToday.length>0)&&['kcal','protein','fat','carb'].includes(nutrient))||(nutrient==='kcal'&&member.activityDays?.some(row=>row.date===slot.date))
      const base = useDaily?daily:previous
      const days = useDaily?1:dates.size
      const evaluationTarget = useDaily?target:periodTarget(member,nutrient,[...dates])!
      return [{nutrient,target,daily,base,days,evaluationTarget,servings:quantity}]
    })
  })
}

export function scoreContext(state: State, slot: Slot, planned: { slot: Slot; recipe: Recipe }[], today: string) {
  const start = weekStarting(slot.date)
  const end = addDays(start, 6)
  const week = planned.filter((item) => item.slot.date >= start && item.slot.date <= end)
  const pool = inventoryPool(state.lots)
  // Reserve existing meal and supplemental demand through the candidate date.
  // The candidate is excluded by the caller. No actual stock is modified.
  for (const {date,amounts} of collectDemands(state,planned,today,slot.date,today)) {
    for (const food of foodIds()) {
      if (amounts[food]) allocate(pool,food,amounts[food],date)
    }
  }
  const marketRates: Partial<Record<ReturnType<typeof foodIds>[number], number>> = {}
  for (const offer of pricesWithHistory(state.priceOffers ?? [], state.lots, today)) {
    const rate = 100 * offer.price / offer.packGrams
    marketRates[offer.foodId] = Math.min(rate, marketRates[offer.foodId] ?? Infinity)
  }
  const servings = portions(state,slot)
  return { week, pool, marketRates, nutrition: nutritionContext(state,slot,week,today,servings), preferenceEvidence: preferenceEvidence(state, today), cookingTimeEvidence: cookingTimeEvidence(state, today), servings, deadline: addDays(slot.date, 3), today }
}

export function scoreRecipe(state: State, slot: Slot, recipe: Recipe, context: ReturnType<typeof scoreContext>) {
  const menu = combineMenu(recipe, slot.componentIds)
  const amounts = recipeAmounts(menu.grams, context.servings.total)
  const pool = context.pool.map((item) => ({ ...item }))
  let coverage = 0
  let perishables = 0
  let costsKnown = true
  let cost = 0
  const ingredientIds = foodIds().filter((id) => amounts[id])
  for (const id of ingredientIds) {
    const amount = amounts[id]
    if (!amount) continue
    const use = allocate(pool, id, amount, slot.date)
    coverage += (amount - use.missing) / amount
    for (const item of use.uses) {
      const expiry = pool.find(({ lot }) => lot.id === item.lotId)?.lot.expiry
      if (expiry && expiry.date <= context.deadline) perishables += item.grams / amount
    }
    const price = state.settings.estimatedPrices?.[id] ?? context.marketRates[id]
    if (use.missing && price === undefined) costsKnown = false
    else if (price !== undefined) cost += price * use.missing / 100
  }
  const nutrition: number[] = []
  let dailyExcess = 0
  let dailyMissing = 0
  for (const {nutrient,target,daily,base,days,evaluationTarget,servings} of context.nutrition) {
    const extra = totalNutrient([{recipe:menu,servings}],nutrient)
    if ('max' in target) {
      dailyMissing += extra.missing
      if (extra.value !== null) {
        const known = daily.value ?? 0
        const before = Math.max(0,known/target.max-1)
        const after = Math.max(0,(known+extra.value)/target.max-1)
        dailyExcess += after-before
      }
    }
    // Unknown recorded nutrients cannot be treated as a deficit.
    if (extra.value === null || extra.missing || base.missing) continue
    const before = base.value ?? 0
    const gain = targetDeviation(evaluationTarget,before,days)-targetDeviation(evaluationTarget,before+extra.value,days)
    nutrition.push(Math.max(0,Math.min(1,0.5+gain*days/2)))
  }
  const repeats = context.week.filter((item) => item.recipe.id === recipe.id).length
  const similar = context.week.filter((item) => {
    const other = findRecipe(item.recipe.id) ?? item.recipe
    return other && ingredientIds.filter((id) => (menu.grams[id] ?? 0) >= 40 && (other.grams[id] ?? 0) >= 40).length >= 2
  }).length
  return {
    nutrition: nutrition.length ? nutrition.reduce((total, value) => total + value, 0) / nutrition.length : 0.5,
    cost: costsKnown ? cost : null,
    preference: learnedPreference(state, recipe, context.preferenceEvidence).value,
    stock: (coverage * 0.65 + perishables * 0.35) / Math.max(1, ingredientIds.length),
    time: Math.max(0, 1 - estimatedCookingTime(menu, slot, context.servings.total, context.cookingTimeEvidence, state.settings.adaptiveCookingTime === true).minutes / 60),
    variety: 1 / (1 + repeats + 0.4 * similar),
    dailyExcess,
    dailyMissing,
  }
}

// Preserve the original component priorities; add comparable estimated purchase
// costs only when every eligible option has a known cost. Scale price by the
// existing stock weight (15 points = 1 component point).
export function componentPoints(options: readonly Pick<ReturnType<typeof scoreRecipe>, 'nutrition'|'stock'|'time'|'cost'>[], priceWeight: number) {
  const comparable = options.every(option => option.cost !== null)
  const maxCost = Math.max(1, ...options.map(option => option.cost ?? 0))
  return options.map(option => option.nutrition * 2 + option.stock + option.time / 2 +
    (comparable && priceWeight > 0 ? priceWeight / scoreWeights.stock * (1 - (option.cost ?? 0) / maxCost) : 0))
}
