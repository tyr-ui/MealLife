import { allocate, inventoryPool } from '../domain/allocation'
import { combineMenu, findRecipe, foodIds, type Recipe } from '../domain/catalog'
import { totalNutrient } from '../domain/composition'
import { addDays, weekStarting } from '../domain/dates'
import { pricesWithHistory } from '../domain/pricing'
import { portions, recipeAmounts, type Slot, type State } from '../domain/state'
import { targetDeviation, targetNutrients } from '../domain/targets'

export const scoreKeys = ['nutrition', 'price', 'preference', 'stock', 'time', 'variety'] as const
export const scoreWeights = { nutrition: 30, price: 20, preference: 15, stock: 15, time: 15, variety: 5 }
export const comparisonTolerance = 1e-8

export function scoreContext(state: State, slot: Slot, planned: { slot: Slot; recipe: Recipe }[], today: string) {
  const start = weekStarting(slot.date)
  const end = addDays(start, 6)
  const week = planned.filter((item) => item.slot.date >= start && item.slot.date <= end)
  const pool = inventoryPool(state.lots)
  for (const item of planned.filter((item) => item.slot.date >= today && item.slot.date <= slot.date && !item.slot.preparation)
    .sort((a, b) => a.slot.date.localeCompare(b.slot.date))) {
    const amounts = recipeAmounts(item.recipe.grams, portions(state, item.slot).total)
    for (const food of foodIds()) {
      if (amounts[food]) allocate(pool, food, amounts[food], item.slot.date)
    }
  }
  const marketRates: Partial<Record<ReturnType<typeof foodIds>[number], number>> = {}
  for (const offer of pricesWithHistory(state.priceOffers ?? [], state.lots, today)) {
    const rate = 100 * offer.price / offer.packGrams
    marketRates[offer.foodId] = Math.min(rate, marketRates[offer.foodId] ?? Infinity)
  }
  return { week, pool, marketRates, servings: portions(state, slot), deadline: addDays(slot.date, 3), today }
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
  for (const member of state.members) {
    const servings = context.servings.people[member.id]
    if (!servings || !member.nutritionTargets) continue
    const dates = new Set([slot.date])
    const entries = context.week.flatMap(({ slot: other, recipe }) => {
      const quantity = portions(state, other).people[member.id]
      if (!quantity || (other.date < context.today && !other.preparation?.eatenBy.includes(member.id))) return []
      dates.add(other.date)
      return [{ recipe, servings: quantity, date: other.date }]
    })
    const sameDay = entries.filter((entry) => entry.date === slot.date)
    for (const nutrient of targetNutrients) {
      const target = member.nutritionTargets[nutrient]
      if (!target) continue
      const previous = totalNutrient(entries, nutrient)
      const extra = totalNutrient([{ recipe: menu, servings }], nutrient)
      if ('max' in target) {
        dailyMissing += extra.missing
        if (extra.value !== null) {
          const known = totalNutrient(sameDay, nutrient).value ?? 0
          const before = Math.max(0, known / target.max - 1)
          const after = Math.max(0, (known + extra.value) / target.max - 1)
          dailyExcess += after - before
        }
      }
      if (extra.value === null || extra.missing || previous.missing) continue
      const before = previous.value ?? 0
      const gain = targetDeviation(target, before, dates.size) - targetDeviation(target, before + extra.value, dates.size)
      nutrition.push(Math.max(0, Math.min(1, 0.5 + gain * dates.size / 2)))
    }
  }
  const repeats = context.week.filter((item) => item.recipe.id === recipe.id).length
  const similar = context.week.filter((item) => {
    const other = findRecipe(item.recipe.id)
    return other && ingredientIds.filter((id) => (menu.grams[id] ?? 0) >= 40 && (other.grams[id] ?? 0) >= 40).length >= 2
  }).length
  const preference = state.recipePreferences?.[recipe.id]
  return {
    nutrition: nutrition.length ? nutrition.reduce((total, value) => total + value, 0) / nutrition.length : 0.5,
    cost: costsKnown ? cost : null,
    preference: (Number(preference?.favorite ?? false) + (preference?.rating ?? 3) / 5) / 2,
    stock: (coverage * 0.65 + perishables * 0.35) / Math.max(1, ingredientIds.length),
    time: Math.max(0, 1 - menu.minutes / 60),
    variety: 1 / (1 + repeats + 0.4 * similar),
    dailyExcess,
    dailyMissing,
  }
}
