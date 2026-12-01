import { readFileSync } from 'node:fs'
import { assertFails,assertSucceeds,initializeTestEnvironment,type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection,deleteDoc,disableNetwork,enableNetwork,doc,getDocFromServer,getDocs,setDoc,type Firestore } from 'firebase/firestore'
import { afterAll,beforeAll,beforeEach,expect,it } from 'vitest'
import { cloudReferences,createCloudHousehold,readMembership,updateCloudHousehold } from '../src/data/cloud'
import { decodePersonal,decodeShared } from '../src/data/sharedState'
import { findRecipe } from '../src/domain/catalog'
import { finishCooking } from '../src/domain/inventory'
import { defaultState,getSlot,saveSlot,recipeAmounts,type Lot } from '../src/domain/state'
import { saveArchiveTrial,readArchiveTrial,readArchiveTrialMonth,saveOwnArchiveTrial,verifyOwnArchiveTrial } from './support/archiveEmulator'
import { archiveTestRules } from './support/archiveTrialRules'

const group='archive-test-household',today='2026-12-01'
const uuid=(i:number)=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0')
let emulator:RulesTestEnvironment
const originalRules=readFileSync('firestore.rules','utf8')
beforeAll(async()=>{
 if(!process.env.FIRESTORE_EMULATOR_HOST)throw Error('Run using the isolated emulator.')
 emulator=await initializeTestEnvironment({projectId:'demo-meallife',firestore:{rules:archiveTestRules(originalRules)}})
})
beforeEach(async()=>{
 await emulator.clearFirestore()
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group),{ownerUid:'sample-a',partnerUid:'sample-b'})
 })
})
afterAll(async()=>{await emulator?.cleanup()})
function client(uid?:string):Firestore{
 return (uid?emulator.authenticatedContext(uid):emulator.unauthenticatedContext()).firestore() as unknown as Firestore
}
async function fixture(){
 const owner=await readMembership(client('sample-a'),group,'sample-a')
 const partner=await readMembership(client('sample-b'),group,'sample-b')
 const state=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-01','dinner'),recipeId:'natto-rice'})
 state.lots=[{id:uuid(1),foodId:'rice',grams:0,measured:true,location:'常温',expiry:null,opened:null,source:'manual',at:'2026-05-01T00:00:00Z'}]
 state.members[0]!.activityDays=[{date:'2026-05-01',kind:'training',extraKcal:200}]
 state.members[0]!.externalMeals=[{id:uuid(2),date:'2026-05-01',title:'本人の架空記録',kind:'restaurant',accuracy:'estimate',amounts:{kcal:500}}]
 await createCloudHousehold(owner,state)
 return {owner,partner}
}
it('試験文書を原子的に保存し共有と本人の全履歴を復元する。元の文書は変更しない',async()=>{
 const {owner,partner}=await fixture()
 const refs=cloudReferences(owner)
 const originalShared=(await getDocFromServer(refs.shared)).data()!
 const originalPersonal=(await getDocFromServer(refs.personal)).data()!
 const saved=await saveArchiveTrial(owner,'trial-one',today)
 expect(saved.shared.parts.length).toBe(2)
 expect(saved.personal.parts.length).toBe(2)
 const recovered=await readArchiveTrial(owner,'trial-one')
 expect(recovered.shared).toEqual(decodeShared(originalShared))
 expect(recovered.personal).toEqual(decodePersonal(originalPersonal.json))
 expect((await getDocFromServer(refs.shared)).data()).toEqual(originalShared)
 expect((await getDocFromServer(refs.personal)).data()).toEqual(originalPersonal)
 await expect(saveArchiveTrial(owner,'trial-one',today)).rejects.toThrow('既に存在')
 const shared=doc(partner.db,'households',group,'archiveTrials','trial-one')
 await assertSucceeds(getDocFromServer(shared))
 for(const part of saved.shared.parts){
  const row=await assertSucceeds(getDocFromServer(doc(shared,'parts',part.key)))
  expect(row.data()?.json).not.toContain('本人の架空記録')
 }
 expect((await getDocFromServer(shared)).data()?.json).not.toContain('本人の架空記録')
 const own=doc(partner.db,'households',group,'private','sample-a','archiveTrials','trial-one')
 await assertFails(getDocFromServer(own))
 for(const part of saved.personal.parts)await assertFails(getDocFromServer(doc(own,'parts',part.key)))
 await assertFails(setDoc(own,{json:'{}'}))
 await assertFails(getDocs(collection(partner.db,'households',group,'archiveTrials')))
 await assertFails(setDoc(shared,{json:'{}'}))
 await assertFails(deleteDoc(doc(owner.db,shared.path)))
 await assertFails(setDoc(doc(owner.db,shared.path,'parts','slots-2026-06-1'),{json:'{}'}))
 for(const uid of [undefined,'outsider']){
  await assertFails(getDocFromServer(doc(client(uid),shared.path)))
  await assertFails(getDocFromServer(doc(client(uid),own.path)))
 }
})
it('破損した文書を復元しない。孤立した食事確認があると試験保存しない',async()=>{
 const {owner}=await fixture()
 const saved=await saveArchiveTrial(owner,'trial-one',today)
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'archiveTrials','trial-one','parts',saved.shared.parts[0]!.key),{json:'{}'})
 })
 await expect(readArchiveTrial(owner,'trial-one')).rejects.toThrow('欠損または変更')
 const personal=cloudReferences(owner).personal
 await setDoc(personal,{revision:2,json:JSON.stringify({eaten:[uuid(999)]})})
 await expect(saveArchiveTrial(owner,'trial-two',today)).rejects.toThrow('孤立した食事確認')
 expect((await getDocFromServer(doc(owner.db,'households',group,'archiveTrials','trial-two'))).exists()).toBe(false)
})

it('指定月と必要な別月の在庫だけを読み、無関係な月の文書は取得しない',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a')
 const day='2026-05-01',recipe=findRecipe('natto-rice')!
 let state=defaultState()
 state.lots=Object.entries(recipeAmounts(recipe.grams,2)).map(([foodId,grams],i)=>({
  id:uuid(100+i),foodId:foodId as Lot['foodId'],grams:grams!,measured:true,location:'常温',
  expiry:null,opened:null,source:'manual',at:'2026-04-30T00:00:00Z',
 }))
 const slot={...getSlot(state,day,'dinner'),recipeId:recipe.id}
 state=finishCooking(saveSlot(state,slot),slot,recipe.id,2,day,uuid(200),day+'T10:00:00Z')
 const cooked=getSlot(state,day,'dinner')
 state=saveSlot(state,{...cooked,preparation:{...cooked.preparation!,locked:true,eatenBy:['m1']}})
 state=saveSlot(state,{...getSlot(state,'2026-06-01','dinner'),recipeId:recipe.id})
 state.members[0]!.activityDays=[{date:day,kind:'usual',extraKcal:0},{date:'2026-06-01',kind:'training',extraKcal:200}]
 await createCloudHousehold(owner,state)
 const saved=await saveArchiveTrial(owner,'period-one',today)
 expect(saved.shared.parts.some(p=>p.key.startsWith('lots-2026-04-'))).toBe(true)
 // Corrupt an unrelated month to prove it is not fetched by the May reader.
 const june=saved.shared.parts.find(p=>p.key.startsWith('slots-2026-06-'))!
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'archiveTrials','period-one','parts',june.key),{json:'{}'})
 })
 const result=await readArchiveTrialMonth(owner,'period-one','2026-05')
 expect(result.shared.slots.map(s=>s.date)).toEqual([day])
 expect(result.shared.lots.map(l=>l.id).sort()).toEqual(state.lots.map(l=>l.id).sort())
 expect(result.personal.activityDays).toEqual([{date:day,kind:'usual',extraKcal:0}])
 expect(result.personal.eaten).toEqual([uuid(200)])
 expect(result.reads).toEqual({sharedParts:2,personalParts:2,manifests:2})
 await expect(readArchiveTrialMonth(owner,'period-one','2026-06')).rejects.toThrow('欠損または変更')
})

it('両者が本人の履歴を別々に準備・検証し、元データ変更時は再試験が必要になる',async()=>{
 const {owner,partner}=await fixture()
 await updateCloudHousehold(partner,{shared:1,personal:0},state=>({state:{...state,members:state.members.map(m=>m.id==='m2'?{...m,activityDays:[{date:'2026-05-03',kind:'usual' as const,extraKcal:0}]}:m)}}))
 await saveArchiveTrial(owner,'migration-one',today)
 await saveOwnArchiveTrial(partner,'migration-one',today)
 await expect(verifyOwnArchiveTrial(owner,'migration-one')).resolves.toEqual({verified:true,sharedRevision:1})
 await expect(verifyOwnArchiveTrial(partner,'migration-one')).resolves.toEqual({verified:true,sharedRevision:1})
 const restored=await readArchiveTrial(partner,'migration-one')
 expect(restored.personal.activityDays).toEqual([{date:'2026-05-03',kind:'usual',extraKcal:0}])
 expect(restored.personal.externalMeals).toBeUndefined()
 await expect(saveOwnArchiveTrial(partner,'migration-one',today)).rejects.toThrow('既に存在')
 await updateCloudHousehold(partner,{shared:1,personal:1},state=>({state:{...state,members:state.members.map(m=>m.id==='m2'?{...m,activityDays:[{date:today,kind:'usual' as const,extraKcal:0}]}:m)}}))
 await expect(verifyOwnArchiveTrial(partner,'migration-one')).rejects.toThrow('元データが更新')
 await expect(verifyOwnArchiveTrial(owner,'migration-one')).resolves.toEqual({verified:true,sharedRevision:1})
 await updateCloudHousehold(owner,{shared:1,personal:1},state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})}))
 await expect(verifyOwnArchiveTrial(owner,'migration-one')).rejects.toThrow('元データが更新')
 await expect(verifyOwnArchiveTrial(partner,'migration-one')).rejects.toThrow('元データが更新')
 await saveArchiveTrial(owner,'migration-two',today)
 await disableNetwork(partner.db)
 try{await expect(saveOwnArchiveTrial(partner,'migration-two',today)).rejects.toThrow()}
 finally{await enableNetwork(partner.db)}
 expect((await getDocFromServer(doc(partner.db,'households',group,'private','sample-b','archiveTrials','migration-two'))).exists()).toBe(false)
 await saveOwnArchiveTrial(partner,'migration-two',today)
 await expect(verifyOwnArchiveTrial(partner,'migration-two')).resolves.toEqual({verified:true,sharedRevision:2})
})

it('管理者の停止中は旧版の共有・個人書込を拒否し、両者の復元検証後も元データから安全に再開できる',async()=>{
 const {owner,partner}=await fixture()
 await saveArchiveTrial(owner,'freeze-one',today)
 await saveOwnArchiveTrial(partner,'freeze-one',today)
 const sharedRef=cloudReferences(owner).shared
 const ownRef=cloudReferences(owner).personal
 const partnerRef=cloudReferences(partner).personal
 const beforeShared=(await getDocFromServer(sharedRef)).data()!
 const beforeOwn=(await getDocFromServer(ownRef)).data()!
 const lock=(db:Firestore)=>doc(db,'households',group,'migrationControl','lock')
 await assertFails(setDoc(lock(owner.db),{trial:'freeze-one'}))
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'migrationControl','lock'),{trial:'freeze-one'})
 })
 try{
  await assertSucceeds(getDocFromServer(lock(partner.db)))
  await assertFails(deleteDoc(lock(owner.db)))
  await assertFails(setDoc(lock(partner.db),{trial:'other'}))
  await assertFails(setDoc(sharedRef,{...beforeShared,revision:beforeShared.revision+1}))
  await assertFails(setDoc(doc(partner.db,sharedRef.path),{...beforeShared,revision:beforeShared.revision+1}))
  await assertFails(setDoc(ownRef,{...beforeOwn,revision:beforeOwn.revision+1}))
  await assertFails(setDoc(partnerRef,{revision:1,json:'{"eaten":[]}'}))
  await assertFails(updateCloudHousehold(owner,{shared:1,personal:1},state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})})))
  await expect(verifyOwnArchiveTrial(owner,'freeze-one')).resolves.toEqual({verified:true,sharedRevision:1})
  await expect(verifyOwnArchiveTrial(partner,'freeze-one')).resolves.toEqual({verified:true,sharedRevision:1})
  expect((await getDocFromServer(sharedRef)).data()).toEqual(beforeShared)
  expect((await getDocFromServer(ownRef)).data()).toEqual(beforeOwn)
  expect((await getDocFromServer(partnerRef)).exists()).toBe(false)
  await assertFails(getDocFromServer(lock(client('outsider'))))
 }finally{
  await emulator.withSecurityRulesDisabled(async ctx=>{
   await deleteDoc(doc(ctx.firestore(),'households',group,'migrationControl','lock'))
  })
 }
 await assertSucceeds(updateCloudHousehold(owner,{shared:1,personal:1},state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})})))
 await assertSucceeds(updateCloudHousehold(partner,{shared:2,personal:0},state=>({state:{...state,members:state.members.map(m=>m.id==='m2'?{...m,activityDays:[{date:today,kind:'usual' as const,extraKcal:0}]}:m)}})))
 await expect(verifyOwnArchiveTrial(owner,'freeze-one')).rejects.toThrow('元データが更新')
})
