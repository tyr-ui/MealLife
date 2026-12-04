import { cookingTimeEvidence, estimatedCookingTime } from './cookingTime'
import { learnedPreference, preferenceEvidence } from './adaptivePreference'
import { eligibleSnackPlans } from '../domain/snackPlans'
import { snackPlanTotal } from '../domain/snackNutrition'
import { allocate, inventoryPool } from '../domain/allocation'
import { collectDemands } from '../domain/plannedDemands'
import { foodIds, foods, type Recipe } from '../domain/catalog'
import { totalNutrient } from '../domain/composition'
import { combinedTotal, externalTotal } from '../domain/externalMeals'
import { addDays, groupByDate, weekDates } from '../domain/dates'
import { pricesWithHistory } from '../domain/pricing'
import { portions, type Slot, type State } from '../domain/state'
import { targetDeviation, targetNutrients } from '../domain/targets'
import {activityTarget,periodTarget} from '../domain/activity'
import { comparisonTolerance, scoreWeights } from './score'

export type WeekEntry = { slot: Slot; recipe: Recipe }

export function evaluateWeek(state: State, entries: WeekEntry[], start: string, today: string) {
  const end = addDays(start, 6)
  const dates = weekDates(start)
  const pool = inventoryPool(state.lots)
  const demand: Record<string, number> = {}
  const missing: Record<string, number> = {}
  const pastAndPlanned = entries.filter(({ slot }) => slot.date >= start && slot.date <= end)
  const future = pastAndPlanned.filter(({ slot }) => !slot.preparation && slot.date >= today)
    .sort((first, second) => first.slot.date.localeCompare(second.slot.date))
  for (const {date,amounts} of collectDemands(state,pastAndPlanned,start,end,today)) {
    for (const food of foodIds()) {
      const grams = amounts[food]
      if (!grams) continue
      demand[food] = (demand[food] ?? 0) + grams
      missing[food] = (missing[food] ?? 0) + allocate(pool, food, grams, date).missing
    }
  }

  const rates: Record<string, number> = {}
  for (const offer of pricesWithHistory(state.priceOffers ?? [], state.lots, today)) {
    rates[offer.foodId] = Math.min(rates[offer.foodId] ?? Infinity, offer.price * 100 / offer.packGrams)
  }
  let cost: number | null = 0
  let excessPerishable = 0
  for (const food of foodIds()) {
    const needed = missing[food] ?? 0
    if (!needed) continue
    const pack = state.settings.packs[food] ?? foods[food].pack
    const bought = Math.ceil(needed / pack) * pack
    if (foods[food].location === '冷蔵') excessPerishable += bought - needed
    const price = state.settings.estimatedPrices?.[food] ?? rates[food]
    if (price === undefined) cost = null
    else if (cost !== null) cost += bought * price / 100
  }
  const endingStock = pool.reduce((total, { lot, remaining }) =>
    total + (lot.expiry && lot.expiry.date >= today && lot.expiry.date <= end ? remaining : 0), 0)
  const foodTypes = Object.keys(demand)
  const stockGap = foodTypes.reduce((total, food) => total + (missing[food] ?? 0) / demand[food]!, 0) /
    Math.max(1, foodTypes.length)

  let weeklyDeviation = 0
  let dailyExcess = 0
  let measurements = 0
  let unknownMeasurements = 0
  const dailyLimits: Record<string, { excess: number; missing: number }> = {}
  for (const member of state.members) {
    if (!member.nutritionTargets) continue
    const meals = pastAndPlanned.flatMap(({ slot, recipe }) => {
      const servings = portions(state, slot).people[member.id]
      if (!servings || (slot.date < today && !slot.preparation?.eatenBy.includes(member.id))) return []
      return [{ recipe, servings, date: slot.date }]
    })
    const outside = (member.externalMeals ?? []).filter(row => row.date >= start && row.date <= end && row.date <= today)
    const snacks = eligibleSnackPlans(state,member,start,end,today)
    if (!meals.length && !outside.length && !snacks.length) continue
    const mealDays = groupByDate(meals)
    const externalDays = groupByDate(outside)
    const snackDays = groupByDate(snacks)
    for (const key of targetNutrients) {
      const target = periodTarget(member,key,dates)
      if (!target) continue
      const total = combinedTotal(combinedTotal(totalNutrient(meals, key), externalTotal(outside,key)),snackPlanTotal(snacks,key))
      if (total.value !== null && !total.missing) {
        weeklyDeviation += targetDeviation(target, total.value, 7)
        measurements++
      } else {
        unknownMeasurements++
      }
      if (!('max' in target)) continue
      for (const date of dates) {
        const amount = combinedTotal(combinedTotal(totalNutrient(mealDays.get(date)??[], key),externalTotal(externalDays.get(date)??[],key)),snackPlanTotal(snackDays.get(date)??[],key))
        // Even the known subtotal may already exceed the upper bound.
        const dayTarget=activityTarget(member,key,date)
        if(!dayTarget||!('max' in dayTarget))continue
        const excess = amount.value === null ? 0 : Math.max(0, amount.value / dayTarget.max - 1)
        dailyLimits[`${member.id}/${date}/${key}`] = { excess, missing: amount.missing }
        dailyExcess += excess
      }
    }
  }
  const repetitions = new Map<string, number>()
  const evidence = preferenceEvidence(state, today)
  let favorites = 0
  let minutes = 0
  const cookingEvidence = cookingTimeEvidence(state, today)
  for (const { recipe, slot } of future) {
    repetitions.set(recipe.id, (repetitions.get(recipe.id) ?? 0) + 1)
    minutes += estimatedCookingTime(recipe, slot, portions(state,slot).total, cookingEvidence, state.settings.adaptiveCookingTime === true).minutes
    favorites += learnedPreference(state, recipe, evidence).value
  }
  const totalMeals = Math.max(1, future.length)
  const weights = { ...scoreWeights, ...state.settings.plannerWeights }
  const points = -weights.nutrition * (weeklyDeviation / Math.max(1, measurements) + dailyExcess) -
    weights.stock * (stockGap + (endingStock + excessPerishable) / (1000 + endingStock + excessPerishable)) -
    weights.time * minutes / (60 * totalMeals) +
    weights.preference * favorites / totalMeals +
    weights.variety * repetitions.size / totalMeals
  return { points, cost, dailyExcess, dailyLimits, unknownMeasurements, measurements, weeklyDeviation, weights }
}

export function improvesWeek(candidate: ReturnType<typeof evaluateWeek>, current: ReturnType<typeof evaluateWeek>) {
  if (candidate.unknownMeasurements > current.unknownMeasurements) return false
  // An improvement elsewhere cannot compensate for worsening a specific daily limit.
  if (Object.entries(candidate.dailyLimits).some(([key, next]) => {
    const previous = current.dailyLimits[key]
    return next.excess > (previous?.excess ?? 0) + comparisonTolerance || next.missing > (previous?.missing ?? 0)
  })) return false
  const costBenefit = candidate.cost === null || current.cost === null ? 0 :
    current.weights.price * (current.cost - candidate.cost) / Math.max(1, current.cost, candidate.cost)
  return candidate.points - current.points + costBenefit > comparisonTolerance
}
