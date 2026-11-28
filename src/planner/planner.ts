import { allergenFoods, combineMenu, findRecipe, foodIds, meals, primaryRecipe, recipes, type FoodId, type Recipe } from '../domain/catalog'
import { addDays, weekDates } from '../domain/dates'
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

export function propose(state: State, slot: Slot, alternate = false) {
  const candidates = availableRecipes(state, slot)
    .filter((recipe) => !alternate || recipe.id !== slot.recipeId)
  const recent = state.slots.filter((item) => item.date >= addDays(slot.date, -3) &&
    item.date <= addDays(slot.date, 3) && (item.date !== slot.date || item.meal !== slot.meal))
  const ranked = candidates.map((recipe) => ({
    recipe,
    repeats: recent.filter((item) => item.recipeId === recipe.id).length,
    preference: (state.recipePreferences?.[recipe.id]?.favorite ? 5 : 0) + (state.recipePreferences?.[recipe.id]?.rating ?? 0),
    order: seededOrder(slot.date + slot.meal + recipe.id),
  })).sort((a, b) => a.repeats - b.repeats || b.preference - a.preference || a.order - b.order)
  return ranked[0]?.recipe
}

export function fillWeek(state: State, start: string, today: string) {
  let next = state
  let filled = 0
  let missing = 0
  for (const date of weekDates(start).filter((date) => date >= today)) {
    for (const meal of meals) {
      const slot = getSlot(next, date, meal)
      if (!slot.fixed && !slot.preparation && !slot.recipeId && portions(next, slot).total > 0) {
        const recipe = propose(next, slot)
        if (recipe) {
          next = saveSlot(next, { ...slot, recipeId: recipe.id })
          filled++
        } else {
          missing++
        }
      }
    }
  }
  return { state: next, filled, missing }
}

export function plannedRecipe(state: State, slot: Slot) {
  const recipe = findRecipe(slot.recipeId)
  return recipe && (slot.preparation ||
    (constraints(state, slot, recipe).length === 0 && (!slot.guests || slot.guestsApprovedFor === recipe.id)))
    ? combineMenu(recipe, slot.componentIds) : undefined
}
