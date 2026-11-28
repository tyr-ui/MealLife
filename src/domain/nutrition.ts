import composition from '../../data/food-composition.json'
import { foodIds, foods, meals, type FoodId, type Recipe } from './catalog'
import { weekDates } from './dates'
import { getAttendance, getSlot, membersOn, portions, type Member, type State } from './state'
import { plannedRecipe } from '../planner/planner'

export const nutrientLabels = {
  kcal: ['エネルギー', 'kcal'], protein: ['たんぱく質', 'g'], fat: ['脂質', 'g'], carb: ['炭水化物', 'g'],
  fiber: ['食物繊維', 'g'], salt: ['食塩相当量', 'g'], calcium: ['カルシウム', 'mg'],
  magnesium: ['マグネシウム', 'mg'], iron: ['鉄', 'mg'], zinc: ['亜鉛', 'mg'],
  vitaminA: ['ビタミンA（RAE）', 'µg'], vitaminC: ['ビタミンC', 'mg'],
} as const

export type Nutrient = keyof typeof nutrientLabels
export const nutrients = Object.keys(nutrientLabels) as Nutrient[]

export function nutrientAmount(food: FoodId, key: Nutrient, edibleGrams: number) {
  const row = composition[foods[food].code].per100g[key]
  return row.value === null ? null : row.value * edibleGrams / 100
}

export function totalNutrient(entries: { recipe: Recipe; servings: number }[], key: Nutrient) {
  let value = 0
  let missing = 0
  let known = 0
  for (const { recipe, servings } of entries) {
    for (const food of foodIds()) {
      const grams = recipe.grams[food]
      if (!grams) continue
      const amount = nutrientAmount(food, key, grams * servings)
      if (amount === null) missing++
      else {
        value += amount
        known++
      }
    }
  }
  return { value: known ? value : null, missing }
}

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
