import { describe, expect, it } from 'vitest'
import { activityEnergyScenario } from './activityEnergyScenario'
import type { HealthActivity } from './healthActivity'

const row: HealthActivity = { version: 1, date: '2026-12-01', steps: 12000, activeKcal: 550 }
const target = { kind: 'range' as const, min: 2000, max: 2200 }

describe('activity energy scenarios', () => {
  it('only adjusts above the usual activity and preserves target range width', () => {
    expect(activityEnergyScenario(row, '300', target, 50, true)).toEqual({
      difference: 250, extra: 125, adjusted: { kind: 'range', min: 2125, max: 2325 }, capped: false,
    })
    expect(activityEnergyScenario(row, '300', target, 0, true)?.extra).toBe(0)
    expect(activityEnergyScenario(row, '700', target, 100, true)?.extra).toBe(0)
    expect(activityEnergyScenario(row, '300', { kind: 'min', min: 2000 }, 100, true)?.adjusted).toEqual({kind: 'min', min: 2250})
  })
  it('requires comparable data and an eligible personal target', () => {
    expect(activityEnergyScenario(row, '300', target, 50, false)).toBeNull()
    expect(activityEnergyScenario(row, '', target, 50, true)).toBeNull()
    expect(activityEnergyScenario({ ...row, activeKcal: null }, '300', target, 50, true)).toBeNull()
    expect(activityEnergyScenario(row, '300', undefined, 50, true)).toBeNull()
    expect(activityEnergyScenario(row, '300', { kind: 'max', max: 2000 }, 50, true)).toBeNull()
  })
  it('limits values to the existing form input maximum', () => {
    expect(activityEnergyScenario({ ...row, activeKcal: 2500 }, '300', target, 100, true)).toMatchObject({ extra: 1000, capped: true })
  })
})
