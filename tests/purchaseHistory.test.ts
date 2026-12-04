import { describe, expect, it } from 'vitest'
import { weeklyPurchaseHistory } from '../src/domain/purchaseHistory'
import type { Lot } from '../src/domain/state'

function lot(id: string, at: string, spent: number | null, source: Lot['source'] = 'purchase'): Lot {
  return { id, at, source, location: '冷蔵', foodId: 'tofu', grams: 100, measured: true, expiry: null, opened: null, purchase: { grams: 100, spent, storeId: null } }
}

describe('weekly purchase history', () => {
  it('uses inclusive Tokyo week boundaries and keeps order, zero and missing purchases distinct', () => {
    const lots = [
      lot('week-start', '2026-11-29T15:00:00Z', 98),
      lot('prev-week', '2026-11-29T14:59:59Z', 40),
      lot('week-end', '2026-12-06T14:59:59Z', null),
      lot('next-week', '2026-12-06T15:00:00Z', 99),
      lot('first-tie', '2026-12-03T12:00:00Z', 0),
      lot('second-tie', '2026-12-03T12:00:00Z', 100),
      lot('manual', '2026-12-02T00:00:00Z', 50, 'manual'),
    ]
    const originalOrder = [...lots]
    const { records, spent, missingAmountCount } = weeklyPurchaseHistory(lots, '2026-11-30')
    expect(records.map(record => record.id)).toEqual(['week-end', 'first-tie', 'second-tie', 'week-start'])
    expect(spent).toBe(198)
    expect(missingAmountCount).toBe(1)
    expect(lots).toEqual(originalOrder)
    expect(records[0]).toBe(lots[2])
  })
})
