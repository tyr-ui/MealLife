import { describe, expect, it } from 'vitest'
import { defaultState, stateSchema, type Lot } from './state'
import { recordStockSnack, snackAvailable } from './snackConsumption'
import { splitSharedState } from '../data/sharedState'
import { externalTotal } from './externalMeals'

const date = '2026-12-01'
const id = '11111111-1111-4111-8111-111111111111'
function lot(n: number, grams: number | null, expiry?: string): Lot {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    foodId: 'rice', grams, measured: grams !== null, location: '常温',
    expiry: expiry ? { kind: '賞味期限', date: expiry } : null, opened: null,
    source: 'manual', at: '2026-12-01T00:00:00.000Z',
  }
}

describe('stock snack consumption', () => {
  it('consumes valid lots and records nutrition once, without exposing the personal record', () => {
    const state = { ...defaultState(), lots: [lot(1, 60, date), lot(2, 100), lot(3, 300, '2026-11-30')] }
    const next = recordStockSnack(state, 'm1', 'rice', 100, date, id)
    expect(stateSchema.safeParse(next).success).toBe(true)
    expect(next.lots.map(l => l.grams)).toEqual([0, 60, 300])
    expect(state.lots.map(l => l.grams)).toEqual([60, 100, 300])
    expect(next.members[0]?.externalMeals?.[0]?.stockUse).toEqual({ foodId: 'rice', grams: 100 })
    expect(externalTotal(next.members[0]?.externalMeals ?? [], 'kcal').value).toBeGreaterThan(0)
    expect(recordStockSnack(next, 'm1', 'rice', 100, date, id)).toBe(next)
    const split = splitSharedState(next, 'm1')
    expect(split.shared.members.every(m => m.externalMeals === undefined)).toBe(true)
    expect(split.personal.externalMeals?.[0]?.stockUse?.grams).toBe(100)
    expect(next.members[1]?.externalMeals).toBeUndefined()
  })
  it('excludes expired and quantity-unknown stock, and does not partially consume on failure', () => {
    const state = { ...defaultState(), lots: [lot(1, 30), lot(2, null), lot(3, 500, '2026-11-30')] }
    expect(snackAvailable(state, 'rice', date)).toBe(30)
    expect(() => recordStockSnack(state, 'm1', 'rice', 50, date, id)).toThrow()
    expect(state.lots.map(l => l.grams)).toEqual([30, null, 500])
    expect(state.members[0]?.externalMeals).toBeUndefined()
  })
  it('rejects excluded foods, invalid weights and mismatched retry IDs', () => {
    const state = { ...defaultState(), lots: [lot(1, 250)] }
    const excluded = { ...state, members: state.members.map(m => m.id === 'm1' ? {...m, excludedFoods: ['rice' as const]} : m) }
    expect(() => recordStockSnack(excluded, 'm1', 'rice', 100, date, id)).toThrow()
    expect(() => recordStockSnack(state, 'm1', 'rice', 10.1, date, id)).toThrow()
    const next = recordStockSnack(state, 'm1', 'rice', 100, date, id)
    expect(() => recordStockSnack(next, 'm1', 'rice', 50, date, id)).toThrow()
  })
})
