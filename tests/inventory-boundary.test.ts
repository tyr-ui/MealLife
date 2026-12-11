import { it } from 'vitest'
import assert from 'node:assert/strict'
import {
  earlierShoppingShortfall,
  shoppingListText,
  validPurchasedGrams,
  validPurchaseSpent,
} from '../src/domain/inventory.ts'

it('validPurchasedGrams: 0.25g刻みと上下限の境界を判定する', () => {
  assert.equal(validPurchasedGrams(0.25), true)
  assert.equal(validPurchasedGrams(1_000_000), true)
  assert.equal(validPurchasedGrams(12.75), true)

  assert.equal(validPurchasedGrams(0), false)
  assert.equal(validPurchasedGrams(0.24), false)
  assert.equal(validPurchasedGrams(0.3), false)
  assert.equal(validPurchasedGrams(1_000_000.25), false)
  assert.equal(validPurchasedGrams(Number.NaN), false)
  assert.equal(validPurchasedGrams(Number.POSITIVE_INFINITY), false)
})

it('validPurchaseSpent: nullと0〜1,000,000円の整数境界を判定する', () => {
  assert.equal(validPurchaseSpent(null), true)
  assert.equal(validPurchaseSpent(0), true)
  assert.equal(validPurchaseSpent(1_000_000), true)

  assert.equal(validPurchaseSpent(-1), false)
  assert.equal(validPurchaseSpent(1.5), false)
  assert.equal(validPurchaseSpent(1_000_001), false)
  assert.equal(validPurchaseSpent(Number.NaN), false)
})

it('earlierShoppingShortfall: 表示週より前の不足分文言を返す', () => {
  assert.equal(earlierShoppingShortfall(150), '表示週より前の不足 150 g を含む')
})

it('shoppingListText: 週範囲・作成日・前週不足・数量不明注記を整形する', () => {
  const text = shoppingListText(
    [
      {
        foodId: 'soy',
        needed: 250,
        previous: 50,
        pack: 500,
        packs: 1,
        grams: 500,
        unknown: true,
      },
    ],
    '2026-05-04',
    '2026-05-01',
  )
  assert.match(text, /^買い物リスト（2026-05-04〜2026-05-10／作成日 2026-05-01）/)
  assert.match(text, /表示週より前の不足 50 g を含む/)
  assert.match(text, /※数量不明の在庫あり・購入前に確認/)
})
