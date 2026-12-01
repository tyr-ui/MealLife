import { describe, expect, it } from 'vitest'
import { addSnackPlans, removeSnackPlan } from './snackPlans'
import { defaultState, getSlot, saveSlot, stateSchema, type Lot } from './state'
import { shoppingList, expiryForecast } from './inventory'
import { recordStockSnack } from './snackConsumption'
import { splitSharedState } from '../data/sharedState'

const today = '2026-12-01'
const lot: Lot = { id: '11111111-1111-4111-8111-111111111111', foodId: 'rice', grams: 350, measured: true, location: '常温', expiry: null, opened: null, source: 'manual', at: '2026-12-01T00:00:00.000Z' }
const id = '22222222-2222-4222-8222-222222222222'
const riceNeed = (state: ReturnType<typeof defaultState>) => shoppingList(state, today, today).find(row => row.foodId === 'rice')?.needed ?? 0

describe('weekly snack shopping', () => {
  it('allocates one stock pool to meals and both members’ plans without double counting', () => {
    const initial = { ...defaultState(), lots: [lot] }
    const menu = saveSlot(initial, { ...getSlot(initial, today, 'dinner'), recipeId: 'natto-rice' })
    const first = addSnackPlans(menu, 'm1', 'rice', 100, [today, '2026-12-02'], today)
    const second = addSnackPlans(first, 'm2', 'rice', 50, [today], today)
    expect(riceNeed(second)).toBe(200)
    expect(second.lots[0]?.grams).toBe(350)
    expect(second.members[0]?.externalMeals).toBeUndefined()
    expect(stateSchema.safeParse(second).success).toBe(true)
    expect(splitSharedState(second, 'm1').shared.members[1]?.snackPlans).toHaveLength(1)
  })
  it('uses up only the outstanding same-day plan upon actual consumption', () => {
    const initial = { ...defaultState(), lots: [lot] }
    const planned = addSnackPlans(initial, 'm1', 'rice', 200, [today,'2026-12-02'], today)
    expect(riceNeed(planned)).toBe(50)
    const next = recordStockSnack(planned, 'm1', 'rice', 100, today, id)
    expect(next.members[0]?.snackPlans?.map(r=>r.grams)).toEqual([100,200])
    expect(next.lots[0]?.grams).toBe(250)
    expect(riceNeed(next)).toBe(50)
    expect(recordStockSnack(next,'m1','rice',100,today,id)).toBe(next)
    expect(stateSchema.safeParse(next).success).toBe(true)
    const removed = removeSnackPlan(next,'m1',next.members[0]!.snackPlans![0]!)
    expect(riceNeed(removed)).toBe(0)
    expect(removed.lots[0]?.grams).toBe(250)
  })
  it('respects expiry, food constraints, and duplicate or past dates', () => {
    const initial = {...defaultState(),lots:[{...lot,expiry:{kind:'賞味期限' as const,date:today}}]}
    const planned = addSnackPlans(initial,'m1','rice',100,[today,'2026-12-02'],today)
    expect(riceNeed(planned)).toBe(100)
    expect(expiryForecast(planned,today)[0]?.assigned).toBe(100)
    expect(()=>addSnackPlans(planned,'m1','rice',100,[today],today)).toThrow()
    expect(()=>addSnackPlans(planned,'m1','rice',100,['2026-11-30'],today)).toThrow()
    const excluded = {...planned,members:planned.members.map(m=>m.id==='m1'?{...m,excludedFoods:['rice' as const]}:m)}
    expect(riceNeed(excluded)).toBe(0)
    expect(()=>addSnackPlans(excluded,'m1','rice',100,['2026-12-03'],today)).toThrow()
  })
})
