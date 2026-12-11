import { describe, expect, it } from 'vitest'
import { foodIds } from '../src/domain/catalog'
import { availableOffers, offerSchema, quoteStore, storeSchema, yen, type Offer, type Store } from '../src/domain/pricing'

const [sampleFoodId] = foodIds()
const storeUuid = '11111111-1111-4111-8111-111111111111'
const offerUuid = '22222222-2222-4222-8222-222222222222'
const offerUuid2 = '33333333-3333-4333-8333-333333333333'

function makeStore(overrides: Partial<Store> = {}): Store {
  return {
    id: storeUuid,
    name: '架空スーパー',
    channel: 'delivery',
    minimum: 1000,
    deliveryFee: 330,
    freeDeliveryAt: 3000,
    serviceFee: 0,
    extraMembership: 0,
    transport: 0,
    minutes: 25,
    deliveryConfirmed: true,
    coupon: null,
    pointsUsed: 0,
    earnRate: 1.5,
    ...overrides,
  }
}

function makeOffer(overrides: Partial<Offer> = {}): Offer {
  return {
    id: offerUuid,
    storeId: storeUuid,
    foodId: sampleFoodId,
    packGrams: 100,
    price: 500,
    confirmed: true,
    available: true,
    checkedOn: '2026-05-10',
    until: '2026-05-15',
    source: null,
    ...overrides,
  }
}

describe('価格・見積計算の境界条件', () => {
  it('yenスキーマは0と100万を許容し、負数・超過・小数を拒否する', () => {
    expect(yen.safeParse(0).success).toBe(true)
    expect(yen.safeParse(1_000_000).success).toBe(true)
    expect(yen.safeParse(-1).success).toBe(false)
    expect(yen.safeParse(1_000_001).success).toBe(false)
    expect(yen.safeParse(100.5).success).toBe(false)
    expect(yen.safeParse(Number.NaN).success).toBe(false)
  })

  it('storeSchemaとofferSchemaは上限値・余分なキー・期限と確認日の前後関係を検証する', () => {
    const maxStore = storeSchema.safeParse({
      ...makeStore(),
      name: `  ${'店'.repeat(50)}  `,
      minutes: 1440,
      earnRate: 30,
      freeDeliveryAt: null,
      coupon: { yen: 1_000_000, minimum: 0, until: '2026-05-20' },
    })
    expect(maxStore.success).toBe(true)
    if (maxStore.success) {
      expect(maxStore.data.name).toBe('店'.repeat(50))
    }

    expect(storeSchema.safeParse({ ...makeStore(), name: '   ' }).success).toBe(false)
    expect(storeSchema.safeParse({ ...makeStore(), name: '店'.repeat(51) }).success).toBe(false)
    expect(storeSchema.safeParse({ ...makeStore(), minutes: 1441 }).success).toBe(false)
    expect(storeSchema.safeParse({ ...makeStore(), earnRate: 30.1 }).success).toBe(false)
    expect(storeSchema.safeParse({ ...makeStore(), earnRate: 0.05 }).success).toBe(false)
    expect(storeSchema.safeParse({ ...makeStore(), extraKey: true }).success).toBe(false)

    const minOffer = offerSchema.safeParse(makeOffer({
      packGrams: 0.25,
      checkedOn: '2026-05-10',
      until: '2026-05-10',
      source: 'https://example.invalid/flyer',
    }))
    expect(minOffer.success).toBe(true)
    expect(offerSchema.safeParse(makeOffer({ packGrams: 1_000_000 })).success).toBe(true)
    expect(offerSchema.safeParse(makeOffer({ packGrams: 0.24 })).success).toBe(false)
    expect(offerSchema.safeParse(makeOffer({ packGrams: 0.3 })).success).toBe(false)
    expect(offerSchema.safeParse({ ...makeOffer(), extraKey: 'ng' }).success).toBe(false)

    const reversedDates = offerSchema.safeParse(makeOffer({ checkedOn: '2026-05-11', until: '2026-05-10' }))
    expect(reversedDates.success).toBe(false)
    if (!reversedDates.success) {
      expect(reversedDates.error.issues[0]?.message).toBe('販売価格の期限は確認日以降にしてください。')
    }
  })

  it('quoteStoreは配送未確認・最低注文額・送料無料境界・クーポン期限・ポイント上限を厳密に扱う', () => {
    const line = (price: number) => [{ offer: makeOffer({ price }), packs: 1, grams: 100, excess: 0, total: price }]

    expect(quoteStore(makeStore({ deliveryConfirmed: false }), line(3000), '2026-05-10')).toBeUndefined()
    expect(quoteStore(makeStore({ minimum: 1000 }), line(999), '2026-05-10')).toBeUndefined()

    const storeAtMin = makeStore({
      minimum: 1000,
      deliveryFee: 330,
      freeDeliveryAt: 3000,
      serviceFee: 50,
      extraMembership: 100,
      transport: 20,
      coupon: { yen: 500, minimum: 1000, until: '2026-05-10' },
      pointsUsed: 800,
      earnRate: 1.5,
    })

    // クーポン期限当日: subtotal=1000, coupon=500, pointsUsedは残額500までに制限、送料330+付帯170=500
    const onCouponExpiry = quoteStore(storeAtMin, line(1000), '2026-05-10')
    expect(onCouponExpiry).toBeDefined()
    expect(onCouponExpiry?.coupon).toBe(500)
    expect(onCouponExpiry?.delivery).toBe(330)
    expect(onCouponExpiry?.pointsUsed).toBe(500)
    expect(onCouponExpiry?.earned).toBe(0)
    expect(onCouponExpiry?.cash).toBe(500)
    expect(onCouponExpiry?.burden).toBe(1000)

    // クーポン期限切れ翌日: coupon=0, pointsUsed=800, earned=floor(200 * 15 / 1000)=3
    const afterCouponExpiry = quoteStore(storeAtMin, line(1000), '2026-05-11')
    expect(afterCouponExpiry?.coupon).toBe(0)
    expect(afterCouponExpiry?.pointsUsed).toBe(800)
    expect(afterCouponExpiry?.earned).toBe(3)
    expect(afterCouponExpiry?.cash).toBe(700)
    expect(afterCouponExpiry?.burden).toBe(1497)

    // 送料無料境界: 2999円は送料あり、3000円は送料無料
    const freeThresholdStore = makeStore({ deliveryFee: 330, freeDeliveryAt: 3000, earnRate: 0 })
    expect(quoteStore(freeThresholdStore, line(2999), '2026-05-10')?.delivery).toBe(330)
    expect(quoteStore(freeThresholdStore, line(3000), '2026-05-10')?.delivery).toBe(0)
  })

  it('availableOffersは期限当日を残し、期限切れ・未来確認日・15日以上前の無期限確定を除外または推定化する', () => {
    const today = '2026-05-20'
    const offers: Offer[] = [
      // 期限当日 -> 残る
      makeOffer({ id: offerUuid, packGrams: 100, checkedOn: '2026-05-15', until: '2026-05-20', confirmed: true }),
      // 期限切れ -> 除外
      makeOffer({ id: offerUuid2, packGrams: 200, checkedOn: '2026-05-15', until: '2026-05-19', confirmed: true }),
      // 14日前かつ無期限 -> confirmed=trueのまま
      makeOffer({ id: '44444444-4444-4444-8444-444444444444', packGrams: 300, checkedOn: '2026-05-06', until: null, confirmed: true }),
      // 15日前かつ無期限 -> confirmed=falseに降格
      makeOffer({ id: '55555555-5555-4555-8555-555555555555', packGrams: 400, checkedOn: '2026-05-05', until: null, confirmed: true }),
      // 未来の確認日 -> 除外
      makeOffer({ id: '66666666-6666-4666-8666-666666666666', packGrams: 500, checkedOn: '2026-05-21', until: null, confirmed: true }),
    ]

    const result = availableOffers(offers, today)
    expect(result.map((o) => [o.packGrams, o.confirmed])).toEqual([
      [400, false],
      [300, true],
      [100, true],
    ])
  })
})
