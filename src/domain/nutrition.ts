import { eligibleSnackPlans } from './snackPlans'
import { snackPlanTotal } from './snackNutrition'
export { nutrients, nutrientLabels, nutrientAmount, totalNutrient, type Nutrient } from './composition'
import { meals, type Recipe } from './catalog'
import { totalNutrient } from './composition'
import { combinedTotal, externalTotal } from './externalMeals'
import { targetNutrients } from './targets'
import {activityTarget} from './activity'
import { groupByDate, weekDates } from './dates'
import { getAttendance, getSlot, membersOn, portions, type Member, type State } from './state'
import { plannedRecipe } from '../planner/planner'

export function nutritionWeek(state: State, start: string, today: string, member: Member) {
  const actual: { recipe: Recipe; servings: number; date: string }[] = []
  const planned: typeof actual = []
  let due = 0
  let unrecorded = 0
  const dates = weekDates(start)
  for (const date of dates) {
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
  const snacks = eligibleSnackPlans(state,member,start,dates.at(-1)!,today)
  const mealDays = groupByDate([...actual,...planned])
  const externalDays = groupByDate((member.externalMeals??[]).filter(row=>row.date<=today))
  const snackDays = groupByDate(snacks)
  const dailyLimitAlerts = dates.flatMap((date) => targetNutrients.flatMap((nutrient) => {
    const target = activityTarget(member,nutrient,date)
    if (!target || !('max' in target)) return []
    const total = combinedTotal(combinedTotal(totalNutrient(mealDays.get(date)??[], nutrient),externalTotal(externalDays.get(date)??[],nutrient)),snackPlanTotal(snackDays.get(date)??[],nutrient))
    return total.value !== null && total.value > target.max ? [{ date, nutrient, amount: total.value, limit: target.max }] : []
  }))
  return { actual, planned, snacks, due, unrecorded, dailyLimitAlerts }
}
