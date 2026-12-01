import { addDays, weekDates } from './dates'
import { nutritionWeek, totalNutrient } from './nutrition'
import { combinedTotal, externalTotal } from './externalMeals'
import { weightSummary } from './wellness'
import { activityTarget } from './activity'
import type { Member, State } from './state'

export function nutritionTrendReview(state: State, member: Member, today: string) {
  // Two completed seven-day windows, excluding the incomplete current day.
  const end = addDays(today, -1)
  const weights = weightSummary(member.wellness?.weights ?? [], end)
  function period(start: string) {
    const last = addDays(start, 6)
    const summary = nutritionWeek(state, start, end, member)
    const external = (member.externalMeals ?? []).filter(row => row.date >= start && row.date <= last)
    const days = weekDates(start).map(date => {
      const actual = summary.actual.filter(row => row.date === date)
      const other = external.filter(row => row.date === date)
      const total = combinedTotal(totalNutrient(actual, 'kcal'), externalTotal(other, 'kcal'))
      return { date, total, target: activityTarget(member, 'kcal', date) }
    })
    const known = days.filter(day => day.total.value !== null)
    const partial = days.filter(day => day.total.missing > 0).length
    return {
      start, end: last, homeRecorded: summary.actual.length, homeExpected: summary.due,
      externalCount: external.length, knownDays: known.length, partialDays: partial,
      recordedAverage: known.length ? known.reduce((sum, day) => sum + (day.total.value ?? 0), 0) / known.length : null,
      targetDays: days.filter(day => day.target !== undefined).length,
    }
  }
  return {
    current: period(addDays(end, -6)), previous: period(addDays(end, -13)),
    weights, goal: member.wellness?.goal ?? 'unspecified',
    targetKg: member.wellness?.targetKg, base: member.nutritionTargets?.kcal,
  }
}
