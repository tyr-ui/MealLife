import { addDays } from '../domain/dates'
import type { Slot, State } from '../domain/state'
import type { Recipe } from '../domain/catalog'

export function validCookingMinutes(value: number | undefined) {
  return value === undefined || (Number.isInteger(value) && value >= 1 && value <= 480)
}

function key(recipeId: string, components: readonly string[], servings: number) {
  return JSON.stringify([recipeId,[...components].sort(),servings])
}

export function cookingTimeEvidence(state: State, today: string) {
  const byMenu = new Map<string,number[]>()
  const start = addDays(today,-56)
  let count = 0
  for (const slot of state.slots) {
    const prep = slot.preparation
    const minutes = prep?.actualMinutes
    if (!prep || minutes === undefined || !validCookingMinutes(minutes) || slot.date < start || slot.date >= today ||
        !slot.recipeId || slot.externalPlan || slot.guests) continue
    const servings = Object.values(prep.people).reduce((sum,n)=>sum+n,0)
    if (!servings) continue
    const id = key(slot.recipeId,slot.componentIds ?? [],servings)
    const values = byMenu.get(id) ?? []
    values.push(minutes)
    byMenu.set(id,values)
    count++
  }
  return { byMenu, count }
}

export function estimatedCookingTime(recipe: Recipe, slot: Slot, servings: number, evidence: ReturnType<typeof cookingTimeEvidence>, enabled: boolean) {
  if (!enabled || slot.guests || slot.externalPlan) return { minutes: recipe.minutes, count: 0 }
  const values = evidence.byMenu.get(key(recipe.id,slot.componentIds ?? [],servings)) ?? []
  if (values.length < 3) return { minutes:recipe.minutes,count:values.length }
  const sorted = [...values].sort((a,b)=>a-b)
  const middle = Math.floor(sorted.length/2)
  const median = sorted.length%2 ? sorted[middle]! : (sorted[middle-1]!+sorted[middle]!)/2
  // Shrink towards catalog time and bound the influence of outliers.
  const ratio = Math.min(1.5,Math.max(0.75,(1+median/recipe.minutes)/2))
  return { minutes: Math.max(1,Math.round(recipe.minutes*ratio)),count:values.length }
}
