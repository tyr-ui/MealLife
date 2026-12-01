import { eligibleSnackPlans } from './snackPlans'
import { snackPlanTotal } from './snackNutrition'
export { nutrients, nutrientLabels, nutrientAmount, totalNutrient, type Nutrient } from './composition'
import { meals, type Recipe } from './catalog'
import { totalNutrient } from './composition'
import { combinedTotal, externalTotal } from './externalMeals'
import { targetNutrients } from './targets'
import {activityTarget} from './activity'
import { weekDates } from './dates'
import { getAttendance, getSlot, membersOn, portions, type Member, type State } from './state'
import { plannedRecipe } from '../planner/planner'

export function nutritionWeek(state: State, start: string, today: string, member: Member) {
  const actual: { recipe: Recipe; servings: number; date: string }[] = []
  const planned: typeof actual = []
  let due = 0
  let unrecorded = 0
  for (const date of weekDates(start)) {
    for (const meal of meals) {
      const slot = getSlot(state, date, meal)
      const recipe = plannedRecipe(state, slot)
      const servings = portions(state, slot).people[member.id]
      const expected = slot.preparation?.expected?.includes(member.id) ??
        (membersOn(state, date).some(({ id }) => id === member.id) && getAttendance(slot, member).status !== 'off')
      if (date <= today && (servings || expected)) {
        due++
        if (recipe && servings && slot.preparation?.eatenBy.includes(member.id)) actual.push({ recipe, servings, date })
        else unrecorded++
      }
      if (date >= today && recipe && servings && !slot.preparation?.eatenBy.includes(member.id)) {
        planned.push({ recipe, servings, date })
      }
    }
  }
  const snacks = eligibleSnackPlans(state,member,start,weekDates(start).at(-1)!,today)
  const dailyLimitAlerts = weekDates(start).flatMap((date) => targetNutrients.flatMap((nutrient) => {
    const target = activityTarget(member,nutrient,date)
    if (!target || !('max' in target)) return []
    const total = combinedTotal(combinedTotal(totalNutrient([...actual, ...planned].filter((entry) => entry.date === date), nutrient),externalTotal((member.externalMeals??[]).filter(row=>row.date===date&&row.date<=today),nutrient)),snackPlanTotal(snacks.filter(row=>row.date===date),nutrient))
    return total.value !== null && total.value > target.max ? [{ date, nutrient, amount: total.value, limit: target.max }] : []
  }))
  return { actual, planned, snacks, due, unrecorded, dailyLimitAlerts }
}
