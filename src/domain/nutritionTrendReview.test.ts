import { describe, expect, it } from 'vitest'
import { defaultState } from './state'
import { nutritionTrendReview } from './nutritionTrendReview'

const today = '2026-12-01'
describe('nutrition trend review', () => {
  it('uses two completed weeks and does not interpret missing intake as zero', () => {
    const state = defaultState()
    const member = state.members[0]!
    const result = nutritionTrendReview(state, member, today)
    expect(result.current).toMatchObject({ start: '2026-11-24', end: '2026-11-30', knownDays: 0, recordedAverage: null })
    expect(result.previous).toMatchObject({ start: '2026-11-17', end: '2026-11-23', knownDays: 0 })
    expect(result.weights.change).toBeNull()
  })
  it('excludes today and future records, includes external entries and preserves missing values', () => {
    const state = defaultState()
    const member = { ...state.members[0]!, externalMeals: [
      { id: '11111111-1111-4111-8111-111111111111', date: '2026-11-24', title: 'sample', kind: 'snack' as const, accuracy: 'estimate' as const, amounts: { kcal: 600 } },
      { id: '22222222-2222-4222-8222-222222222222', date: '2026-11-24', title: 'sample', kind: 'snack' as const, accuracy: 'estimate' as const, amounts: {} },
      { id: '33333333-3333-4333-8333-333333333333', date: '2026-11-25', title: 'sample', kind: 'snack' as const, accuracy: 'label' as const, amounts: { kcal: 0 } },
      { id: '44444444-4444-4444-8444-444444444444', date: today, title: 'sample', kind: 'snack' as const, accuracy: 'estimate' as const, amounts: { kcal: 1500 } },
    ] }
    expect(nutritionTrendReview(state, member, today).current).toMatchObject({ externalCount: 3, knownDays: 2, partialDays: 1, recordedAverage: 300 })
  })
  it('compares weight records only within the same completed periods', () => {
    const state = defaultState()
    const member = { ...state.members[0]!, wellness: { goal: 'gain' as const, targetKg: 60, weights: [
      ...['17','18','19'].map(d => ({ date: '2026-11-' + d, kg: 55 })),
      ...['24','25','26'].map(d => ({ date: '2026-11-' + d, kg: 55.5 })),
      { date: today, kg: 58 },
    ] } }
    const result = nutritionTrendReview(state, member, today)
    expect(result.weights.change).toBeCloseTo(0.5)
    expect(result.goal).toBe('gain')
    expect(result.targetKg).toBe(60)
  })
})
