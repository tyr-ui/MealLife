import { describe, expect, it } from 'vitest'
import { parseReceiptText } from './receiptText'

describe('receipt OCR text', () => {
  it('extracts same-line candidates and normalizes full-width digits', () => {
    expect(parseReceiptText('鶏むね肉　２９８\n豆腐 98円\n米 ￥1,980\n牛乳198円※')).toEqual([
      { line: 1, name: '鶏むね肉', amount: 298 },
      { line: 2, name: '豆腐', amount: 98 },
      { line: 3, name: '米', amount: 1980 },
      { line: 4, name: '牛乳', amount: 198 },
    ])
  })
  it('excludes totals, taxes, payment, discounts, quantities and isolated numbers', () => {
    expect(parseReceiptText('合計 500円\n消費税 40円\nカード 500\n値引 -50円\n牛乳 200ml\n鶏肉 - 50円\n198\n電話 1234\n豆腐\n99円')).toEqual([])
  })
  it('bounds input and candidate count', () => {
    expect(() => parseReceiptText(' '.repeat(20001))).toThrow()
    expect(() => parseReceiptText(Array(101).fill('豆腐 98円').join('\n'))).toThrow()
  })
})
