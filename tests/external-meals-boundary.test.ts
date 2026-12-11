import { describe, expect, it } from 'vitest'
import { foodIds } from '../src/domain/catalog'
import { nutrients } from '../src/domain/composition'
import {
  combinedTotal,
  externalKinds,
  externalMealSchema,
  externalMealsSchema,
  externalTotal,
  type ExternalMeal,
} from '../src/domain/externalMeals'

const makeUuid = (n: number) => `11111111-2222-4333-8444-${String(n).padStart(12, '0')}`
const existingFoodId = foodIds()[0]!
const firstNutrient = nutrients[0]!
const secondNutrient = nutrients[1]!

describe('外食・間食記録の境界条件', () => {
  it('externalMealSchemaはtitle・date・kindと余分なキーの境界を検証する', () => {
    const title100 = '定'.repeat(100)
    for (const kind of externalKinds) {
      const parsed = externalMealSchema.parse({
        id: makeUuid(1),
        date: '2026-04-15',
        title: `  ${title100}  `,
        kind,
        accuracy: 'label',
        amounts: {},
      })
      expect(parsed.title).toBe(title100)
      expect(parsed.kind).toBe(kind)
    }

    expect(externalMealSchema.safeParse({
      id: makeUuid(1),
      date: '2026-04-15',
      title: '   \u3000 ',
      kind: 'restaurant',
      accuracy: 'estimate',
      amounts: {},
    }).success).toBe(false)

    expect(externalMealSchema.safeParse({
      id: makeUuid(1),
      date: '2026-04-15',
      title: '定'.repeat(101),
      kind: 'restaurant',
      accuracy: 'estimate',
      amounts: {},
    }).success).toBe(false)

    expect(externalMealSchema.safeParse({
      id: makeUuid(1),
      date: '2026-02-30',
      title: '架空ランチ',
      kind: 'restaurant',
      accuracy: 'estimate',
      amounts: {},
    }).success).toBe(false)

    expect(externalMealSchema.safeParse({
      id: makeUuid(1),
      date: '2026-04-15',
      title: '架空ランチ',
      kind: 'home',
      accuracy: 'estimate',
      amounts: {},
    }).success).toBe(false)

    expect(externalMealSchema.safeParse({
      id: makeUuid(1),
      date: '2026-04-15',
      title: '架空ランチ',
      kind: 'restaurant',
      accuracy: 'estimate',
      amounts: {},
      note: 'extra',
    }).success).toBe(false)
  })

  it('stockUseはsnackのみ許可され、gramsは10から250の0.25刻みを受け付ける', () => {
    for (const grams of [10, 10.25, 250]) {
      expect(externalMealSchema.safeParse({
        id: makeUuid(2),
        date: '2026-04-15',
        title: '架空補食',
        kind: 'snack',
        stockUse: { foodId: existingFoodId, grams },
        accuracy: 'label',
        amounts: { [firstNutrient]: 120 },
      }).success).toBe(true)
    }

    const nonSnack = externalMealSchema.safeParse({
      id: makeUuid(3),
      date: '2026-04-15',
      title: '架空外食',
      kind: 'restaurant',
      stockUse: { foodId: existingFoodId, grams: 50 },
      accuracy: 'estimate',
      amounts: {},
    })
    expect(nonSnack.success).toBe(false)
    if (!nonSnack.success) {
      expect(nonSnack.error.issues.map(i => i.message)).toContain('在庫連携は補食記録のみ対応します。')
    }

    for (const badGrams of [9.75, 250.25, 10.1]) {
      expect(externalMealSchema.safeParse({
        id: makeUuid(4),
        date: '2026-04-15',
        title: '架空補食',
        kind: 'snack',
        stockUse: { foodId: existingFoodId, grams: badGrams },
        accuracy: 'label',
        amounts: {},
      }).success).toBe(false)
    }

    expect(externalMealSchema.safeParse({
      id: makeUuid(5),
      date: '2026-04-15',
      title: '架空補食',
      kind: 'snack',
      stockUse: { foodId: 'non_existent_food', grams: 50 },
      accuracy: 'label',
      amounts: {},
    }).success).toBe(false)
  })

  it('amountsの範囲・未知キーとexternalMealsSchemaの365件上限・ID重複を検証する', () => {
    expect(externalMealSchema.safeParse({
      id: makeUuid(10),
      date: '2026-04-15',
      title: '架空惣菜',
      kind: 'convenience',
      accuracy: 'label',
      amounts: { [firstNutrient]: 0, [secondNutrient]: 20000 },
    }).success).toBe(true)

    expect(externalMealSchema.safeParse({
      id: makeUuid(11),
      date: '2026-04-15',
      title: '架空惣菜',
      kind: 'convenience',
      accuracy: 'label',
      amounts: { [firstNutrient]: -0.01 },
    }).success).toBe(false)

    expect(externalMealSchema.safeParse({
      id: makeUuid(12),
      date: '2026-04-15',
      title: '架空惣菜',
      kind: 'convenience',
      accuracy: 'label',
      amounts: { [firstNutrient]: 20000.01 },
    }).success).toBe(false)

    expect(externalMealSchema.safeParse({
      id: makeUuid(13),
      date: '2026-04-15',
      title: '架空惣菜',
      kind: 'convenience',
      accuracy: 'label',
      amounts: { unknownNutrient: 10 },
    }).success).toBe(false)

    const rows365 = Array.from({ length: 365 }, (_, index) => ({
      id: makeUuid(100 + index),
      date: '2026-04-15',
      title: `架空記録${index}`,
      kind: 'other' as const,
      accuracy: 'estimate' as const,
      amounts: {},
    }))
    expect(externalMealsSchema.safeParse(rows365).success).toBe(true)

    const rows366 = [
      ...rows365,
      { ...rows365[0]!, id: makeUuid(999) },
    ]
    expect(externalMealsSchema.safeParse(rows366).success).toBe(false)

    const duplicated = externalMealsSchema.safeParse([
      rows365[0]!,
      { ...rows365[0]!, title: '重複ID記録' },
    ])
    expect(duplicated.success).toBe(false)
    if (!duplicated.success) {
      expect(duplicated.error.issues.map(i => i.message)).toContain('同じ記録IDが重複しています。')
    }
  })

  it('externalTotalとcombinedTotalはknown・missing・nullの組み合わせを正しく合算する', () => {
    const emptyRows: ExternalMeal[] = []
    expect(externalTotal(emptyRows, firstNutrient)).toEqual({ value: null, missing: 0 })

    const allMissing: ExternalMeal[] = [
      { id: makeUuid(20), date: '2026-04-15', title: '未入力A', kind: 'other', accuracy: 'estimate', amounts: {} },
      { id: makeUuid(21), date: '2026-04-15', title: '未入力B', kind: 'other', accuracy: 'estimate', amounts: {} },
    ]
    expect(externalTotal(allMissing, firstNutrient)).toEqual({ value: null, missing: 2 })

    const zeroAndMissing: ExternalMeal[] = [
      { id: makeUuid(22), date: '2026-04-15', title: 'ゼロ値', kind: 'snack', accuracy: 'label', amounts: { [firstNutrient]: 0 } },
      allMissing[0]!,
    ]
    expect(externalTotal(zeroAndMissing, firstNutrient)).toEqual({ value: 0, missing: 1 })

    const mixed: ExternalMeal[] = [
      { id: makeUuid(23), date: '2026-04-15', title: '記録1', kind: 'restaurant', accuracy: 'estimate', amounts: { [firstNutrient]: 320.5 } },
      { id: makeUuid(24), date: '2026-04-15', title: '記録2', kind: 'convenience', accuracy: 'label', amounts: { [firstNutrient]: 180 } },
      allMissing[0]!,
    ]
    expect(externalTotal(mixed, firstNutrient)).toEqual({ value: 500.5, missing: 1 })

    expect(combinedTotal({ value: null, missing: 1 }, { value: null, missing: 2 })).toEqual({ value: null, missing: 3 })
    expect(combinedTotal({ value: null, missing: 1 }, { value: 0, missing: 0 })).toEqual({ value: 0, missing: 1 })
    expect(combinedTotal({ value: 300, missing: 0 }, { value: null, missing: 2 })).toEqual({ value: 300, missing: 2 })
    expect(combinedTotal({ value: 450, missing: 1 }, { value: 500.5, missing: 1 })).toEqual({ value: 950.5, missing: 2 })
  })
})
