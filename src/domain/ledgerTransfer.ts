import { z } from 'zod'
import type { budgetReceiptDraft } from './budgetReceiptDraft'

const transferPrefix = 'MealLife receipt v1 '
const isControl = (char: string) => { const code = char.charCodeAt(0); return code < 32 || code === 127 || code === 0x2028 || code === 0x2029 }
const transferSchema = z.strictObject({
  version: z.literal(1),
  currency: z.literal('JPY'),
  date: z.iso.date().refine(value => /^20\d{2}-/.test(value)),
  store: z.string().trim().min(1).max(50).refine(value => !Array.from(value).some(isControl)),
  receiptTotal: z.number().int().min(1).max(100000000),
  foodSubtotal: z.number().int().min(1).max(100000000),
}).refine(value => value.foodSubtotal <= value.receiptTotal, '食費が支払総額を超えています。')

export type LedgerTransfer = z.infer<typeof transferSchema>

export function formatLedgerTransfer(draft: Pick<ReturnType<typeof budgetReceiptDraft>, 'date' | 'store' | 'receiptTotal' | 'foodSubtotal'>) {
  const payload = transferSchema.parse({
    version: 1, currency: 'JPY', date: draft.date,
    store: Array.from(draft.store, char => isControl(char) ? ' ' : char).join('').trim(),
    receiptTotal: draft.receiptTotal, foodSubtotal: draft.foodSubtotal,
  })
  // First two lines also work with the ledger's existing receipt-text input.
  return payload.date + '\n合計 ' + payload.receiptTotal + '円\n' + transferPrefix + JSON.stringify(payload)
}

export function parseLedgerTransfer(text: string): LedgerTransfer {
  if (text.length > 2000) throw Error('連携データが長すぎます。')
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n')
  if (lines.length !== 3 || !lines[2]!.startsWith(transferPrefix)) throw Error('MealLife連携形式を確認してください。')
  const payload = transferSchema.parse(JSON.parse(lines[2]!.slice(transferPrefix.length)))
  if (lines[0] !== payload.date || lines[1] !== '合計 ' + payload.receiptTotal + '円') throw Error('日付または支払総額が一致しません。')
  return payload
}
