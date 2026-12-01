import { offerSchema, type Offer } from './pricing'

const fields = ['foodId', 'packGrams', 'price', 'available', 'checkedOn', 'until', 'source']
const key = (offer: Offer) => JSON.stringify([offer.storeId, offer.foodId, offer.packGrams, offer.checkedOn])

// Only explicitly authorised feeds; no network or HTML interpretation.
export function parseOfferFeed(text: string, storeId: string, today: string, makeId = () => crypto.randomUUID()): Offer[] {
  if (text.length > 100_000) throw new Error('入力は10万文字までです。')
  const raw: unknown = JSON.parse(text)
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50) throw new Error('JSON配列で1〜50件を指定してください。')
  const seen = new Set<string>()
  return raw.map((row: unknown, index) => {
    const fail = () => new Error(`${index + 1}件目：食材ID、可食部g、税込価格、購入可否、確認日、有効期限、出典URLを確認してください。`)
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== fields.length || !fields.every(f => Object.hasOwn(row, f))) throw fail()
    const result = offerSchema.safeParse({ ...row, id: makeId(), storeId, confirmed: false })
    if (!result.success || !result.data.source || result.data.checkedOn > today || !result.data.until || result.data.until < today) throw fail()
    const k = key(result.data)
    if (seen.has(k)) throw new Error(`${index + 1}件目：同一食材・量・確認日の重複があります。`)
    seen.add(k)
    return result.data
  })
}

export function appendOfferFeed(history: Offer[], preview: Offer[], confirmed: boolean): Offer[] {
  const keys = new Set(history.map(key))
  for (const offer of preview) {
    const k = key(offer)
    if (keys.has(k)) throw new Error('同一店舗・食材・量・確認日の価格が登録済みです。既存価格は上書きしません。')
    keys.add(k)
  }
  if (history.length + preview.length > 600) throw new Error('価格履歴が上限に達します。')
  return [...history, ...preview.map(offer => ({ ...offer, confirmed }))]
}
