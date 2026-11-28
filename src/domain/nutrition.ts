export { nutrients, nutrientLabels, nutrientAmount, totalNutrient, type Nutrient } from './composition'
import { meals, type Recipe } from './catalog'
import { weekDates } from './dates'
import { getAttendance, getSlot, membersOn, portions, type Member, type State } from './state'
import { plannedRecipe } from '../planner/planner'

export function nutritionWeek(state: State, start: string, today: string, member: Member) {
  const actual: { recipe: Recipe; servings: number }[] = []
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
        if (recipe && servings && slot.preparation?.eatenBy.includes(member.id)) actual.push({ recipe, servings })
        else unrecorded++
      }
      if (date >= today && recipe && servings && !slot.preparation?.eatenBy.includes(member.id)) {
        planned.push({ recipe, servings })
      }
    }
  }
  return { actual, planned, due, unrecorded }
}
