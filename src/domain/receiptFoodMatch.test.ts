import { describe, expect, it } from 'vitest'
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
})
