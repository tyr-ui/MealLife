import { meals, type Meal, type FoodId } from './catalog'
import { addDays } from './dates'
import { todayShortfalls } from './inventory'
import { getSlot, portions, type State } from './state'
import { eligibleSnackPlans } from './snackPlans'
import { plannedRecipe } from '../planner/planner'

export function homeReminders(state: State, today: string) {
  const near = addDays(today, 3)
  const expired = state.lots.filter(lot => lot.grams !== 0 && lot.expiry && lot.expiry.date < today)
    .sort((a,b) => a.expiry!.date.localeCompare(b.expiry!.date))
  const expiring = state.lots.filter(lot => lot.grams !== 0 && lot.expiry && lot.expiry.date >= today && lot.expiry.date <= near)
    .sort((a,b) => a.expiry!.date.localeCompare(b.expiry!.date))
  const mealsToCheck: Meal[] = []
  const mealsToPrepare: Meal[] = []
  for (const meal of meals) {
    const slot = getSlot(state,today,meal)
    if (slot.preparation || !portions(state,slot).total) continue
    if (plannedRecipe(state,slot)) mealsToPrepare.push(meal)
    else mealsToCheck.push(meal)
  }
  const ending: { memberId: State['members'][number]['id']; foodId: FoodId; date: string }[] = []
  for (const member of state.members) {
    const latest = new Map<FoodId,string>()
    for (const row of eligibleSnackPlans(state,member,today,addDays(today,90),today)) {
      if (!latest.has(row.foodId) || latest.get(row.foodId)! < row.date) latest.set(row.foodId,row.date)
    }
    for (const [foodId,date] of latest) if (date <= addDays(today,7)) ending.push({memberId:member.id,foodId,date})
  }
  ending.sort((a,b)=>a.date.localeCompare(b.date))
  return { expired, expiring, shortages:todayShortfalls(state,today), mealsToCheck, mealsToPrepare, ending }
}
