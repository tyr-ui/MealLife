import { activeEnergyDifference, type HealthActivity } from './healthActivity'
import type { Target } from './targets'

export const scenarioRates = [0, 25, 50, 75, 100] as const
export type ScenarioRate = typeof scenarioRates[number]

/** User-selected what-if calculation, not a recommended intake or energy expenditure model. */
export function activityEnergyScenario(row: HealthActivity, usual: string, target: Target | undefined, rate: ScenarioRate, complete: boolean) {
  if (!complete || !target || target.kind === 'max' || !scenarioRates.includes(rate)) return null
  const difference = activeEnergyDifference(row, usual)
  if (difference === null) return null
  const extra = Math.min(1000, Math.round(Math.max(0, difference) * rate / 100))
  const adjusted: Target = target.kind === 'min'
    ? { ...target, min: target.min + extra }
    : { ...target, min: target.min + extra, max: target.max + extra }
  return { difference, extra, adjusted, capped: Math.round(Math.max(0, difference) * rate / 100) > 1000 }
}
