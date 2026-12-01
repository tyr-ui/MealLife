import { z } from 'zod'

// Accept a daily summary prepared on the user's device, never raw HealthKit samples.
// Null means unavailable, not zero. All energy values must be in kcal.
export const healthActivitySchema = z.strictObject({
  version: z.literal(1),
  date: z.iso.date(),
  steps: z.number().int().min(0).max(200000).nullable(),
  activeKcal: z.number().finite().min(0).max(20000).nullable(),
}).refine(row => row.steps !== null || row.activeKcal !== null, '歩数またはアクティブエネルギーが必要です。')
export type HealthActivity = z.infer<typeof healthActivitySchema>

export function parseHealthActivity(text: string, today: string): HealthActivity {
  if (text.length > 4000) throw Error('日別集計のみ、4000文字以内で入力してください。')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw Error('JSON形式を確認してください。') }
  const result = healthActivitySchema.safeParse(raw)
  if (!result.success || result.data.date > today) throw Error('日付・歩数・アクティブエネルギー（kcal）を確認してください。未来日の記録は取り込めません。')
  return result.data
}

// Compare with the user's own usual active energy; not a calorie prescription.
export function activeEnergyDifference(row: HealthActivity, usual: string): number | null {
  if (row.activeKcal === null || !usual.trim()) return null
  const value = Number(usual)
  if (!Number.isFinite(value) || value < 0 || value > 20000) return null
  return Math.round(row.activeKcal - value)
}
