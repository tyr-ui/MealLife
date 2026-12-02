import { expect, it } from 'vitest'
import { compareAdvancePurchase, compareBaskets, pricesWithHistory, quoteStore, type Offer, type Store } from '../src/domain/pricing'
import type { Lot } from '../src/domain/state'
import { purchaseSearchUrl, registeredPriceUrl, leafletDirectory } from '../src/domain/purchaseLinks'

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

it('商品小計が3番目のパックでも送料無料とクーポンで安ければ残す', () => {
  const offers = [
    offer(3, delivery, 'rice', 150, { packGrams: 100 }),
    offer(4, delivery, 'rice', 170, { packGrams: 105 }),
    offer(5, delivery, 'rice', 200, { packGrams: 110 }),
  ]
  const store = { ...delivery, deliveryFee: 180, coupon: { yen: 35, minimum: 200, until: today } }
  expect(compareBaskets([{ foodId: 'rice', needed: 100 }], [store], offers, today).options[0]?.shops[0])
    .toMatchObject({ subtotal: 200, delivery: 0, coupon: 35 })
})

it('有効期限のない価格だけを確認日から14日で判定し直す', () => {
  const old = offer(3, inPerson, 'rice', 100, { checkedOn: '2026-11-01' })
  expect(compareBaskets([{ foodId: 'rice', needed: 100 }], [inPerson], [old], today).options[0]?.confidence)
    .toBe('estimated')
  expect(compareBaskets([{ foodId: 'rice', needed: 100 }], [inPerson], [{ ...old, until: today }], today).options[0]?.confidence)
    .toBe('confirmed')
})

it('翌週の不足・保管量・商品期限と支払を満たす常備品だけを前倒しする', () => {
  const store = { ...delivery, deliveryFee: 110, freeDeliveryAt: 200 }
  const staple = offer(7, store, 'oats', 30, { packGrams: 60 })
  const ordinary = compareBaskets([{ foodId: 'rice', needed: 100 }], [store], [offer(3, store, 'rice', 170)], today).options[0]!
  const next = { foodId: 'oats' as const, needed: 100 }
  expect(compareAdvancePurchase(ordinary, staple, next, 60, '2026-12-08', '2026-12-06', today))
    .toMatchObject({ added: { grams: 60, packs: 1 }, cashSaved: 80 })
  expect(compareAdvancePurchase(ordinary, staple, next, 60, '2026-12-01', '2026-12-06', today)).toBeUndefined()
  expect(compareAdvancePurchase(ordinary, staple, next, 40, '2026-12-08', '2026-12-06', today)).toBeUndefined()
  expect(compareAdvancePurchase(ordinary, staple, { ...next, needed: 40 }, 60, '2026-12-08', '2026-12-06', today)).toBeUndefined()
})

it('購入方法・価格確度を制限し、対象外店舗の価格で不足を隠さない',()=>{
 const needs=[{foodId:'rice' as const,needed:100}]
 const quotes=[offer(3,inPerson,'rice',100),offer(4,delivery,'rice',200,{confirmed:false})]
 expect(compareBaskets(needs,[delivery],quotes,today,'burden',true)).toEqual({options:[],missing:['rice']})
 expect(compareBaskets(needs,[{...delivery,deliveryConfirmed:false}],quotes,today)).toEqual({options:[],missing:['rice']})
 expect(compareBaskets(needs,[inPerson],quotes,today,'time').options[0]?.shops[0]?.store.id).toBe(inPerson.id)
});
it('実質負担・現金支払・時間で探索結果を切り替え、価格確度を優先する',()=>{
 const needs=[{foodId:'rice' as const,needed:100}]
 const shop={...inPerson,transport:0,pointsUsed:0,earnRate:0,minutes:15}
 const online={...delivery,minimum:0,deliveryFee:0,freeDeliveryAt:null,serviceFee:0,extraMembership:0,coupon:null,pointsUsed:100,earnRate:0,minutes:5}
 const quotes=[offer(3,shop,'rice',120),offer(4,online,'rice',180)]
 expect(compareBaskets(needs,[shop,online],quotes,today,'burden').options[0]?.shops[0]?.store.id).toBe(shop.id)
 expect(compareBaskets(needs,[shop,online],quotes,today,'cash').options[0]?.shops[0]?.store.id).toBe(online.id)
 expect(compareBaskets(needs,[shop,online],quotes,today,'time').options[0]?.shops[0]?.store.id).toBe(online.id)
 expect(compareBaskets(needs,[shop,online],[quotes[0]!,{...quotes[1]!,confirmed:false}],today,'cash').options[0]?.shops[0]?.store.id).toBe(shop.id)
});

it('購入先検索は固定ホストと安全なクエリを使い登録価格の出典を変更しない',()=>{
  const url = new URL(purchaseSearchUrl('架空店 &x=1#','鶏むね肉',true)!)
  expect(url.origin).toBe('https://www.google.com')
  expect(url.pathname).toBe('/search')
  expect(url.searchParams.get('q')).toBe('架空店 &x=1# 鶏むね肉 ネットスーパー 公式')
  expect([...url.searchParams.keys()]).toEqual(['q'])
  expect(url.hash).toBe('')
  expect(purchaseSearchUrl('  ')).toBeUndefined()
  expect(registeredPriceUrl('https://example.com/product?item=1')).toBe('https://example.com/product?item=1')
  expect(registeredPriceUrl('javascript:alert(1)')).toBeUndefined()
  expect(registeredPriceUrl('https://name:password@example.com/')).toBeUndefined()
  expect(registeredPriceUrl(null)).toBeUndefined()
  expect(new URL(leafletDirectory).hostname).toBe('tokubai.co.jp')
})
