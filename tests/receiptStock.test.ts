import { expect, it } from 'vitest'
import { addReceiptStock } from '../src/domain/receiptStock'
import { defaultState } from '../src/domain/state'

it('rejects duplicate receipt food in one batch without recording any row',()=>{
  const state=defaultState()
  const first={id:crypto.randomUUID(),foodId:'tofu' as const,grams:'150',spent:'98'}
  const second={...first,id:crypto.randomUUID(),grams:'200',spent:'108'}
  const at='2026-11-23T10:00:00Z'
  expect(()=>addReceiptStock(state,[first,second],null,at)).toThrow('同じ食材が複数行で選択されています')
  expect(state.lots).toEqual([])
  const result=addReceiptStock(state,[first,{...second,foodId:'chickenBreast'}],null,at)
  expect(result.lots).toHaveLength(2)
  expect(()=>addReceiptStock(result,[{...first,id:crypto.randomUUID()}],null,at)).toThrow('今日の購入履歴にあります')
})
