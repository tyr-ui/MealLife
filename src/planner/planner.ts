import { allergenFoods, combineMenu, componentCategories, foodIds, meals, primaryRecipe, recipes, type FoodId, type Recipe } from '../domain/catalog'
import { evaluateWeek, improvesWeek } from './weekly'
import { resolveSlotRecipe } from '../domain/externalPlan'
import { comparisonTolerance, componentPoints, scoreContext, scoreKeys, scoreRecipe, scoreWeights } from './score'
import { addDays, weekDates, weekStarting } from '../domain/dates'
import { getSlot, portions, saveSlot, type Slot, type State } from '../domain/state'

export function constraints(state: State, slot: Slot, primary: Recipe) {
  const recipe = combineMenu(primary, slot.componentIds)
  const limit = new Date(slot.date + 'T00:00:00Z').getUTCDay() % 6 === 0
    ? state.settings.weekendMinutes : state.settings.weekdayMinutes
  const { people, total } = portions(state, slot)
  const exclusions = new Set<FoodId>()
  for (const member of state.members) {
    if (!(member.id in people)) continue
    for (const allergen of member.allergens) {
      for (const food of allergenFoods[allergen]) exclusions.add(food)
    }
    for (const food of member.excludedFoods) exclusions.add(food)
  }
  const reasons = []
  if (total === 0) reasons.push('確定した自宅の食事がありません')
  if (!recipe.meals.includes(slot.meal)) reasons.push('この食事区分には対応していません')
  if (recipe.minutes > limit) reasons.push(`調理時間の上限（${limit}分）を超えます`)
  if (recipe.tools.some((tool) => !state.settings.tools.includes(tool))) reasons.push('使える調理器具が足りません')
  if (foodIds().some((food) => exclusions.has(food) && recipe.grams[food])) reasons.push('食材の除外設定に該当します')
  return reasons
}

export function availableRecipes(state: State, slot: Slot) {
  return recipes.filter((recipe) => primaryRecipe(recipe) && constraints(state, slot, recipe).length === 0)
}

function seededOrder(seed: string) {
  let result = 2166136261
  for (const char of seed) result = Math.imul(result ^ char.charCodeAt(0), 16777619)
  return result >>> 0
}

export function propose(state: State, slot: Slot, alternate = false, today = slot.date, previouslySuggested: readonly string[] = []) {
  const candidates = availableRecipes(state, slot)
    .filter((recipe) => !alternate || recipe.id !== slot.recipeId)
  const start = weekStarting(slot.date)
  const end = addDays(start, 6)
  const planned = state.slots.filter((item) => item.date >= (today < start ? today : start) && item.date <= end &&
    (item.date !== slot.date || item.meal !== slot.meal)).flatMap((item) => {
      const recipe = plannedRecipe(state, item)
      return recipe ? [{ slot: item, recipe }] : []
    })
  const context = scoreContext(state, slot, planned, today)
  const candidatesWithScores = candidates.map((recipe) => ({ recipe, stats: scoreRecipe(state, slot, recipe, context) }))
    .filter(({ stats }) => stats.dailyExcess <= comparisonTolerance)
  const minMissing = Math.min(...candidatesWithScores.map(({ stats }) => stats.dailyMissing))
  const comparable = candidatesWithScores.filter(({ stats }) => stats.dailyMissing === minMissing)
  const costsComparable = comparable.every(({ stats }) => stats.cost !== null)
  const maxCost = Math.max(1, ...comparable.map(({ stats }) => stats.cost ?? 0))
  const ranked = comparable.map(({ recipe, stats }) => {
    const metrics = { ...stats, price: costsComparable ? 1 - (stats.cost ?? 0) / maxCost : 0 }
    return {
      recipe,
      points: scoreKeys.reduce((total, key) => total + (state.settings.plannerWeights?.[key] ?? scoreWeights[key]) * metrics[key], 0),
      order: seededOrder(slot.date + slot.meal + recipe.id),
    }
  }).sort((a, b) => b.points - a.points || a.order - b.order)
  // Rotate only within the same safety-eligible and nutrition-comparable pool.
  // With no session history, weekly generation and existing callers are unchanged.
  return (ranked.find(({recipe})=>!previouslySuggested.includes(recipe.id))??ranked[0])?.recipe
}

function withComponents(state: State, slot: Slot, recipe: Recipe, today: string): Slot {
  let selected: Slot = { ...slot, recipeId: recipe.id, componentIds: [] }
  if (recipe.category !== 'main') return selected
  const start = weekStarting(slot.date)
  const end = addDays(start,6)
  const others = state.slots.filter((item) => item.date >= (today < start ? today : start) && item.date <= end &&
    (item.date !== slot.date || item.meal !== slot.meal)).flatMap((item) => {
    const recipe = plannedRecipe(state, item)
    return recipe ? [{ slot: item, recipe }] : []
  })
  const context = scoreContext(state, slot, others, today)
  const dailyMissing = scoreRecipe(state, selected, recipe, context).dailyMissing
  // Add the staple first, then select a side and soup that fit the same constraints.
  const categories = ['staple', ...componentCategories.filter((category) => category !== 'staple')]
  for (const category of categories) {
    const options = recipes.filter((dish) => dish.category === category).flatMap((dish) => {
      const candidate = { ...selected, componentIds: [...selected.componentIds ?? [], dish.id] }
      if (constraints(state, candidate, recipe).length) return []
      const stats = scoreRecipe(state, candidate, recipe, context)
      if (stats.dailyExcess > comparisonTolerance || stats.dailyMissing > dailyMissing) return []
      return [{ candidate, stats }]
    })
    const points = componentPoints(options.map(option => option.stats), state.settings.plannerWeights?.price ?? scoreWeights.price)
    const ranked = options.map((option, index) => ({ ...option, points: points[index]! }))
      .sort((first, second) => second.points - first.points)
    if (ranked[0]) selected = ranked[0].candidate
  }
  return selected
}

// Explicit whole-menu request; keep manually selected dishes intact unless the caller opts in.
// Safety constraints and scoring are shared with weekly proposals.
export function proposeMenu(state: State, slot: Slot, today = slot.date): Slot | undefined {
  if (slot.fixed || slot.preparation || slot.date < today || !portions(state,slot).total) return undefined
  const clean = { ...slot, componentIds: [] }
  const recipe = propose(state, clean, false, today)
  if (!recipe) return undefined
  const selected = withComponents(state, clean, recipe, today)
  // A new whole-menu proposal always requires fresh guest approval.
  return { ...selected, externalPlan: undefined, guestsApprovedFor: undefined }
}

function weekEntries(state: State, start: string) {
  const days = new Set(weekDates(start))
  return state.slots.filter((slot) => days.has(slot.date)).flatMap((slot) => {
    const recipe = plannedRecipe(state, slot)
    return recipe ? [{ slot, recipe }] : []
  })
}

export function fillWeek(state: State, start: string, today: string) {
  let next = state
  const added: Slot[] = []
  let missing = 0
  for (const date of weekDates(start).filter((date) => date >= today)) {
    for (const meal of meals) {
      const slot = getSlot(next, date, meal)
      if (!slot.fixed && !slot.preparation && !slot.recipeId && portions(next, slot).total > 0) {
        const recipe = propose(next, slot, false, today)
        if (recipe) {
          const selected = withComponents(next, slot, recipe, today)
          next = saveSlot(next, selected)
          added.push(selected)
        } else {
          missing++
        }
      }
    }
  }

  let evaluation = evaluateWeek(next, weekEntries(next, start), start, today)
  for (const slot of added) {
    if (slot.guests) continue
    const primary = resolveSlotRecipe(slot)
    const alternative = propose(next, { ...slot, componentIds: [] }, true, today)
    const alternatives = [
      ...(alternative ? [withComponents(next, slot, alternative, today)] : []),
      ...(primary && slot.componentIds?.length ? [{ ...slot, componentIds: [] }] : []),
    ]
    for (const candidate of alternatives) {
      const evaluated = saveSlot(next, candidate)
      const result = evaluateWeek(evaluated, weekEntries(evaluated, start), start, today)
      const reducesComponents = (candidate.componentIds?.length ?? 0) < (slot.componentIds?.length ?? 0)
      if (reducesComponents && result.dailyExcess >= evaluation.dailyExcess) continue
      if (improvesWeek(result, evaluation)) {
        evaluation = result
        next = evaluated
      }
    }
  }
  return { state: next, filled: added.length, missing }
}

export function plannedRecipe(state: State, slot: Slot) {
  const recipe = resolveSlotRecipe(slot)
  return recipe && (slot.preparation ||
    (constraints(state, slot, recipe).length === 0 && (!slot.guests || slot.guestsApprovedFor === recipe.id)))
    ? combineMenu(recipe, slot.componentIds) : undefined
}
