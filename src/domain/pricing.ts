import { z } from 'zod'
import { foodIds, type FoodId } from './catalog'
import type { Lot } from './state'
import { isRecipeUrl } from './recipeLinks'

export const yen = z.number().int().min(0).max(1_000_000)
const id = z.uuid()
export const storeSchema = z.strictObject({
  id, name: z.string().trim().min(1).max(50),
  channel: z.enum(['store', 'delivery']),
  minimum: yen,
  deliveryFee: yen,
  freeDeliveryAt: yen.nullable(),
  serviceFee: yen,
  extraMembership: yen,
  transport: yen,
  minutes: z.number().int().min(0).max(1440),
  deliveryConfirmed: z.boolean(),
  coupon: z.strictObject({ yen, minimum: yen, until: z.iso.date() }).nullable(),
  pointsUsed: yen,
  earnRate: z.number().min(0).max(30).multipleOf(0.1),
})
export const offerSchema = z.strictObject({
  id, storeId: id, foodId: z.enum(foodIds()),
  packGrams: z.number().min(0.25).max(1_000_000).multipleOf(0.25),
  price: yen, confirmed: z.boolean(), available: z.boolean(),
  checkedOn: z.iso.date(), until: z.iso.date().nullable(),
  source: z.string().trim().max(2048).refine(isRecipeUrl, { abort: true }).nullable(),
}).refine(({ checkedOn, until }) => !until || checkedOn <= until)

export type Store = z.infer<typeof storeSchema>
export type Offer = z.infer<typeof offerSchema>
type Need = { foodId: FoodId; needed: number }
type BasketLine = { offer: Offer; packs: number; grams: number; excess: number; total: number }

export function quoteStore(store: Store, lines: BasketLine[], today: string) {
  const subtotal = lines.reduce((total, item) => total + item.total, 0)
  if (store.channel === 'delivery' && (!store.deliveryConfirmed || subtotal < store.minimum)) return undefined
  // Coupon and shipping thresholds use the tax-inclusive product subtotal before discounts.
  const coupon = store.coupon && store.coupon.until >= today && subtotal >= store.coupon.minimum
    ? Math.min(subtotal, store.coupon.yen) : 0
  const delivery = store.channel === 'delivery' &&
    (store.freeDeliveryAt === null || subtotal < store.freeDeliveryAt) ? store.deliveryFee : 0
  const pointsUsed = Math.min(store.pointsUsed, subtotal - coupon)
  const earned = Math.floor((subtotal - coupon - pointsUsed) * Math.round(store.earnRate * 10) / 1000)
  const additional = delivery + store.serviceFee + store.extraMembership + store.transport
  const cash = subtotal - coupon - pointsUsed + additional
  const burden = cash + pointsUsed - earned
  return { store, lines, subtotal, coupon, delivery, pointsUsed, earned, cash, burden, minutes: store.minutes }
}

function searchStoreGroup(needs: Need[], group: Store[], offers: Offer[], today: string) {
  let paths: { lines: BasketLine[]; total: number; estimated: number; excess: number }[] =
    [{ lines: [], total: 0, estimated: 0, excess: 0 }]
  for (const need of needs) {
    const choices = group.flatMap((store) => offers.filter((offer) => offer.storeId === store.id && offer.foodId === need.foodId)
      .map((offer) => {
        const packs = Math.ceil(need.needed / offer.packGrams)
        const grams = packs * offer.packGrams
        return { offer, packs, grams, excess: grams - need.needed, total: packs * offer.price }
      }).sort((a, b) => Number(!a.offer.confirmed) - Number(!b.offer.confirmed) || a.total - b.total || a.excess - b.excess).slice(0, 2))
    if (choices.length === 0) return undefined
    paths = paths.flatMap((path) => choices.map((line) => ({
      lines: [...path.lines, line],
      total: path.total + line.total,
      estimated: path.estimated + Number(!line.offer.confirmed),
      excess: path.excess + line.excess,
    }))).sort((a, b) => a.estimated - b.estimated || a.total - b.total || a.excess - b.excess)
      .slice(0, 64)
  }
  const estimates = paths.flatMap(({ lines }) => {
    const quotes = group.map((store) => {
      const used = lines.filter((line) => line.offer.storeId === store.id)
      return used.length ? quoteStore(store, used, today) : undefined
    })
    if (quotes.some((quote) => !quote)) return []
    const shops = quotes.map((quote) => quote!)
    return [{
      shops,
      confidence: lines.every(({ offer }) => offer.confirmed) ? 'confirmed' as const : 'estimated' as const,
      cash: shops.reduce((total, shop) => total + shop.cash, 0),
      burden: shops.reduce((total, shop) => total + shop.burden, 0),
      minutes: shops.reduce((total, shop) => total + shop.minutes, 0),
    }]
  })
  return estimates.sort((a, b) =>
    Number(a.confidence === 'estimated') - Number(b.confidence === 'estimated') ||
    a.burden - b.burden || a.minutes - b.minutes || a.cash - b.cash)[0]
}

function latestOffers(offers: Offer[], today: string) {
  const latest = new Map<string, Offer>()
  for (const offer of offers.filter((offer) => offer.checkedOn <= today).sort((a, b) => a.checkedOn.localeCompare(b.checkedOn))) {
    latest.set([offer.storeId, offer.foodId, offer.packGrams].join(':'), offer)
  }
  return [...latest.values()]
}

export function availableOffers(offers: Offer[], today: string) {
  return latestOffers(offers, today).filter((offer) => offer.available && (!offer.until || today <= offer.until))
}

const dayJst = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' })

export function pricesWithHistory(offers: Offer[], lots: Lot[], today: string) {
  const explicit = latestOffers(offers, today)
  const blocked = new Set(explicit.filter((offer) => !offer.available || !offer.until || offer.until >= today)
    .map(({ storeId, foodId }) => storeId + ':' + foodId))
  const estimates: Offer[] = []
  for (const lot of [...lots].sort((a, b) => b.at.localeCompare(a.at))) {
    const purchase = lot.purchase
    if (!purchase?.storeId || purchase.spent === null) continue
    const date = dayJst.format(new Date(lot.at))
    const key = purchase.storeId + ':' + lot.foodId
    if (date > today || blocked.has(key)) continue
    blocked.add(key)
    estimates.push({
      id: lot.id, foodId: lot.foodId, storeId: purchase.storeId, packGrams: purchase.grams, price: purchase.spent,
      confirmed: false, available: true, checkedOn: date, until: null, source: null,
    })
  }
  return [...availableOffers(offers, today), ...estimates]
}

export function compareBaskets(needs: Need[], stores: Store[], offers: Offer[], today: string) {
  const live = availableOffers(offers, today)
  const groups = stores.flatMap((store, index) => [[store], ...stores.slice(index + 1).map((other) => [store, other])])
  const options = needs.length ? groups.flatMap((group) => {
    const option = searchStoreGroup(needs, group, live, today)
    return option ? [option] : []
  }).sort((a, b) => Number(a.confidence === 'estimated') - Number(b.confidence === 'estimated') ||
    a.burden - b.burden || a.minutes - b.minutes || a.cash - b.cash) : []
  const missing = needs.filter(({ foodId }) => !live.some((offer) => offer.foodId === foodId)).map(({ foodId }) => foodId)
  return { options, missing }
}
