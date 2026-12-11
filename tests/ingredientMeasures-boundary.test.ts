import { it } from 'vitest'
import assert from 'node:assert/strict'
import {
  convertMeasure,
  parseMeasureAmount,
  spoonGrams,
  suggestedMeasure,
} from '../src/domain/ingredientMeasures.ts'

it('parseMeasureAmount: 分数・全角・上下限と不正値を判定する', () => {
  assert.equal(parseMeasureAmount('1/2'), 0.5)
  assert.equal(parseMeasureAmount('1 ⁄ 4'), 0.25)
  assert.equal(parseMeasureAmount('２．５'), 2.5)
  assert.equal(parseMeasureAmount('9999'), 9999)

  assert.equal(parseMeasureAmount('0'), undefined)
  assert.equal(parseMeasureAmount('10000'), undefined)
  assert.equal(parseMeasureAmount('1/0'), undefined)
  assert.equal(parseMeasureAmount('-1'), undefined)
  assert.equal(parseMeasureAmount('abc'), undefined)
})

it('suggestedMeasure: 前置・後置・全角・範囲外を判定する', () => {
  assert.deepEqual(suggestedMeasure('大さじ 1/2'), { unit: '大さじ', amount: '1/2' })
  assert.deepEqual(suggestedMeasure('小さじ２'), { unit: '小さじ', amount: '2' })
  assert.deepEqual(suggestedMeasure('200 ML'), { unit: 'ml', amount: '200' })
  assert.equal(suggestedMeasure('大さじ 0'), undefined)
  assert.equal(suggestedMeasure('適量'), undefined)
})

it('spoonGrams: 小さじ・大さじの換算と未定義食材を判定する', () => {
  assert.equal(spoonGrams('soy', '小さじ'), 6)
  assert.equal(spoonGrams('soy', '大さじ'), 18)
  assert.equal(spoonGrams('soy', '個'), undefined)
})

it('convertMeasure: 0.25g丸めと上下限の境界を判定する', () => {
  assert.deepEqual(convertMeasure('1/3', '10'), { grams: 3.25, rounded: true })
  assert.deepEqual(convertMeasure('0.5', '0.5'), { grams: 0.25, rounded: false })
  assert.deepEqual(convertMeasure('1000', '10'), { grams: 10000, rounded: false })

  assert.equal(convertMeasure('0.2', '1'), undefined)
  assert.equal(convertMeasure('1001', '10'), undefined)
  assert.equal(convertMeasure('0', '10'), undefined)
})
