import { expect, it } from 'vitest'
import { compareBaskets, pricesWithHistory, quoteStore, type Offer, type Store } from '../src/domain/pricing'
import type { Lot } from '../src/domain/state'

const today = '2026-11-23'
const uuid = (value: number) => 'ac004930-5e8e-4c7d-85a2-' + String(value).padStart(12, '0')
const inPerson: Store = {
  id: uuid(1), name: 'テスト実店舗', channel: 'store', minimum: 0, deliveryFee: 0, freeDeliveryAt: null,
  serviceFee: 0, extraMembership: 0, transport: 40, minutes: 15, deliveryConfirmed: false,
  coupon: null, pointsUsed: 0, earnRate: 0,
}
const delivery: Store = {
  ...inPerson, id: uuid(2), name: 'テスト配送', channel: 'delivery', minimum: 100,
  deliveryFee: 50, freeDeliveryAt: 200, serviceFee: 5, extraMembership: 10, transport: 0,
  minutes: 5, deliveryConfirmed: true, coupon: { yen: 30, minimum: 150, until: today }, pointsUsed: 20, earnRate: 10,
}
const offer = (number: number, store: Store, foodId: Offer['foodId'], price: number, options: Partial<Offer> = {}): Offer => ({
  id: uuid(number), storeId: store.id, foodId, price, packGrams: 100, confirmed: true, available: true,
  checkedOn: today, until: null, source: null, ...options,
})
const lines = (price: number) => [{ offer: offer(3, delivery, 'rice', price), packs: 1, grams: 100, excess: 0, total: price }]

it('送料、最低注文額、クーポン、会員費、手数料とポイントを区別する', () => {
  expect(quoteStore(delivery, lines(99), today)).toBeUndefined()
  expect(quoteStore(delivery, lines(100), today)?.coupon).toBe(0)
  expect(quoteStore(delivery, lines(149), today)?.coupon).toBe(0)
  expect(quoteStore(delivery, lines(150), today)?.coupon).toBe(30)
  expect(quoteStore(delivery, lines(199), today)?.delivery).toBe(50)
  expect(quoteStore(delivery, lines(200), today)).toMatchObject({
    coupon: 30, delivery: 0, pointsUsed: 20, earned: 15, cash: 165, burden: 170,
  })
  expect(quoteStore(delivery, lines(200), '2026-11-24')?.coupon).toBe(0)
  expect(quoteStore({ ...delivery, deliveryConfirmed: false }, lines(200), today)).toBeUndefined()
})

it('同じ必要量を1〜2店で満たし、確認済み・推定・期限切れを区別する', () => {
  const needs = [{ foodId: 'rice' as const, needed: 120 }, { foodId: 'egg' as const, needed: 51 }]
  const offers = [
    offer(3, inPerson, 'rice', 45),
    offer(4, inPerson, 'egg', 350),
    offer(5, delivery, 'rice', 100, { confirmed: false }),
    offer(6, delivery, 'egg', 160),
  ]
  const plans = compareBaskets(needs, [inPerson, delivery], offers, today)
  expect(plans.options).toHaveLength(3)
  expect(plans.options[0]?.confidence).toBe('confirmed')
  expect(plans.options.some((plan) => plan.shops.length === 2)).toBe(true)
  expect(plans.options.find((plan) => plan.confidence === 'estimated')).toBeDefined()
  expect(plans.options.flatMap((plan) => plan.shops.flatMap((shop) => shop.lines)).find((line) => line.offer.foodId === 'rice'))
    .toMatchObject({ packs: 2, excess: 80 })
  const expired = offers.map((item) => item.foodId === 'egg' ? { ...item, checkedOn: '2026-11-20', until: '2026-11-22' } : item)
  expect(compareBaskets(needs, [inPerson, delivery], expired, today)).toEqual({ options: [], missing: ['egg'] })
})

it('購入履歴由来の価格を推定にし、販売不可の入力を尊重する', () => {
  const lot: Lot = {
    id: uuid(4), foodId: 'rice', source: 'purchase', grams: 20, measured: false,
    expiry: null, opened: null, location: '常温', at: today + 'T08:00:00Z',
    purchase: { grams: 120, spent: 160, storeId: inPerson.id },
  }
  expect(pricesWithHistory([], [lot], today)).toMatchObject([{ packGrams: 120, price: 160, confirmed: false }])
  expect(pricesWithHistory([offer(3, inPerson, 'rice', 100, { available: false })], [lot], today)).toEqual([])
})
