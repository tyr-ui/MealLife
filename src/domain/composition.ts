import composition from '../../data/food-composition.json' with { type: 'json' }
import { foodIds, foods, type FoodId, type Recipe } from './catalog'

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
