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


describe('金額の末尾だけを誤って候補にしない', () => {
  it('小数・不正な桁区切り・分断した区切りを除外して正常な整数を残す', () => {
    expect(parseReceiptText([
      '豆腐 12.5円', '豆腐 1,20円', '豆腐 1.234円', '豆腐 ￥12.5円',
      '豆腐 12． 5円', '豆腐 1,23,456円', '豆腐 .5円', '豆腐 ￥1,20円',
      '豆腐 1,234円', '豆腐98円', '牛乳 200ml 198円', '豆腐 12.5g 98円',
      '豆腐 ￥ 1,234', '豆腐 ９８円※',
    ].join('\n'))).toEqual([
      { line: 9, name: '豆腐', amount: 1234 },
      { line: 10, name: '豆腐', amount: 98 },
      { line: 11, name: '牛乳 200ml', amount: 198 },
      { line: 12, name: '豆腐 12.5g', amount: 98 },
      { line: 13, name: '豆腐', amount: 1234 },
      { line: 14, name: '豆腐', amount: 98 },
    ])
  })
})
