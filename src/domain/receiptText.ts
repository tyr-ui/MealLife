export type ReceiptCandidate = { line: number; name: string; amount: number }

// Conservative receipt-text parser: no assumptions about tax, quantity or food ID.
export function parseReceiptText(text: string): ReceiptCandidate[] {
  if (text.length > 20_000) throw new Error('認識テキストは2万文字までです。')
  const result: ReceiptCandidate[] = []
  for (const [index, original] of text.split(/\r?\n/).entries()) {
    const line = original.normalize('NFKC').trim()
    if (!line || line.length > 120 || /合計|小計|お預|お釣|おつり|釣銭|消費税|内税|外税|税額|税率|対象額|値引|割引|クーポン|ポイント|支払|現金|カード|領収|電話|登録番号|レジ|単価|残高|取引|会員|担当|預り|お買上|お買い上げ|[0-9]{2}:[0-9]{2}/u.test(line)) continue
    // OCR can split charge labels with spaces. These explicit charges are
    // not purchased foods; a marked net price is not an actual payment.
    const amountLabel = line.replace(/\s/g, '')
    if (/^(?:送料|配送料|配送費|決済手数料|取扱手数料|サービス手数料|手数料)(?=[:¥\\0-9]|$)/u.test(amountLabel) ||
        /(?:税抜(?:き)?|税別|本体価格)/u.test(amountLabel)) continue
    const match = /^(.*?)\s*(?:[¥\\]\s*([0-9]+(?:,[0-9]{3})*)\s*円?|\s+([0-9]+(?:,[0-9]{3})*)\s*円?|([0-9]+(?:,[0-9]{3})*)\s*円)\s*[※*]?$/u.exec(line)
    if (!match) continue
    const name = (match[1] ?? '').trim()
    // The lazy name group must not absorb the prefix of a malformed amount
    // (12.5円 -> 5円, 1,20円 -> 20円). Do not guess a decimal or broken grouping.
    if (/[0-9]\s*[.,]$|(?:^|\s)[.,]$|[¥\\]/u.test(name)) continue
    if (!name || name.length > 80 || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name) || /[-−△▲]$/.test(name) || /[0-9]$/.test(name) && !/\s[0-9]/.test(line)) continue
    const amountText = match[2] ?? match[3] ?? match[4]
    if (amountText === undefined) continue
    const amount = Number(amountText.replaceAll(',', ''))
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000) continue
    result.push({ line: index + 1, name, amount })
    if (result.length > 100) throw new Error('候補は100件までです。必要な部分だけ貼り付けてください。')
  }
  return result
}
