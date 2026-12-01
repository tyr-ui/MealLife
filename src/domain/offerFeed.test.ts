import { describe, expect, it } from 'vitest'
import { appendOfferFeed, parseOfferFeed } from './offerFeed'

const store = '11111111-1111-4111-8111-111111111111'
const today = '2026-12-01'
const valid = { foodId: 'tofu', packGrams: 150, price: 98, available: true, checkedOn: today, until: today, source: 'https://example.com/' }
const parse = (rows: unknown) => parseOfferFeed(JSON.stringify(rows), store, today)

describe('offer feed import', () => {
  it('previews as estimated and confirms only on explicit request', () => {
    const preview = parse([valid])
    expect(preview[0]).toMatchObject({ ...valid, storeId: store, confirmed: false })
    expect(appendOfferFeed([], preview, true)[0]?.confirmed).toBe(true)
    expect(preview[0]?.confirmed).toBe(false)
  })
  it('rejects invalid, expired, future-dated or ambiguous prices', () => {
    for (const row of [{ ...valid, until: '2026-11-30' }, { ...valid, checkedOn: '2026-12-02' }, { ...valid, price: 1.1 }, { ...valid, foodId: 'unknown' }, { ...valid, source: null }, { ...valid, until: null }, { ...valid, confirmed: true }, { ...valid, source: 'javascript:alert(1)' }]) {
      expect(() => parse([row])).toThrow()
    }
    expect(() => parse([])).toThrow()
    expect(() => parse(Array(51).fill(valid))).toThrow()
    expect(() => parseOfferFeed(' '.repeat(100001), store, today)).toThrow()
  })
  it('does not overwrite existing prices or allow duplicate rows', () => {
    const preview = parse([valid])
    expect(() => parse([valid, valid])).toThrow()
    expect(() => appendOfferFeed(preview, parse([{ ...valid, price: 100 }]), true)).toThrow()
    expect(() => appendOfferFeed(Array(600).fill(preview[0]), parse([{ ...valid, foodId: 'carrot' }]), false)).toThrow()
  })
})
