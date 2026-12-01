import { describe, expect, it } from 'vitest'
import { budgetReceiptDraft } from '../src/domain/budgetReceiptDraft'
import { defaultState, type Lot, type State } from '../src/domain/state'
import { storeSchema } from '../src/domain/pricing'

const storeId='11111111-1111-4111-8111-111111111111'
const secondStore='22222222-2222-4222-8222-222222222222'
const store=storeSchema.parse({id:storeId,name:'架空スーパー',channel:'store',minimum:0,deliveryFee:0,freeDeliveryAt:null,serviceFee:0,extraMembership:0,transport:0,minutes:10,deliveryConfirmed:false,coupon:null,pointsUsed:0,earnRate:0})
function lot(n:number, spent:number|null, store=storeId, at='2026-11-30T15:00:00.000Z'):Lot{
 return {id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,foodId:'rice',grams:100,measured:true,location:'常温',expiry:null,opened:null,source:'purchase',at,purchase:{grams:100,spent,storeId:store}}
}
const lots=[lot(1,300),lot(2,200),lot(3,null),lot(4,100,secondStore),lot(5,100,storeId,'2026-11-29T15:00:00.000Z')]
const state:State={...defaultState(),lots,stores:[store,{...store,id:secondStore}]}
const ids=(...indexes:number[])=>indexes.map(i=>lots[i]!.id)
describe('household ledger receipt handoff',()=>{
 it('preserves the actual receipt total separately from food subtotal',()=>{
  const result=budgetReceiptDraft(state,ids(0,1),800)
  expect(result).toMatchObject({date:'2026-12-01',foodSubtotal:500,receiptTotal:800,unallocated:300,text:'2026-12-01\n合計 800円'})
  expect(result.memo).toContain('食費 500円')
  expect(result.memo).toContain('その他・未分類 300円')
  expect(budgetReceiptDraft(state,ids(0,1),500).unallocated).toBe(0)
 })
 it('rejects unknown amounts, different receipt dates or stores and repeated IDs',()=>{
  for(const selected of [ids(0,2),ids(0,3),ids(0,4),ids(0,0),[],['missing']])expect(()=>budgetReceiptDraft(state,selected,800)).toThrow()
 })
 it('requires a verified positive integer total at least as large as the selected food subtotal',()=>{
  for(const total of [0,499,500.5,NaN,Infinity,100000001])expect(()=>budgetReceiptDraft(state,ids(0,1),total)).toThrow()
 })
})
