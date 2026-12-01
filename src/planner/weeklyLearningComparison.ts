import { allocate, inventoryPool } from '../domain/allocation'
import { foodIds, meals } from '../domain/catalog'
import { addDays, weekStarting, weekDates } from '../domain/dates'
import { plannedDemands, shoppingList } from '../domain/inventory'
import { pricesWithHistory } from '../domain/pricing'
import { getSlot, portions, type State } from '../domain/state'
import { fillWeek, plannedRecipe } from './planner'
import { evaluateWeek } from './weekly'
import { cookingTimeEvidence, estimatedCookingTime } from './cookingTime'

export function simulateWeek(input: State, today: string, adaptive?: boolean) {
  const start = weekStarting(today)
  const end = addDays(start, 6)
  const { state } = fillWeek(adaptive === undefined ? input : { ...input, settings: { ...input.settings, adaptivePreference: adaptive, adaptiveCookingTime: adaptive } }, start, today)
  const entries = state.slots.flatMap(slot => {
    if (slot.date < start || slot.date > end) return []
    const recipe = plannedRecipe(state, slot)
    return recipe ? [{ slot, recipe }] : []
  })
  const future = entries.filter(({slot}) => slot.date >= today && !slot.preparation)
  const metrics = evaluateWeek(state, entries, start, today)
  const pool = inventoryPool(input.lots)
  let demand = 0
  let shortage = 0
  for (const { date, amounts } of plannedDemands(state, today, end)) {
    for (const food of foodIds()) {
      const grams = amounts[food]
      if (!grams) continue
      demand += grams
      shortage += allocate(pool, food, grams, date).missing
    }
  }
  const rates = new Map<string, number>()
  for (const offer of pricesWithHistory(state.priceOffers ?? [], state.lots, today)) {
    const rate = offer.price * 100 / offer.packGrams
    rates.set(offer.foodId, Math.min(rate, rates.get(offer.foodId) ?? Infinity))
  }
  let cost = 0
  let unknownPrices = 0
  for (const item of shoppingList(state, start, today)) {
    const rate = state.settings.estimatedPrices?.[item.foodId] ?? rates.get(item.foodId)
    if (rate === undefined) unknownPrices++
    else cost += rate * item.grams / 100
  }
  const expected = weekDates(start).filter(date => date >= today).flatMap(date =>
    meals.map(meal => getSlot(state, date, meal))).filter(slot => !slot.preparation && portions(state, slot).total > 0)
  const rated = future.flatMap(({recipe}) => {
    const rating = state.recipePreferences?.[recipe.id]?.rating
    return rating == null ? [] : [rating]
  })
  const timeEvidence = cookingTimeEvidence(input, today)
  const estimates = future.map(({slot,recipe})=>estimatedCookingTime(recipe,slot,portions(state,slot).total,timeEvidence,true))
  return {
    filled: future.length,
    unfilled: expected.filter(slot => !plannedRecipe(state,slot)).length,
    cost: unknownPrices ? null : cost,
    unknownPrices,
    minutes: future.reduce((sum,{recipe})=>sum+recipe.minutes,0),
    estimatedMinutes: estimates.reduce((sum,estimate)=>sum+estimate.minutes,0),
    measuredMenuCount: estimates.filter(estimate=>estimate.count>=3).length,
    stockCoverage: demand ? (demand-shortage)/demand : null,
    expiringRemaining: pool.reduce((sum,{lot,remaining})=>sum+(lot.expiry&&lot.expiry.date>=today&&lot.expiry.date<=end?remaining:0),0),
    distinct: new Set(future.map(({recipe})=>recipe.id)).size,
    ratedCount: rated.length,
    meanRating: rated.length ? rated.reduce((sum,r)=>sum+r,0)/rated.length : null,
    nutritionDeviation: metrics.measurements ? metrics.weeklyDeviation/metrics.measurements : null,
    nutritionMeasurements: metrics.measurements,
    unknownMeasurements: metrics.unknownMeasurements,
    dailyExcess: metrics.dailyExcess,
    dailyLimits: metrics.dailyLimits,
    meals: future.map(({slot,recipe})=>({date:slot.date,meal:slot.meal,recipeId:recipe.id,name:recipe.name,components:(slot.componentIds??[]).join(',')}))
      .sort((a,b)=>a.date.localeCompare(b.date)||a.meal.localeCompare(b.meal)),
  }
}

export function compareWeeklyLearning(state: State, today: string) {
  const baseline = simulateWeek(state,today,false)
  const learned = simulateWeek(state,today,true)
  const prior = new Map(baseline.meals.map(row=>[row.date+'/'+row.meal,row.recipeId+'/'+row.components]))
  const changed = learned.meals.filter(row=>prior.get(row.date+'/'+row.meal)!==row.recipeId+'/'+row.components).length
    + baseline.meals.filter(row=>!learned.meals.some(next=>next.date===row.date&&next.meal===row.meal)).length
  return { baseline, learned, changed, start:today, end:addDays(weekStarting(today),6) }
}
