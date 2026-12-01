import { meals, type FoodId, type Recipe } from './catalog'
import { eligibleSnackPlans } from './snackPlans'
import { portions, recipeAmounts, type Slot, type State } from './state'

export function collectDemands(state: State, entries: { slot: Slot; recipe: Recipe }[], start: string, end: string, today: string) {
  const demands: { date: string; amounts: Partial<Record<FoodId,number>>; order: number }[] = []
  for (const {slot,recipe} of entries) {
    if (slot.date < start || slot.date < today || slot.date > end || slot.preparation) continue
    demands.push({date:slot.date, amounts:recipeAmounts(recipe.grams,portions(state,slot).total),order:meals.indexOf(slot.meal)})
  }
  for (const member of state.members) {
    for (const row of eligibleSnackPlans(state,member,start,end,today)) {
      demands.push({date:row.date,amounts:{[row.foodId]:row.grams},order:meals.length})
    }
  }
  return demands.sort((a,b)=>a.date.localeCompare(b.date)||a.order-b.order)
}
