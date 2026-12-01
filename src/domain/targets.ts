import { z } from 'zod'

export const trackedTargets = {
  kcal: ['エネルギー', 'kcal'],
  protein: ['たんぱく質', 'g'],
  fat: ['脂質', 'g'],
  carb: ['炭水化物', 'g'],
  fiber: ['食物繊維', 'g'],
  salt: ['食塩相当量', 'g'],
  calcium: ['カルシウム', 'mg'],
  iron: ['鉄', 'mg'],
} as const
export type TargetNutrient = keyof typeof trackedTargets
export const targetNutrients = Object.keys(trackedTargets) as TargetNutrient[]
export const dietReference = 'https://www.mhlw.go.jp/stf/newpage_44138.html'
const amount = z.number().min(0.01).max(20_000)
const targetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('min'), min: amount }),
  z.strictObject({ kind: z.literal('max'), max: amount }),
  z.strictObject({ kind: z.literal('range'), min: amount, max: amount })
    .refine(({ min, max }) => min <= max),
])

export const targetsSchema = z.partialRecord(z.enum(targetNutrients), targetSchema)
export type Targets = z.infer<typeof targetsSchema>
export type Target = z.infer<typeof targetSchema>

export function targetDeviation(target: Target, quantity: number, days = 1) {
  if ('min' in target && quantity < target.min * days) return (target.min * days - quantity) / (target.min * days)
  if ('max' in target && quantity > target.max * days) return (quantity - target.max * days) / (target.max * days)
  return 0
}

export function targetText(target: Target, unit: string) {
  if (target.kind === 'range') return `${target.min}〜${target.max} ${unit}`
  return target.kind === 'min' ? `${target.min} ${unit}以上` : `${target.max} ${unit}以下`
}
