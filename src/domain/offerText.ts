import { receiptFood } from './receiptFoodMatch'
import { parseOfferFeed } from './offerFeed'

/** A strict convenience format, not a provider-specific notification parser. */
export function offerTextToJson(text: string, storeId: string, today: string, until: string, source: string): string {
  if (text.length > 10000) throw Error('商品情報は1万文字までです。')
  const lines = text.split(/\r?\n/).map(line => line.normalize('NFKC').trim()).filter(Boolean)
  if (!lines.length || lines.length > 50) throw Error('1〜50行の商品情報を入力してください。')
  const rows = lines.map((line, index) => {
    const fail = () => Error(`${index + 1}行目：食材名、販売単位の可食部g、税込価格を確認してください。100g当たり価格・税抜価格・個数だけの情報は対応しません。`)
    const match = /^(.+?)\s+([0-9]+(?:\.[0-9]+)?)\s*g\s+税込\s*([0-9]+(?:,[0-9]{3})*)\s*円$/i.exec(line)
    if (!match || !match[1] || !match[2] || !match[3]) throw fail()
    const foodId = receiptFood(match[1])
    if (!foodId) throw fail()
    return { foodId, packGrams: Number(match[2]), price: Number(match[3].replaceAll(',', '')), available: true, checkedOn: today, until, source: source.trim() }
  })
  const json = JSON.stringify(rows, null, 2)
  // Reuse the same input validation as other feed sources. Never save here.
  parseOfferFeed(json, storeId, today)
  return json
}
