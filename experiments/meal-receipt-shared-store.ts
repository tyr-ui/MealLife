// Emulator-only legacy shared-plan proof of concept. Do not import in the app.
// Receipt data has its own revision, independent of strict State/archived plan JSON.
import {doc,runTransaction} from 'firebase/firestore'
import {cloudReferences,type CloudSession} from '../src/data/cloud'
import {decodeShared,dataJson,sharedDocumentSchema} from '../src/data/sharedState'
import {confirmMealReceipt,copyConfirmedMealReceipt,parseReceiptRecords} from './meal-receipt-v2'
import {z} from 'zod'

const limit=150000
const envelope=z.strictObject({revision:z.number().int().min(1).max(2147483647),json:z.string()})
const body=z.strictObject({records:z.unknown()})
export function mealReceiptRef(session:CloudSession){
 return doc(session.db,'households',session.household,'receiptTrial','active')
}
export async function confirmSharedMealReceipt(session:CloudSession,expectedPlanRevision:number,ids:string[],total:number,generate:()=>string=()=>crypto.randomUUID()){
 const ref=mealReceiptRef(session),plan=cloudReferences(session).shared
 // Keep the ID stable across transaction retries, but never expose an uncommitted ID.
 let proposed:string|undefined
 return runTransaction(session.db,async tx=>{
  const [planDoc,receiptDoc]=await Promise.all([tx.get(plan),tx.get(ref)])
  const current=sharedDocumentSchema.parse(planDoc.data())
  if(current.revision!==expectedPlanRevision)throw Error('購入記録が変更されました。最新の内容を確認してください。')
  const state=decodeShared(current)
  const saved=receiptDoc.exists()?envelope.parse(receiptDoc.data()):null
  const records=saved?parseReceiptRecords(body.parse(JSON.parse(saved.json)).records):[]
  const next=confirmMealReceipt(state,records,ids,total,()=>proposed??=generate())
  const json=dataJson({records:next.records},limit)
  if(json!==saved?.json)tx.set(ref,{revision:(saved?.revision??0)+1,json})
  return copyConfirmedMealReceipt(state,next.records,next.receipt.receiptId)
 })
}
