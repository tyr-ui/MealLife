import { describe, expect, it } from 'vitest'
import { nutrientAmount, totalNutrient } from '../src/domain/composition'
import type { Recipe } from '../src/domain/catalog'

const makeRecipe = (grams: Recipe['grams']): Recipe => ({
  id: 'dummy-recipe',
  name: '架空レシピ',
  meals: ['dinner'],
  minutes: 10,
  tools: ['コンロ'],
  description: '架空レシピ',
  grams,
  steps: ['架空手順'],
})

describe('栄養成分計算の境界条件', () => {
  it('nutrientAmountは100g基準値に対して0gで0、任意gで比例計算する', () => {
    const per100 = nutrientAmount('milk', 'kcal', 100)
    expect(per100).not.toBeNull()
    expect(nutrientAmount('milk', 'kcal', 0)).toBe(0)
    expect(nutrientAmount('milk', 'kcal', 250)).toBeCloseTo((per100 as number) * 2.5, 10)
  })

  it('totalNutrientは空配列およびknownが0件のときvalueをnull・missingを0または欠損数で返す', () => {
    expect(totalNutrient([], 'kcal')).toEqual({ value: null, missing: 0 })

    const zeroGramsRecipe = makeRecipe({ milk: 0, rice: 0 })
    expect(totalNutrient([{ recipe: zeroGramsRecipe, servings: 2 }], 'kcal')).toEqual({
      value: null,
      missing: 0,
    })
  })

  it('totalNutrientは既知量と欠損を混ぜても既知分だけを合計する', () => {
    const known = nutrientAmount('rice', 'iron', 150)
    expect(known).not.toBeNull()
    expect(nutrientAmount('yogurt', 'iron', 100)).toBeNull()
    expect(totalNutrient([{ recipe: makeRecipe({ rice: 150, yogurt: 100 }), servings: 1 }], 'iron')).toEqual({ value: known, missing: 1 })
  })
})
