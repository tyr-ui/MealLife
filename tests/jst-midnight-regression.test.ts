import { describe, expect, it } from 'vitest'
import { todayJst, addDays, weekStarting } from '../src/domain/dates'

describe('日本時間の日付切替', () => {
  it.each([
    ['2026-12-31T14:59:59.999Z', '2026-12-31'],
    ['2026-12-31T15:00:00.000Z', '2027-01-01'],
    ['2024-02-28T14:59:59.999Z', '2024-02-28'],
    ['2024-02-28T15:00:00.000Z', '2024-02-29'],
    ['2024-02-29T15:00:00.000Z', '2024-03-01'],
    ['2026-12-13T14:59:59.999Z', '2026-12-13'],
    ['2026-12-13T15:00:00.000Z', '2026-12-14'],
  ])('%s は日本時間で %s', (instant, expected) => {
    expect(todayJst(new Date(instant))).toBe(expected)
  })
  it('週境界の前後で献立の週開始日と翌日が一致する', () => {
    const before = todayJst(new Date('2026-12-13T14:59:59.999Z'))
    const after = todayJst(new Date('2026-12-13T15:00:00.000Z'))
    expect(addDays(before, 1)).toBe(after)
    expect(weekStarting(before)).toBe('2026-12-07')
    expect(weekStarting(after)).toBe('2026-12-14')
  })
})
