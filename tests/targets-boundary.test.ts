import { describe, expect, it } from 'vitest'
import { targetDeviation, targetsSchema, targetText, type Target } from '../src/domain/targets'

describe('栄養目標の境界条件', () => {
  it('amount境界（0.01と20000）を許容し、範囲外の値を拒否する', () => {
    expect(targetsSchema.safeParse({
      salt: { kind: 'min', min: 0.01 },
      kcal: { kind: 'max', max: 20_000 },
    }).success).toBe(true)
    expect(targetsSchema.safeParse({}).success).toBe(true)

    expect(targetsSchema.safeParse({ salt: { kind: 'min', min: 0 } }).success).toBe(false)
    expect(targetsSchema.safeParse({ salt: { kind: 'min', min: 0.009 } }).success).toBe(false)
    expect(targetsSchema.safeParse({ salt: { kind: 'min', min: -1 } }).success).toBe(false)
    expect(targetsSchema.safeParse({ kcal: { kind: 'max', max: 20_000.01 } }).success).toBe(false)
    expect(targetsSchema.safeParse({ kcal: { kind: 'max', max: Number.NaN } }).success).toBe(false)
  })

  it('rangeのmin=maxを許容し、min>max・余分なキー・未知の栄養素キーを拒否する', () => {
    expect(targetsSchema.safeParse({
      protein: { kind: 'range', min: 60, max: 60 },
    }).success).toBe(true)

    expect(targetsSchema.safeParse({
      protein: { kind: 'range', min: 60.01, max: 60 },
    }).success).toBe(false)

    expect(targetsSchema.safeParse({
      protein: { kind: 'min', min: 60, extra: 1 },
    }).success).toBe(false)

    expect(targetsSchema.safeParse({
      vitaminC: { kind: 'min', min: 100 },
    }).success).toBe(false)
  })

  it('targetDeviationはmin・max・rangeとdays倍を反映し、境界一致で0を返す', () => {
    const minTarget: Target = { kind: 'min', min: 100 }
    expect(targetDeviation(minTarget, 100)).toBe(0)
    expect(targetDeviation(minTarget, 150)).toBe(0)
    expect(targetDeviation(minTarget, 300, 3)).toBe(0)
    expect(targetDeviation(minTarget, 240, 3)).toBeCloseTo(0.2)
    expect(targetDeviation(minTarget, 0)).toBe(1)

    const maxTarget: Target = { kind: 'max', max: 100 }
    expect(targetDeviation(maxTarget, 100)).toBe(0)
    expect(targetDeviation(maxTarget, 50)).toBe(0)
    expect(targetDeviation(maxTarget, 200, 2)).toBe(0)
    expect(targetDeviation(maxTarget, 250, 2)).toBeCloseTo(0.25)

    const rangeTarget: Target = { kind: 'range', min: 50, max: 100 }
    expect(targetDeviation(rangeTarget, 100, 2)).toBe(0)
    expect(targetDeviation(rangeTarget, 200, 2)).toBe(0)
    expect(targetDeviation(rangeTarget, 75, 2)).toBeCloseTo(0.25)
    expect(targetDeviation(rangeTarget, 250, 2)).toBeCloseTo(0.25)
  })

  it('targetTextはmin・max・rangeの3種類を単位付きで整形する', () => {
    expect(targetText({ kind: 'min', min: 60 }, 'g')).toBe('60 g以上')
    expect(targetText({ kind: 'max', max: 7.5 }, 'g')).toBe('7.5 g以下')
    expect(targetText({ kind: 'range', min: 1800, max: 2200 }, 'kcal')).toBe('1800〜2200 kcal')
  })
})
