import { z } from 'zod'
import type { FoodId } from './catalog'

export const stockUnits = ['g', 'ml', '個', '袋', '本', 'パック'] as const
export type StockUnit = typeof stockUnits[number]

export const stockMeasurement = z.strictObject({
  unit: z.enum(stockUnits),
  amount: z.number().positive().max(1_000_000),
  gramsPerUnit: z.number().positive().max(1_000_000),
  source: z.enum(['label', 'mext']),
})

export function stockGrams(food: FoodId, amount: number, unit: StockUnit, gramsPerUnit?: number) {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('数量を確認してください。')
  if (unit === 'g') return { grams: amount }
  const official = unit === 'ml' && food === 'oil'
  const conversion = official ? 0.91 : gramsPerUnit
  if (!conversion || !Number.isFinite(conversion) || conversion < 0) {
    throw new Error('包装表示または実測で、1単位当たりの正味gを確認してください。')
  }
  const grams = Math.round(amount * conversion * 4) / 4
  if (grams === 0 && amount > 0) throw new Error('換算後の量が小さすぎます。gで入力してください。')
  return { grams, measurement: amount > 0 ? {
    unit, amount, gramsPerUnit: conversion, source: official ? 'mext' as const : 'label' as const,
  } : undefined }
}
