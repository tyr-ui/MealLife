import { describe, expect, it } from 'vitest'
import { addDays, formatDay, groupByDate, todayJst, weekDates, weekStarting } from '../src/domain/dates'

describe('日付境界の計算', () => {
  it('addDaysがうるう日・平年2月末・年越し・月末・負の加算を正しく処理する', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01')
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')

    expect(addDays('2025-02-28', 1)).toBe('2025-03-01')
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28')

    expect(addDays('2025-12-31', 1)).toBe('2026-01-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2026-01-01', 0)).toBe('2026-01-01')

    expect(addDays('2026-04-30', 1)).toBe('2026-05-01')
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
  })

  it('weekStartingが月〜日の各曜日から同じ週の月曜日を返し、weekDatesが7日分を返す', () => {
    const dates = weekDates('2026-03-30')
    expect(dates).toEqual([
      '2026-03-30',
      '2026-03-31',
      '2026-04-01',
      '2026-04-02',
      '2026-04-03',
      '2026-04-04',
      '2026-04-05',
    ])
    for (const date of dates) {
      expect(weekStarting(date)).toBe('2026-03-30')
    }
    expect(weekStarting('2026-01-01')).toBe('2025-12-29')
    expect(weekStarting('2026-01-04')).toBe('2025-12-29')
  })

  it('formatDayとtodayJstが日本語の日付表示とYYYY-MM-DD形式を返す', () => {
    expect(formatDay('2026-01-05')).toBe('1月5日')
    expect(formatDay('2026-01-05', false)).toBe('1月5日')
    expect(formatDay('2026-01-05', true)).toBe('1月5日(月)')
    expect(formatDay('2024-02-29', true)).toBe('2月29日(木)')
    expect(todayJst()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('groupByDateが入力順と重複を保持し、空配列で空のMapを返す', () => {
    const empty = groupByDate([])
    expect(empty.size).toBe(0)

    const rows = [
      { date: '2026-05-02', label: 'A' },
      { date: '2026-05-01', label: 'B' },
      { date: '2026-05-02', label: 'A' },
      { date: '2026-05-02', label: 'C' },
    ]
    const grouped = groupByDate(rows)
    expect(Array.from(grouped.keys())).toEqual(['2026-05-02', '2026-05-01'])
    expect(grouped.get('2026-05-02')).toEqual([
      { date: '2026-05-02', label: 'A' },
      { date: '2026-05-02', label: 'A' },
      { date: '2026-05-02', label: 'C' },
    ])
    expect(grouped.get('2026-05-01')).toEqual([{ date: '2026-05-01', label: 'B' }])
  })
})
