// Experimental; not part of State or production sync/backup.
import {z} from 'zod'
import {budgetReceiptDraft} from '../src/domain/budgetReceiptDraft'
import {formatLedgerTransfer,parseLedgerTransfer} from '../src/domain/ledgerTransfer'
import type {State} from '../src/domain/state'

const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
const recordSchema=z.strictObject({
 receiptId:uuid,
 lotIds:z.array(z.uuid()).min(1).max(100),
 date:z.iso.date(),store:z.string().min(1).max(50),
 receiptTotal:z.number().int().min(1).max(100000000),
 foodSubtotal:z.number().int().min(1).max(100000000),
}).superRefine((record,ctx)=>{
 if(new Set(record.lotIds).size!==record.lotIds.length||record.foodSubtotal>record.receiptTotal)ctx.addIssue({code:'custom',message:'会計内容が不正です。'})
 // Reuse canonical v1 validation, requiring the saved fields to be unchanged by normalization.
 try{
  const p=parseLedgerTransfer(formatLedgerTransfer(record))
  if(p.store!==record.store)throw Error('store')
 }catch{ctx.addIssue({code:'custom',message:'会計形式を確認してください。'})}
})
const listSchema=z.array(recordSchema).max(20000).superRefine((records,ctx)=>{
 const ids=new Set<string>(),lots=new Set<string>()
 for(const r of records){
  if(ids.has(r.receiptId)||r.lotIds.some(id=>lots.has(id)))ctx.addIssue({code:'custom',message:'会計IDまたは購入記録が重複しています。'})
  ids.add(r.receiptId);for(const id of r.lotIds)lots.add(id)
 }
})
export type ReceiptRecord=z.infer<typeof recordSchema>
export function parseReceiptRecords(value:unknown):ReceiptRecord[]{return listSchema.parse(value)}
function snapshot(state:State,ids:string[],total:number){
 const p=parseLedgerTransfer(formatLedgerTransfer(budgetReceiptDraft(state,ids,total)))
 return {lotIds:[...ids].sort(),date:p.date,store:p.store,receiptTotal:p.receiptTotal,foodSubtotal:p.foodSubtotal}
}
function sameSnapshot(a:Omit<ReceiptRecord,'receiptId'>,b:Omit<ReceiptRecord,'receiptId'>){
 return a.date===b.date&&a.store===b.store&&a.receiptTotal===b.receiptTotal&&a.foodSubtotal===b.foodSubtotal&&JSON.stringify([...a.lotIds].sort())===JSON.stringify([...b.lotIds].sort())
}
// Call only after explicit confirmation; a caller must persist atomically before exporting.
export function confirmMealReceipt(state:State,records:ReceiptRecord[],ids:string[],total:number,createId:()=>string=()=>crypto.randomUUID()){
 const saved=parseReceiptRecords(records),current=snapshot(state,ids,total)
 const overlap=saved.filter(r=>r.lotIds.some(id=>current.lotIds.includes(id)))
 if(overlap.length){
  if(overlap.length===1&&sameSnapshot(overlap[0]!,current))return {records:saved,receipt:overlap[0]!}
  throw Error('既存会計と購入記録が重複または変更されています。新しい会計IDを発行しません。')
 }
 const receipt=recordSchema.parse({...current,receiptId:createId()})
 return {records:parseReceiptRecords([...saved,receipt]),receipt}
}
export function copyConfirmedMealReceipt(state:State,records:ReceiptRecord[],receiptId:string){
 const receipt=parseReceiptRecords(records).find(r=>r.receiptId===receiptId)
 if(!receipt||!sameSnapshot(receipt,snapshot(state,receipt.lotIds,receipt.receiptTotal)))throw Error('確定済み会計を確認してください。')
 const {date,store,receiptTotal,foodSubtotal}=receipt
 return date+'\n合計 '+receiptTotal+'円\nMealLife receipt v2 '+JSON.stringify({version:2,currency:'JPY',date,store,receiptTotal,foodSubtotal,receiptId})
}
