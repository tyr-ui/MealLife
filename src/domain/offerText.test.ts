import { describe, expect, it } from 'vitest'
import { offerTextToJson } from './offerText'

const store = '11111111-1111-4111-8111-111111111111'
const today = '2026-12-01'
const source = 'https://example.org/sale'
const convert = (text: string, until = today, url = source) => offerTextToJson(text, store, today, until, url)

describe('explicit offer text', () => {
  it('normalizes full-width figures and exact known food aliases', () => {
    expect(JSON.parse(convert('鶏ﾑﾈ　３００ｇ　税込２９８円\n木綿とうふ 150g 税込98円'))).toEqual([
      { foodId: 'chickenBreast', packGrams: 300, price: 298, available: true, checkedOn: today, until: today, source },
      { foodId: 'firmTofu', packGrams: 150, price: 98, available: true, checkedOn: today, until: today, source },
    ])
  })
  it('rejects per-weight unit prices, unknown food, tax ambiguity and partial rows', () => {
    for (const text of ['鶏ムネ 100gあたり 税込98円', '鶏ムネ 300g 税抜298円', '豆腐 1個 税込98円', '豆腐 150g 税込98円', '鶏ムネ 0g 税込98円', '鶏ムネ 300g 298円', '鶏ムネ 300g 税込298円\n不明']) expect(() => convert(text)).toThrow()
  })
  it('rejects expired or missing source, duplicates and excessive rows', () => {
    expect(() => convert('鶏ムネ 300g 税込298円', '2026-11-30')).toThrow()
    expect(() => convert('鶏ムネ 300g 税込298円', today, '')).toThrow()
    expect(() => convert('鶏ムネ 300g 税込298円\n鶏ムネ 300g 税込288円')).toThrow()
    expect(() => convert(Array(51).fill('鶏ムネ 300g 税込298円').join('\n'))).toThrow()
  })
})
