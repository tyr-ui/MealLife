import { describe, expect, it, vi } from 'vitest'
import * as ingredientPaste from './ingredientPaste'
import { receiptFood, uniqueReceiptMatches } from './receiptFoodMatch'
const c = { line: 1, name: '鶏ムネ', amount: 298 }
const target = { id: 'a', foodId: 'chickenBreast' as const, missingAmount: true }

describe('receipt food matching', () => {
  it('matches explicit aliases and normalizes width, not arbitrary substrings', () => {
    expect(receiptFood('鶏ﾑﾈ')).toBe('chickenBreast')
    expect(receiptFood('木綿とうふ')).toBe('firmTofu')
    expect(receiptFood('豚ミンチ')).toBe('groundPork')
    for (const name of ['豆腐', '肉', '鶏むね肉フライ', '鶏ムネ 300g', '合計', 'constructor']) expect(receiptFood(name)).toBe('')
  })
  it('suggests only unique targets and missing amounts', () => {
    expect(uniqueReceiptMatches([c], [target])).toEqual([{ targetId: 'a', candidate: c }])
    expect(uniqueReceiptMatches([c], [{ ...target, missingAmount: false }])).toEqual([])
    expect(uniqueReceiptMatches([c], [target, { ...target, id: 'b', missingAmount: false }])).toEqual([])
    expect(uniqueReceiptMatches([c, { ...c, line: 2 }], [target])).toEqual([])
  })
  it('does not guess ambiguous products or combine receipt amounts', () => {
    expect(uniqueReceiptMatches([{ ...c, name: '肉' }], [target])).toEqual([])
    expect(uniqueReceiptMatches([c], [{ ...target, foodId: 'chickenThigh' }])).toEqual([])
  })

  it('normalizes each candidate once while keeping unique results in receipt order', () => {
    const milk = { line: 1, name: '牛乳', amount: 218 }
    const unknown = Array.from({ length: 48 }, (_, i) => ({ line: i + 2, name: '架空商品', amount: 100 }))
    const duplicates = Array.from({ length: 50 }, (_, i) => ({ line: i + 50, name: '鶏ムネ', amount: 298 }))
    const onion = { line: 100, name: '玉ネギ', amount: 138 }
    const rows = [milk, ...unknown, ...duplicates, onion]
    const targets = [
      { id: 'onion', foodId: 'onion' as const, missingAmount: true },
      target,
      { id: 'milk', foodId: 'milk' as const, missingAmount: true },
    ]
    const spy = vi.spyOn(ingredientPaste, 'foodFor')
    try {
      expect(uniqueReceiptMatches(rows, targets)).toEqual([{ targetId: 'milk', candidate: milk }, { targetId: 'onion', candidate: onion }])
      expect(spy).toHaveBeenCalledTimes(rows.length)
    } finally {
      spy.mockRestore()
    }
  })
})
