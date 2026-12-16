import { describe, expect, it } from 'vitest'
import { nutrientAmount, nutrientLabels, nutrients, totalNutrient } from '../src/domain/composition'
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
  it('nutrients一覧とnutrientLabelsのキーが1対1で対応している', () => {
    expect(nutrients).toEqual(Object.keys(nutrientLabels))
    expect(nutrients.length).toBeGreaterThan(0)
    for (const key of nutrients) {
      const [label, unit] = nutrientLabels[key]
      expect(label.length).toBeGreaterThan(0)
      expect(unit.length).toBeGreaterThan(0)
    }
  })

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

  it('totalNutrientはservings倍率に応じて合計値を比例計算する', () => {
    const recipe = makeRecipe({ milk: 100, rice: 150 })
    const single = totalNutrient([{ recipe, servings: 1 }], 'protein')
    const double = totalNutrient([{ recipe, servings: 2 }], 'protein')

    expect(single.value).not.toBeNull()
    expect(double.value).not.toBeNull()
    expect(double.value as number).toBeCloseTo((single.value as number) * 2, 10)
    expect(double.missing).toBe(single.missing)
  })
})
