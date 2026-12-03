import { describe, expect, it } from 'vitest'
import { parseReceiptText } from '../src/domain/receiptText'

describe('レシート候補から明示的な商品外の料金を除外する', () => {
  it('送料・手数料・明示された税別価格を商品にしない', () => {
    const receipt = [
      '送 料 550円',
      '決 済 手 数 料 110円',
      '税 別 価 格 500円',
      '本体価格 500円',
      'トマト 税抜 99円',
      '絹ごし豆腐 98円',
      '配送料: ￥330',
      '大根 ￥120',
    ].join('\n')
    expect(parseReceiptText(receipt)).toEqual([
      { line: 6, name: '絹ごし豆腐', amount: 98 },
      { line: 8, name: '大根', amount: 120 },
    ])
  })
})
