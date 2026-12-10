import { z } from 'zod'
import { foodIds, type FoodId } from './catalog'
import { addDays } from './dates'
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
}).refine(({ checkedOn, until }) => !until || checkedOn <= until, { path: ['until'], message: '販売価格の期限は確認日以降にしてください。' })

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

type SearchPath = { lines: BasketLine[]; subtotals: number[]; used: number; estimated: boolean; excess: number }
const maximumBasketPaths = 512
export type BasketPriority = 'burden' | 'cash' | 'time'
type Comparable = {confidence:'confirmed'|'estimated';cash:number;burden:number;minutes:number}
function comparePriority(a:Comparable,b:Comparable,priority:BasketPriority){
  const confidence=Number(a.confidence==='estimated')-Number(b.confidence==='estimated')
  if(confidence)return confidence
  if(priority==='cash')return a.cash-b.cash||a.burden-b.burden||a.minutes-b.minutes
  if(priority==='time')return a.minutes-b.minutes||a.burden-b.burden||a.cash-b.cash
  return a.burden-b.burden||a.minutes-b.minutes||a.cash-b.cash
}

function boundaryDistance(path: SearchPath, store: Store, index: number, today: string) {
  const subtotal = path.subtotals[index] ?? 0
  const targets = [
    store.channel === 'delivery' ? store.minimum : 0,
    store.channel === 'delivery' ? store.freeDeliveryAt ?? 0 : 0,
    store.coupon && store.coupon.until >= today ? store.coupon.minimum : 0,
  ].filter((value) => value > 0)
  return targets.length ? Math.min(...targets.map((value) => Math.abs(subtotal - value))) : Infinity
}

function partialBurden(path: SearchPath, group: Store[], today: string, priority: BasketPriority) {
  return group.reduce((sum, store, index) => {
    if (!(path.used & (1 << index))) return sum
    const lines = path.lines.filter((line) => line.offer.storeId === store.id)
    const quote = quoteStore({ ...store, minimum: 0 }, lines, today)
    const gap = store.channel === 'delivery' ? Math.max(0, store.minimum - (path.subtotals[index] ?? 0)) : 0
    return sum + ((priority==='cash'?quote?.cash:quote?.burden) ?? Infinity) + gap
  }, 0)
}

function searchStoreGroup(needs: Need[], group: Store[], offers: Offer[], today: string, priority: BasketPriority) {
  if (group.some((store) => store.channel === 'delivery' && !store.deliveryConfirmed)) return { truncated: false }
  let truncated = false
  let paths: SearchPath[] = [{ lines: [], subtotals: group.map(() => 0), used: 0, estimated: false, excess: 0 }]
  for (const need of needs) {
    const choices = group.flatMap((store, index) => offers.filter((offer) => offer.storeId === store.id && offer.foodId === need.foodId)
      .map((offer) => {
        const packs = Math.ceil(need.needed / offer.packGrams)
        const grams = packs * offer.packGrams
        return { index, line: { offer, packs, grams, excess: grams - need.needed, total: packs * offer.price } }
      }))
    if (choices.length === 0) return { truncated: false }
    const candidates = new Map<string, SearchPath>()
    for (const path of paths) {
      for (const { index, line } of choices) {
        const next: SearchPath = {
          lines: [...path.lines, line],
          subtotals: path.subtotals.map((subtotal, i) => subtotal + (i === index ? line.total : 0)),
          used: path.used | (1 << index),
          estimated: path.estimated || !line.offer.confirmed,
          excess: path.excess + line.excess,
        }
        // Equal per-store subtotals have identical future fees, discounts, and points.
        const key = [next.used, Number(next.estimated), ...next.subtotals].join(':')
        const known = candidates.get(key)
        if (!known || known.excess > next.excess) candidates.set(key, next)
      }
    }
    paths = [...candidates.values()]
    if (paths.length > maximumBasketPaths) {
      truncated = true
      const scored = paths.map((path) => ({ path, burden: partialBurden(path, group, today, priority) }))
        .sort((a, b) => Number(a.path.estimated) - Number(b.path.estimated) || a.burden - b.burden || a.path.excess - b.path.excess)
      const kept = new Set<SearchPath>()
      for (const [index, store] of group.entries()) {
        const near = scored.map(({ path }) => ({ path, distance: boundaryDistance(path, store, index, today) }))
          .filter(({ distance, path }) => Number.isFinite(distance) && Boolean(path.used & (1 << index)))
          .sort((a, b) => a.distance - b.distance)
        for (const { path } of near.slice(0, 64)) kept.add(path)
      }
      for (const { path } of scored) {
        if (kept.size >= maximumBasketPaths) break
        kept.add(path)
      }
      paths = [...kept]
    }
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
  const option = estimates.sort((a,b)=>comparePriority(a,b,priority))[0]
  return { option, truncated }
}

function latestOffers(offers: Offer[], today: string) {
  const latest = new Map<string, Offer>()
  for (const offer of offers.filter((offer) => offer.checkedOn <= today).sort((a, b) => a.checkedOn.localeCompare(b.checkedOn))) {
    latest.set([offer.storeId, offer.foodId, offer.packGrams].join(':'), offer)
  }
  return [...latest.values()]
}

export function availableOffers(offers: Offer[], today: string) {
  const recent = addDays(today, -14)
  return latestOffers(offers, today).filter((offer) => offer.available && (!offer.until || today <= offer.until))
    .map((offer) => offer.confirmed && !offer.until && offer.checkedOn < recent ? { ...offer, confirmed: false } : offer)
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

export function compareBaskets(needs: Need[], stores: Store[], offers: Offer[], today: string, priority: BasketPriority='burden', confirmedOnly=false) {
  const eligible=stores.filter(s=>s.channel==='store'||s.deliveryConfirmed)
  const ids=new Set(eligible.map(s=>s.id))
  const live = availableOffers(offers, today).filter(o=>ids.has(o.storeId)&&(!confirmedOnly||o.confirmed))
  const groups = eligible.flatMap((store, index) => [[store], ...eligible.slice(index + 1).map((other) => [store, other])])
  const results = needs.length ? groups.map((group) => searchStoreGroup(needs, group, live, today, priority)) : []
  const options = results.flatMap(({ option }) => option ? [option] : []).sort((a,b)=>comparePriority(a,b,priority))
  const missing = needs.filter(({ foodId }) => !live.some((offer) => offer.foodId === foodId)).map(({ foodId }) => foodId)
  return { options, missing, ...(results.some(({ truncated }) => truncated) ? { truncated: true } : {}) }
}

const shelfStaples = new Set<FoodId>(['rice', 'brownRice', 'oats', 'salt', 'sugar', 'starch', 'soy', 'vinegar', 'oil', 'canola', 'sesameOil', 'nori', 'seaweed'])

export function isShelfStaple(food: FoodId) {
  return shelfStaples.has(food)
}

export function compareAdvancePurchase(
  plan: ReturnType<typeof compareBaskets>['options'][number],
  offer: Offer, future: Need, storageGrams: number, productExpiry: string, plannedThrough: string, today: string,
) {
  const shop = plan.shops.find((item) => item.store.id === offer.storeId)
  if (plan.confidence !== 'confirmed' || !shop || shop.store.channel !== 'delivery' || shop.delivery <= 0 ||
      !offer.confirmed || !isShelfStaple(offer.foodId) || offer.foodId !== future.foodId ||
      productExpiry < plannedThrough || storageGrams <= 0) return undefined
  const surplus = plan.shops.flatMap((item) => item.lines)
    .reduce((total, item) => total + (item.offer.foodId === future.foodId ? item.excess : 0), 0)
  const capacity = Math.min(storageGrams, future.needed - surplus)
  const packs = Math.ceil(((shop.store.freeDeliveryAt ?? Infinity) - shop.subtotal) / offer.price)
  if (!Number.isFinite(packs) || packs <= 0 || packs * offer.packGrams > capacity) return undefined
  const added = { offer, packs, grams: packs * offer.packGrams, excess: 0, total: packs * offer.price }
  const updated = quoteStore(shop.store, [...shop.lines, added], today)
  if (!updated || updated.delivery > 0 || updated.cash > shop.cash || updated.burden > shop.burden ||
      (updated.cash === shop.cash && updated.burden === shop.burden)) return undefined
  return { added, cashSaved: shop.cash - updated.cash, burdenSaved: shop.burden - updated.burden }
}
