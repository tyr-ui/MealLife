import { describe, expect, it } from 'vitest'
import { activeEnergyDifference, parseHealthActivity } from './healthActivity'

const today = '2026-12-01'
const row = { version: 1, date: today, steps: 8500, activeKcal: 420.4 }
const parse = (input: unknown) => parseHealthActivity(JSON.stringify(input), today)

describe('daily health activity summary', () => {
  it('accepts only the minimal aggregate and preserves missing values', () => {
    expect(parse(row)).toEqual(row)
    expect(parse({ ...row, steps: null }).steps).toBeNull()
    expect(parse({ ...row, activeKcal: null }).activeKcal).toBeNull()
    expect(parse({ ...row, steps: 0 }).steps).toBe(0)
  })
  it('rejects future dates, invalid measurements and unrelated health data', () => {
    for (const input of [
      { ...row, date: '2026-12-02' }, { ...row, date: '2026-02-30' },
      { ...row, steps: null, activeKcal: null }, { ...row, steps: -1 },
      { ...row, steps: 2.5 }, { ...row, activeKcal: -1 }, { ...row, activeKcal: 20001 },
      { ...row, activeKcal: '420' }, { ...row, heartRate: 80 }, { ...row, version: 2 },
    ]) expect(() => parse(input)).toThrow()
    expect(() => parseHealthActivity(' '.repeat(4001), today)).toThrow()
  })
  it('only compares the provided baseline, with no automatic calorie adjustment', () => {
    expect(activeEnergyDifference(parse(row), '300')).toBe(120)
    expect(activeEnergyDifference(parse(row), '500')).toBe(-80)
    expect(activeEnergyDifference(parse(row), '')).toBeNull()
    expect(activeEnergyDifference(parse(row), '-1')).toBeNull()
    expect(activeEnergyDifference(parse({ ...row, activeKcal: null }), '300')).toBeNull()
  })
  it('distinguishes a measured zero from missing active energy and a zero baseline', () => {
    const zero = parse({ ...row, steps: null, activeKcal: 0 })
    expect(zero.activeKcal).toBe(0)
    expect(activeEnergyDifference(zero, '300')).toBe(-300)
    expect(activeEnergyDifference(zero, '0')).toBe(0)
    expect(activeEnergyDifference(parse(row), '0')).toBe(420)
    expect(activeEnergyDifference(parse({ ...row, activeKcal: null }), '0')).toBeNull()
    expect(activeEnergyDifference(zero, '   ')).toBeNull()
  })
})
