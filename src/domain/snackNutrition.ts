import { nutrientAmount, type Nutrient } from './composition'
import type { SnackPlan } from './snackPlans'

export function snackPlanTotal(rows: SnackPlan[], nutrient: Nutrient) {
  let value = 0
  let known = 0
  let missing = 0
  for (const row of rows) {
    const amount = nutrientAmount(row.foodId, nutrient, row.grams)
    if (amount === null) missing++
    else { value += amount; known++ }
  }
  return { value: known ? value : null, missing }
}
