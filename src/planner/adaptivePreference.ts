import { findRecipe, foodIds, type Recipe } from '../domain/catalog'
import { addDays } from '../domain/dates'
import type { State } from '../domain/state'

const historyDays = 56
const minimumRatedDishes = 3
const maximumAdjustment = 0.08

export function explicitPreference(state: State, recipeId: string) {
  const preference = state.recipePreferences?.[recipeId]
  return (Number(preference?.favorite ?? false) + (preference?.rating ?? 3) / 5) / 2
}

export function preferenceEvidence(state: State, today: string) {
  const start = addDays(today, -historyDays)
  const counts = new Map<string, number>()
  // Shared preparation records are the same on both devices; never infer
  // an individual's taste or disclose their private consumption history.
  for (const slot of state.slots) {
    if (slot.date < start || slot.date >= today || !slot.preparation || !slot.recipeId) continue
    if (!findRecipe(slot.recipeId)) continue
    counts.set(slot.recipeId, (counts.get(slot.recipeId) ?? 0) + 1)
  }
  const rated = [...counts].flatMap(([id, count]) => {
    const recipe = findRecipe(id)
    const rating = state.recipePreferences?.[id]?.rating
    return recipe && rating != null ? [{ recipe, rating, count }] : []
  })
  return { rated, preparedCount: [...counts.values()].reduce((sum, count) => sum + count, 0) }
}

function substantialIngredients(recipe: Recipe) {
  return foodIds().filter(id => (recipe.grams[id] ?? 0) >= 40)
}

export function learnedPreference(state: State, recipe: Recipe, evidence: ReturnType<typeof preferenceEvidence>) {
  const base = explicitPreference(state, recipe.id)
  const own = state.recipePreferences?.[recipe.id]
  if (!state.settings.adaptivePreference || own?.favorite || own?.rating != null || evidence.rated.length < minimumRatedDishes) {
    return { value: base, adjustment: 0, matches: 0 }
  }
  const ingredients = substantialIngredients(recipe)
  const matching = evidence.rated.filter(row => row.recipe.id !== recipe.id &&
    substantialIngredients(row.recipe).some(id => ingredients.includes(id)))
  if (matching.length < 2) return { value: base, adjustment: 0, matches: matching.length }
  // Repeated cooking increases evidence confidence slightly, but is not a
  // positive preference by itself. Cap each dish's influence.
  const weighted = matching.reduce((sum, row) => sum + ((row.rating - 3) / 2) * Math.min(3, row.count), 0)
  const weight = matching.reduce((sum, row) => sum + Math.min(3, row.count), 0)
  const adjustment = maximumAdjustment * weighted / weight
  return { value: Math.max(0, Math.min(1, base + adjustment)), adjustment, matches: matching.length }
}
