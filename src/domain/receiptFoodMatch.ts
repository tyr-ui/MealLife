import { foodFor } from './ingredientPaste'
import type { FoodId } from './catalog'
import type { ReceiptCandidate } from './receiptText'

const receiptAliases: Readonly<Record<string, FoodId>> = {
  '鶏ムネ': 'chickenBreast', '鶏胸': 'chickenBreast', '鶏むね': 'chickenBreast',
  '鶏モモ': 'chickenThigh', '鶏もも肉': 'chickenThigh',
  '豚ひき': 'groundPork', '豚ミンチ': 'groundPork',
  '絹とうふ': 'tofu', '絹豆腐': 'tofu', '木綿とうふ': 'firmTofu',
  '緑豆モヤシ': 'beanSprouts', 'エノキ茸': 'enoki', '玉ネギ': 'onion',
}

export function receiptFood(name: string): FoodId | '' {
  const key = name.normalize('NFKC').trim().replace(/\s+/g, '')
  // Do not strip brands, weights, cuts, or ambiguous modifiers.
  return foodFor(key) || (Object.hasOwn(receiptAliases, key) ? receiptAliases[key] ?? '' : '')
}

type PurchaseTarget = { id: string; foodId: FoodId; missingAmount: boolean }

// Suggest a row only when exactly one receipt candidate and one purchase target
// exist for that food, including already-recorded targets in the ambiguity check.
export function uniqueReceiptMatches(candidates: ReceiptCandidate[], targets: PurchaseTarget[]) {
  const matches: { targetId: string; candidate: ReceiptCandidate }[] = []
  for (const candidate of candidates) {
    const food = receiptFood(candidate.name)
    if (!food || candidates.filter(c => receiptFood(c.name) === food).length !== 1) continue
    const possible = targets.filter(t => t.foodId === food)
    const target = possible[0]
    if (possible.length === 1 && target?.missingAmount) matches.push({ targetId: target.id, candidate })
  }
  return matches
}
