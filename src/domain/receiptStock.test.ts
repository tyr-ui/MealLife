import { describe, expect, it } from 'vitest'
import { addReceiptStock, purchaseDay, type ReceiptStockRow } from './receiptStock'
import { defaultState, stateSchema } from './state'

const at = '2026-12-01T08:00:00.000Z'
const row: ReceiptStockRow = { id: '11111111-1111-4111-8111-111111111111', foodId: 'tofu', grams: '150', spent: '98' }
const second: ReceiptStockRow = { id: '22222222-2222-4222-8222-222222222222', foodId: 'carrot', grams: '120.25', spent: '80' }

describe('receipt purchase and stock import', () => {
  it('records actual quantities and price in the same lots without modifying the input', () => {
    const state = defaultState()
    const next = addReceiptStock(state, [row, second], null, at)
    expect(state.lots).toEqual([])
    expect(stateSchema.safeParse(next).success).toBe(true)
    expect(next.lots[0]).toMatchObject({ foodId: 'tofu', grams: 150, measured: true, expiry: null, source: 'purchase', purchase: { grams: 150, spent: 98, storeId: null } })
    expect(next.lots[1]?.grams).toBe(120.25)
  })
  it('rejects incomplete or invalid entries atomically', () => {
    const state = defaultState()
    for (const invalid of [{ ...second, grams: '' }, { ...second, grams: '0' }, { ...second, grams: '1.1' }, { ...second, spent: '' }, { ...second, spent: '-1' }, { ...second, spent: '1.5' }, { ...second, foodId: '' as const }, { ...second, id: row.id }]) {
      expect(() => addReceiptStock(state, [row, invalid], null, at)).toThrow()
      expect(state.lots).toEqual([])
    }
    expect(() => addReceiptStock(state, [row], row.id, at)).toThrow()
    expect(() => addReceiptStock(state, [], null, at)).toThrow()
  })
  it('rejects same-day duplicates even with new IDs and observes the Tokyo date', () => {
    const state = addReceiptStock(defaultState(), [row], null, at)
    expect(() => addReceiptStock(state, [{ ...row, id: second.id }], null, '2026-12-01T14:59:00.000Z')).toThrow()
    expect(purchaseDay('2026-12-01T15:00:00.000Z')).toBe('2026-12-02')
    expect(addReceiptStock(state, [{ ...row, id: second.id }], null, '2026-12-01T15:00:00.000Z').lots).toHaveLength(2)
  })
})
