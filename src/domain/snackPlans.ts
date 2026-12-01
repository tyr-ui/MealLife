import { z } from 'zod'
import { allergenFoods, type FoodId } from './catalog'
import { addDays } from './dates'
import type { Member, MemberId, State } from './state'

export const easyFoods = ['rice', 'brownRice', 'bread', 'banana', 'yogurt'] as const satisfies readonly FoodId[]
export const snackPlanSchema = z.strictObject({
  date: z.iso.date(), foodId: z.enum(easyFoods),
  grams: z.number().min(0.25).max(250).multipleOf(0.25),
})
export type SnackPlan = z.infer<typeof snackPlanSchema>
export const snackPlansSchema = z.array(snackPlanSchema).max(365).refine(
  rows => new Set(rows.map(r => r.date + ':' + r.foodId)).size === rows.length, '補食予定の日付と食材が重複しています。')

export function canUseSnack(member: Member, foodId: FoodId) {
  return easyFoods.some(id => id === foodId) && !member.excludedFoods.includes(foodId) &&
    !member.allergens.some(a => (allergenFoods[a] as readonly FoodId[]).includes(foodId))
}

export function addSnackPlans(state: State, memberId: MemberId, foodId: FoodId, grams: number, dates: string[], today: string, weeks = 1): State {
  const member = state.members.find(m => m.id === memberId)
  if (!member?.active || !canUseSnack(member, foodId)) throw Error('本人の設定または食事制約を確認してください。')
  if (!dates.length || dates.length > 7 || new Set(dates).size !== dates.length || dates.some(date => date < today || date > addDays(today, 90))) throw Error('今日から90日以内の1〜7日を選択してください。')
  const expanded = repeatSnackDates(dates, weeks, today)
  if (!Number.isFinite(grams) || grams < 10) throw Error('1日の予定量は10〜250gで入力してください。')
  // Past unfulfilled plans are no longer shopping demands; discard them when adding.
  const existing = (member.snackPlans ?? []).filter(row => row.date >= today)
  const rows = snackPlansSchema.parse([...existing, ...expanded.map(date => ({ date, foodId, grams }))])
  return { ...state, members: state.members.map(m => m.id === memberId ? { ...m, snackPlans: rows } : m) }
}

export function removeSnackPlan(state: State, memberId: MemberId, expected: SnackPlan): State {
  const member = state.members.find(m => m.id === memberId)
  const current = member?.snackPlans?.find(r => r.date === expected.date && r.foodId === expected.foodId)
  if (!member || !current || current.grams !== expected.grams) throw Error('補食予定が更新されました。再確認してください。')
  return { ...state, members: state.members.map(m => m.id === memberId ? { ...m, snackPlans: (m.snackPlans ?? []).filter(r => r.date !== expected.date || r.foodId !== expected.foodId) } : m) }
}

// An actual consumption reduces only the same person's same-day same-food outstanding plan.
export function fulfillSnackPlans(plans: SnackPlan[] | undefined, date: string, foodId: FoodId, grams: number) {
  if (!plans) return undefined
  return plans.flatMap(row => {
    if (row.date !== date || row.foodId !== foodId) return [row]
    const remaining = row.grams - grams
    return remaining > 0 ? [{ ...row, grams: remaining }] : []
  })
}

export function repeatSnackDates(dates: string[], weeks: number, today: string) {
  if (![1, 2, 4, 8, 12].includes(weeks) || !dates.length || dates.length > 7 || new Set(dates).size !== dates.length) throw Error('繰り返し期間と対象日を確認してください。')
  const result = Array.from({ length: weeks }, (_, i) => dates.map(date => addDays(date, i * 7))).flat().sort()
  if (new Set(result).size !== result.length || result.some(date => date < today || date > addDays(today, 90))) throw Error('予定は今日から90日以内にしてください。')
  return result
}

export function eligibleSnackPlans(state: State, member: Member, start: string, end: string, today: string) {
  return (member.snackPlans ?? []).filter(row => row.date >= today && row.date >= start && row.date <= end &&
    (state.settings.roster?.filter(entry => entry.from <= row.date).at(-1)?.people.includes(member.id) ?? member.active) && canUseSnack(member, row.foodId))
}

export function cancelFutureSnackPlans(state: State, memberId: MemberId, foodId: FoodId, from: string, expected: SnackPlan[]) {
  const member = state.members.find(m => m.id === memberId)
  const matches = (member?.snackPlans ?? []).filter(r => r.foodId === foodId && r.date >= from)
  if (!member || !matches.length || JSON.stringify(matches) !== JSON.stringify(expected)) throw Error('予定が変更されました。再確認してください。')
  return { ...state, members: state.members.map(m => m.id === memberId ? { ...m, snackPlans: (m.snackPlans ?? []).filter(r => r.foodId !== foodId || r.date < from) } : m) }
}
