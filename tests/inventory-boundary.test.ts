import { it } from 'vitest'
import assert from 'node:assert/strict'
import {
  validPurchasedGrams,
  validPurchaseSpent,
} from '../src/domain/inventory'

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
