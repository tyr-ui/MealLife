import { describe, expect, it } from 'vitest'
import { stockGrams, stockMeasurement } from '../src/domain/units'

describe('単位換算と在庫計測の境界条件', () => {
  it('数量が0・負数・NaN・Infinityのときの境界挙動を検証する', () => {
    const zeroGrams = stockGrams('rice' as never, 0, 'g')
    expect(zeroGrams).toEqual({ grams: 0 })
    expect('measurement' in zeroGrams).toBe(false)

    expect(stockGrams('egg' as never, 0, '個', 50)).toEqual({ grams: 0, measurement: undefined })
    expect(() => stockGrams('egg' as never, 0, '個')).toThrow('1単位当たり')

    for (const invalid of [-1, -0.01, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => stockGrams('rice' as never, invalid, 'g')).toThrow('数量を確認してください。')
      expect(() => stockGrams('egg' as never, invalid, '個', 50)).toThrow('数量を確認してください。')
    }
  })

  it('換算係数の未指定・0・負数・非有限数とoilのml特例を検証する', () => {
    for (const invalidConversion of [undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => stockGrams('egg' as never, 2, '個', invalidConversion)).toThrow('1単位当たり')
    }

    expect(() => stockGrams('water' as never, 100, 'ml')).toThrow('1単位当たり')

    expect(stockGrams('oil' as never, 100, 'ml', 50)).toEqual({
      grams: 91,
      measurement: { unit: 'ml', amount: 100, gramsPerUnit: 0.91, source: 'mext' },
    })
    expect(stockGrams('oil' as never, 1, '本', 500)).toEqual({
      grams: 500,
      measurement: { unit: '本', amount: 1, gramsPerUnit: 500, source: 'label' },
    })
  })

  it('0.25g単位の丸め境界と換算後の最小値未満エラーを検証する', () => {
    expect(stockGrams('salt' as never, 1, '袋', 0.125)).toEqual({
      grams: 0.25,
      measurement: { unit: '袋', amount: 1, gramsPerUnit: 0.125, source: 'label' },
    })
    expect(() => stockGrams('salt' as never, 1, '袋', 0.124)).toThrow('換算後の量が小さすぎます')

    expect(stockGrams('salt' as never, 1, '袋', 0.374).grams).toBe(0.25)
    expect(stockGrams('salt' as never, 1, '袋', 0.375).grams).toBe(0.5)
    // Conversion alone does not establish whether a quantity can be persisted.
    expect(stockGrams('salt', 0.01, 'g')).toEqual({ grams: 0.01 })
  })

  it('stockMeasurementスキーマの上限・下限・列挙値・余分なキーを検証する', () => {
    const validMax = { unit: 'パック', amount: 1_000_000, gramsPerUnit: 1_000_000, source: 'label' }
    expect(stockMeasurement.safeParse(validMax).success).toBe(true)

    expect(stockMeasurement.safeParse({ ...validMax, amount: 0 }).success).toBe(false)
    expect(stockMeasurement.safeParse({ ...validMax, amount: 1_000_001 }).success).toBe(false)
    expect(stockMeasurement.safeParse({ ...validMax, gramsPerUnit: 0 }).success).toBe(false)
    expect(stockMeasurement.safeParse({ ...validMax, gramsPerUnit: 1_000_001 }).success).toBe(false)
    expect(stockMeasurement.safeParse({ ...validMax, unit: 'kg' }).success).toBe(false)
    expect(stockMeasurement.safeParse({ ...validMax, source: 'manual' }).success).toBe(false)
    expect(stockMeasurement.safeParse({ ...validMax, extra: 'unexpected' }).success).toBe(false)
  })
})
