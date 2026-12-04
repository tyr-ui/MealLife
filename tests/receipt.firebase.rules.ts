import {readFileSync} from 'node:fs'
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing'
import {doc,getDocFromServer,setDoc,deleteDoc,type Firestore} from 'firebase/firestore'
import {expect,it} from 'vitest'
import {cloudReferences,createCloudHousehold,readMembership,updateCloudHousehold} from '../src/data/cloud'
import {defaultState,type Lot} from '../src/domain/state'
import {storeSchema} from '../src/domain/pricing'
import {confirmSharedMealReceipt,mealReceiptRef} from '../experiments/meal-receipt-shared-store'
import {parseReceiptRecords} from '../experiments/meal-receipt-v2'

it('会計ID実験: 共有購入記録を確認し別文書へ同時保存、元の計画と個人データを保護',async()=>{
 const original=readFileSync('firestore.rules','utf8')
 const marker='      match /plans/active {'
 expect(original.split(marker)).toHaveLength(2)
 // JSON is opaque to Rules. Prototype only, not production authorization.
 const fragment=`
      match /receiptTrial/active {
        allow get: if isMember(household);
        allow create: if isMember(household) && !exists(/databases/$(database)/documents/households/$(household)/migrationControl/lock) && validEnvelope(['revision','json'],150000) && request.resource.data.revision==1;
        allow update: if isMember(household) && !exists(/databases/$(database)/documents/households/$(household)/migrationControl/lock) && validEnvelope(['revision','json'],150000) && request.resource.data.revision==resource.data.revision+1;
      }
 `
 const env=await initializeTestEnvironment({projectId:'demo-meallife-receipt-trial',firestore:{rules:original.replace(marker,fragment+marker)}})
 try{
  const group='receipt-test'
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'households',group),{ownerUid:'a',partnerUid:'b'}))
  const client=(uid?:string)=>(uid?env.authenticatedContext(uid):env.unauthenticatedContext()).firestore() as unknown as Firestore
  const a=await readMembership(client('a'),group,'a'),b=await readMembership(client('b'),group,'b')
  const storeId='11111111-1111-4111-8111-111111111111',lotId='22222222-2222-4222-8222-222222222222'
  const store=storeSchema.parse({id:storeId,name:'架空スーパー',channel:'store',minimum:0,deliveryFee:0,freeDeliveryAt:null,serviceFee:0,extraMembership:0,transport:0,minutes:10,deliveryConfirmed:false,coupon:null,pointsUsed:0,earnRate:0})
  const lot:Lot={id:lotId,foodId:'rice',grams:100,measured:true,location:'常温',expiry:null,opened:null,source:'purchase',at:'2026-12-01T00:00:00.000Z',purchase:{grams:100,spent:300,storeId}}
  await createCloudHousehold(a,{...defaultState(),lots:[lot],stores:[store]})
  const planBefore=(await getDocFromServer(cloudReferences(a).shared)).data()
  const results=await Promise.allSettled([confirmSharedMealReceipt(a,1,[lotId],500,()=> '12345678-1234-4123-8123-123456789abc'),confirmSharedMealReceipt(b,1,[lotId],500,()=> '12345678-1234-4123-8123-123456789abd')])
  expect(results.some(r=>r.status==='fulfilled')).toBe(true)
  const saved=(await getDocFromServer(mealReceiptRef(b))).data()!
  expect(saved.revision).toBe(1)
  const records=parseReceiptRecords(JSON.parse(saved.json).records)
  expect(records).toHaveLength(1)
  const again=await confirmSharedMealReceipt(b,1,[lotId],500,()=>{throw Error('must not generate')})
  for(const result of results)if(result.status==='fulfilled')expect(result.value).toBe(again)
  expect((await getDocFromServer(mealReceiptRef(a))).data()).toEqual(saved)
  expect((await getDocFromServer(cloudReferences(a).shared)).data()).toEqual(planBefore)
  expect((await getDocFromServer(cloudReferences(a).personal)).exists()).toBe(false)
  await expect(confirmSharedMealReceipt(b,1,[lotId],600)).rejects.toThrow(/変更/)
  await updateCloudHousehold(a,{shared:1,personal:0},state=>({state:{...state,lots:state.lots.map(l=>l.id===lotId?{...l,purchase:{...l.purchase!,spent:301}}:l)}}))
  await expect(confirmSharedMealReceipt(b,1,[lotId],500)).rejects.toThrow(/変更/)
  await expect(confirmSharedMealReceipt(b,2,[lotId],500)).rejects.toThrow(/変更/)
  for(const db of [client(),client('outside')]){
   const ref=doc(db,mealReceiptRef(a).path)
   await assertFails(getDocFromServer(ref));await assertFails(setDoc(ref,{revision:2,json:'{}'}))
  }
  await assertFails(deleteDoc(mealReceiptRef(a)))
 }finally{await env.cleanup()}
})
