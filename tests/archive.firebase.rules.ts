import { readFileSync } from 'node:fs'
import { assertFails,assertSucceeds,initializeTestEnvironment,type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection,deleteDoc,disableNetwork,enableNetwork,doc,getDocFromServer,getDocs,setDoc,type Firestore } from 'firebase/firestore'
import { afterAll,beforeAll,beforeEach,expect,it } from 'vitest'
import { cloudReferences,createCloudHousehold,readMembership,updateCloudHousehold } from '../src/data/cloud'
import { decodePersonal,decodeShared,encodeShared,splitSharedState } from '../src/data/sharedState'
import { findRecipe } from '../src/domain/catalog'
import { finishCooking, recordPurchase, shoppingList } from '../src/domain/inventory'
import { defaultState,getSlot,saveSlot,recipeAmounts,type Lot } from '../src/domain/state'
import { saveArchiveTrial,readArchiveTrial,readArchiveTrialMonth,saveOwnArchiveTrial,verifyOwnArchiveTrial,readSnapshot } from './support/archiveEmulator'
import { dailyReferences,prepareDailySeed,readDailyTrial,updateDailyTrial,prepareRollover,readGenerationMonth,readIndexedGenerationMonth } from './support/dailyEmulator'
import { appendGeneration,type GenerationIndex } from '../src/data/generationHistory'
import { archiveCutoff } from '../src/data/historyPartition'
import { recoverFreshTestHousehold } from './support/archiveRecoveryEmulator'
import { buildArchiveSnapshots } from '../src/data/archiveSnapshot'
import { encodeArchiveBackup,readArchiveBackup,type ArchiveBackup } from '../src/data/archiveBackup'
import { backupUsage } from '../src/data/archiveRecovery'
import { archiveTestRules } from './support/archiveTrialRules'
import {previewBrowserRollover,startBrowserRollover,prepareBrowserRollover,browserRolloverPlan} from '../src/data/browserRollover'
import {approveNormalizedReadMode,activateNormalizedReadMode,normalizedReadMode,approveInheritedNormalizedReadMode} from '../src/data/normalizedReadCutover'
import { publishPagedCatalog,verifyPublishedPagedCatalog } from '../src/data/pagedCatalogStore'
import { activatePagedIndex,readActiveCatalog,appendActiveCatalog } from '../src/data/activePagedCatalog'
import { buildPagedCatalog } from '../src/data/pagedGenerationCatalog'
import { saveNormalizedArchive,inspectNormalizedArchive,listNormalizedGenerations,prepareNormalizedBackupHeader,verifiedNormalizedGeneration } from '../src/data/normalizedArchiveStore'
import { encodeNormalizedHeader,encodeNormalizedGeneration,openNormalizedBackup,normalizedIndexName,normalizedGenerationName } from '../src/data/normalizedSplitBackup'
import { readStandaloneStoredMonth,verifyStandaloneStoredMonth } from '../src/data/standaloneNormalizedStore'
import { compareNormalizedMonth,comparableMonth } from '../src/data/normalizedHistory'
import { prepareNormalizedMonthIndex,readNormalizedIndexedMonth,verifyNormalizedIndexedMonth,advanceNormalizedMonthIndex,certifyNormalizedIndexedMonth,readCertifiedNormalizedMonth } from '../src/data/normalizedMonthStore'
import { parseNormalizedManifest,verifyNormalizedPart } from '../src/data/normalizedArchive'
import { prepareMemberRecovery,activateMemberRecovery,prepareNormalizedMemberRecovery } from '../src/data/archiveMemberRecovery'
import { normalizeArchivePair } from '../src/data/normalizedArchive'
import { validateNormalizedHeader,normalizedGenerationDigest } from '../src/data/normalizedSplitBackup'
import { splitHeaderFromBackup,validateSplitHeader,encodeSplitHeader,encodeSplitGeneration,splitIndexName,splitGenerationName } from '../src/data/archiveSplitBackup'
import { approveInitialMigration,activateInitialMigration,approveRolloverMigration,activateRolloverMigration,beginRolloverMigration,cancelRolloverMigration } from '../src/data/archiveMigration'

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

it('分割後の通常操作を新版の文書に保存し、購入・調理・食事確認・競合を検証する',async()=>{
 const {owner,partner}=await fixture()
 const id='daily-one'
 await saveArchiveTrial(owner,id,today)
 await saveOwnArchiveTrial(partner,id,today)
 const oldRefs=cloudReferences(owner)
 const legacyShared=(await getDocFromServer(oldRefs.shared)).data()
 const legacyPersonal=(await getDocFromServer(oldRefs.personal)).data()
 // Freeze the legacy documents before final verification and seed creation.
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'migrationControl','lock'),{trial:id,mode:'prepare'})
 })
 const a=await prepareDailySeed(owner,id)
 const b=await prepareDailySeed(partner,id)
 expect(a.shared).toEqual(b.shared)
 await emulator.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore()
  await setDoc(doc(db,dailyReferences(owner,id).shared.path),a.shared)
  await setDoc(doc(db,dailyReferences(owner,id).personal.path),a.personal)
  await setDoc(doc(db,dailyReferences(partner,id).personal.path),b.personal)
 })
 const initial=await readDailyTrial(owner,id)
 expect(initial.state.slots).toHaveLength(0)
 await expect(updateDailyTrial(owner,id,initial.revisions,state=>({state}))).rejects.toThrow('有効ではありません')
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'migrationControl','lock'),{trial:id,mode:'daily',cutoff:a.cutoff})
 })
 await updateDailyTrial(owner,id,initial.revisions,state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})}))
 const planned=await readDailyTrial(partner,id)
 expect(getSlot(planned.state,today,'dinner').recipeId).toBe('natto-rice')
 await expect(updateDailyTrial(owner,id,initial.revisions,state=>({state}))).rejects.toThrow('別の端末')
 await updateDailyTrial(partner,id,planned.revisions,state=>({
  state:shoppingList(state,today,today).reduce((current,item)=>recordPurchase(current,today,today,item.foodId,item.grams,crypto.randomUUID(),today+'T08:00:00Z',item.needed),state)
 }))
 const ready=await readDailyTrial(owner,id)
 const together=await Promise.allSettled([owner,partner].map(session=>updateDailyTrial(session,id,ready.revisions,state=>({
  state:finishCooking(state,getSlot(state,today,'dinner'),'natto-rice',2,today,uuid(700),today+'T10:00:00Z')
 }))))
 expect(together.filter(r=>r.status==='fulfilled')).toHaveLength(1)
 const cooked=await readDailyTrial(owner,id)
 expect(cooked.state.lots.find(l=>l.foodId==='rice')?.grams).toBe(0)
 const slot=getSlot(cooked.state,today,'dinner')
 await updateDailyTrial(owner,id,cooked.revisions,state=>({state:saveSlot(state,{...slot,preparation:{...slot.preparation!,locked:true}})}))
 const locked=await readDailyTrial(owner,id)
 await updateDailyTrial(owner,id,locked.revisions,state=>{
  const current=getSlot(state,today,'dinner')
  return {state:saveSlot(state,{...current,preparation:{...current.preparation!,eatenBy:['m1']}})}
 })
 const recorded=await readDailyTrial(owner,id)
 expect(getSlot(recorded.state,today,'dinner').preparation?.eatenBy).toEqual(['m1'])
 const other=await readDailyTrial(partner,id)
 expect(getSlot(other.state,today,'dinner').preparation?.eatenBy).toEqual([])
 expect(recorded.revisions.shared).toBe(locked.revisions.shared)
 await assertFails(getDocFromServer(doc(partner.db,dailyReferences(owner,id).personal.path)))
 await expect(updateDailyTrial(owner,id,recorded.revisions,state=>({state:saveSlot(state,{...getSlot(state,'2026-05-01','dinner'),recipeId:'natto-rice'})}))).rejects.toThrow('分割済み期間')
 expect((await getDocFromServer(oldRefs.shared)).data()).toEqual(legacyShared)
 expect((await getDocFromServer(oldRefs.personal)).data()).toEqual(legacyPersonal)
 expect((await readArchiveTrialMonth(owner,id,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
 // Once new writes exist, do not unlock legacy writes as a rollback.
})

it('次の世代へ古い記録を繰り越しても元の履歴と個人記録を保持する',async()=>{
 const {owner,partner}=await fixture()
 const first='roll-first',second='roll-second'
 let index:GenerationIndex|undefined
 await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 async function install(id:string,a:Awaited<ReturnType<typeof prepareDailySeed>>,b:Awaited<ReturnType<typeof prepareDailySeed>>){
  expect(a.shared).toEqual(b.shared)
  index=appendGeneration(index,{id,cutoff:a.cutoff})
  await emulator.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore()
   await setDoc(doc(db,dailyReferences(owner,id).shared.path),a.shared)
   await setDoc(doc(db,dailyReferences(owner,id).personal.path),a.personal)
   await setDoc(doc(db,dailyReferences(partner,id).personal.path),b.personal)
   await setDoc(doc(db,'households',group,'migrationControl','lock'),{trial:id,mode:'daily',cutoff:a.cutoff,index})
  })
 }
 await install(first,await prepareDailySeed(owner,first),await prepareDailySeed(partner,first))
 const initial=await readDailyTrial(owner,first)
 await updateDailyTrial(owner,first,initial.revisions,state=>({
  state:saveSlot({...state,members:state.members.map(m=>m.id==='m1'?{...m,activityDays:[{date:today,kind:'usual' as const,extraKcal:0}]}:m)}, {...getSlot(state,today,'dinner'),recipeId:'natto-rice'})
 }))
 const current=await readDailyTrial(partner,first)
 await updateDailyTrial(partner,first,current.revisions,state=>({state:{...state,members:state.members.map(m=>m.id==='m2'?{...m,activityDays:[{date:today,kind:'training' as const,extraKcal:100}]}:m)}}))
 const before=await readDailyTrial(owner,first)
 await expect(prepareRollover(owner,first,second,'2027-04-01')).rejects.toThrow('保守停止')
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'migrationControl','lock'),{trial:first,next:second,mode:'rollover',cutoff:'2026-09-02'})
 })
 await expect(updateDailyTrial(owner,first,before.revisions,state=>({state}))).rejects.toThrow('有効ではありません')
 await expect(prepareRollover(owner,first,second,today)).rejects.toThrow('基準日')
 const a=await prepareRollover(owner,first,second,'2027-04-01')
 const b=await prepareRollover(partner,first,second,'2027-04-01')
 await install(second,a,b)
 const next=await readDailyTrial(owner,second)
 expect(next.state.slots).toHaveLength(0)
 expect(next.state.members[0]?.activityDays).toEqual([])
 expect((await readDailyTrial(owner,first)).state).toEqual(before.state)
 expect((await readArchiveTrialMonth(owner,first,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
 const oldMonth=await readArchiveTrialMonth(owner,second,'2026-12')
 expect(oldMonth.shared.slots.map(s=>s.date)).toEqual([today])
 expect(oldMonth.personal.activityDays).toEqual([{date:today,kind:'usual',extraKcal:0}])
 expect((await readArchiveTrialMonth(partner,second,'2026-12')).personal.activityDays).toEqual([{date:today,kind:'training',extraKcal:100}])
 await assertFails(getDocFromServer(doc(partner.db,dailyReferences(owner,second).personal.path)))
 await expect(updateDailyTrial(owner,first,before.revisions,state=>({state}))).rejects.toThrow('有効ではありません')
 await updateDailyTrial(owner,second,next.revisions,state=>({state:saveSlot(state,{...getSlot(state,'2027-04-01','dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,second)).state,'2027-04-01','dinner').recipeId).toBe('natto-rice')
 const chain=[{id:first,cutoff:'2026-09-02'},{id:second,cutoff:'2027-01-01'}]
 const may=await readGenerationMonth(owner,chain,'2026-05')
 expect(may.shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
 const december=await readGenerationMonth(owner,chain,'2026-12')
 expect(december.shared.slots.map(s=>s.date)).toEqual([today])
 expect(december.personal.activityDays).toEqual([{date:today,kind:'usual',extraKcal:0}])
 expect((await readGenerationMonth(partner,chain,'2026-12')).personal.activityDays).toEqual([{date:today,kind:'training',extraKcal:100}])
 const april=await readGenerationMonth(owner,chain,'2027-04')
 expect(april.shared.slots.map(s=>s.date)).toEqual(['2027-04-01'])
 await expect(readGenerationMonth(owner,[...chain].reverse(),'2026-12')).rejects.toThrow('順序')
 await expect(readGenerationMonth(owner,[chain[0]!],'2026-12')).rejects.toThrow('現行の履歴世代')
 expect((await readIndexedGenerationMonth(owner,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
 expect((await readIndexedGenerationMonth(partner,'2026-12')).personal.activityDays).toEqual([{date:today,kind:'training',extraKcal:100}])
 await expect(readGenerationMonth(owner,[chain[1]!],'2026-05')).rejects.toThrow('履歴索引')
 await assertFails(setDoc(doc(partner.db,'households',group,'migrationControl','lock'),{trial:second,mode:'daily',cutoff:a.cutoff,index:{version:1,revision:1,generations:[chain[1]]}}))
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'migrationControl','lock'),{trial:second,mode:'daily',cutoff:a.cutoff,index:{version:1,revision:2,generations:[chain[1]]}})
 })
 await expect(readIndexedGenerationMonth(owner,'2026-05')).rejects.toThrow('世代数')


})

it('両者のバックアップから別の世帯に復元し、履歴閲覧・権限・日常更新を再検証する',async()=>{
 const old=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-01','dinner'),recipeId:'natto-rice'})
 old.members=old.members.map(m=>({...m,sharingReady:true}))
 old.members[0]!.activityDays=[{date:'2026-05-01',kind:'training',extraKcal:200}]
 old.members[1]!.activityDays=[{date:'2026-05-01',kind:'usual',extraKcal:0}]
 const next=saveSlot(defaultState(),{...getSlot(defaultState(),today,'dinner'),recipeId:'natto-rice'})
 next.members=next.members.map(m=>({...m,sharingReady:true}))
 next.members[0]!.externalMeals=[{id:uuid(808),date:today,kind:'restaurant',title:'復元後も本人のみ',accuracy:'estimate',amounts:{kcal:500}}]
 const initial={shared:1,personal:1}
 async function backup(member:'m1'|'m2'):Promise<ArchiveBackup>{
  const archived=await buildArchiveSnapshots(old,today,member,initial)
  const split=splitSharedState(next,member)
  const id='recovered-generation',cutoff=archived.shared.manifest.cutoff
  const data:ArchiveBackup={format:'meallife-archive-backup',version:1,member,exportedAt:today+'T10:00:00Z',
   index:appendGeneration(undefined,{id,cutoff}),generations:[{id,...archived}],
   current:{shared:{revision:2,...encodeShared(split.shared,'m1'),m2:JSON.stringify(split.shared.members[1])},personal:{revision:1,json:JSON.stringify(split.personal)}}}
  return readArchiveBackup(new Blob([await encodeArchiveBackup(data)]),member)
 }
 const a=await backup('m1'),b=await backup('m2'),target='restore-test-one'
 expect(backupUsage(a).documents).toBeGreaterThan(3)
 await expect(recoverFreshTestHousehold(emulator,target,'sample-a','sample-b',a,{...b,current:{...b.current,shared:{...b.current.shared,revision:3}}})).rejects.toThrow('共有バックアップが一致')
 const restored=await recoverFreshTestHousehold(emulator,target,'sample-a','sample-b',a,b)
 expect(restored.documents).toBeGreaterThan(5)
 await expect(recoverFreshTestHousehold(emulator,target,'sample-a','sample-b',a,b)).rejects.toThrow('既存データ')
 const owner=await readMembership(client('sample-a'),target,'sample-a')
 const partner=await readMembership(client('sample-b'),target,'sample-b')
 expect((await readIndexedGenerationMonth(owner,'2026-05')).personal.activityDays).toEqual(old.members[0]!.activityDays)
 expect((await readIndexedGenerationMonth(partner,'2026-05')).personal.activityDays).toEqual(old.members[1]!.activityDays)
 const active=await readDailyTrial(owner,restored.latest)
 expect(active.state.members[0]!.externalMeals).toEqual(next.members[0]!.externalMeals)
 expect((await readDailyTrial(partner,restored.latest)).state.members[0]!.externalMeals).toBeUndefined()
 await assertFails(getDocFromServer(doc(partner.db,dailyReferences(owner,restored.latest).personal.path)))
 await assertFails(getDocFromServer(doc(client('outsider'),dailyReferences(owner,restored.latest).shared.path)))
 const tomorrow='2026-12-02'
 await updateDailyTrial(owner,restored.latest,active.revisions,state=>({state:saveSlot(state,{...getSlot(state,tomorrow,'dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,restored.latest)).state,tomorrow,'dinner').recipeId).toBe('natto-rice')
})

it('初回移行の両者承認は本人別に保存し、両者揃うまで切替を拒否する',async()=>{
 const {owner,partner}=await fixture(),id='consent-one'
 const saved=await saveArchiveTrial(owner,id,today)
 await saveOwnArchiveTrial(partner,id,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 const old=cloudReferences(owner),original=(await getDocFromServer(old.shared)).data()
 const approval=(db:Firestore,uid:string)=>doc(db,'households',group,'migrationApprovals',id,'members',uid)
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:id,cutoff:saved.shared.cutoff})})
 await expect(approveInitialMigration(partner,id)).rejects.toThrow('先に共有側')
 await assertFails(activateInitialMigration(owner,id))
 await assertFails(setDoc(approval(owner.db,'sample-b'),{trial:id,cutoff:saved.shared.cutoff,sharedRevision:1,sourceRevision:0}))
 await assertFails(setDoc(dailyReferences(owner,id).personal,{revision:1,json:'{"eaten":[]}'}))
 await expect(approveInitialMigration(owner,id)).resolves.toEqual({approved:true,alreadyApproved:false})
 await expect(approveInitialMigration(owner,id)).resolves.toEqual({approved:true,alreadyApproved:true})
 await assertFails(activateInitialMigration(owner,id))
 await assertFails(getDocFromServer(approval(partner.db,'sample-a')))
 await assertFails(getDocFromServer(doc(partner.db,dailyReferences(owner,id).personal.path)))
 await assertFails(setDoc(approval(owner.db,'sample-a'),{trial:id,cutoff:saved.shared.cutoff,sharedRevision:1,sourceRevision:1}))
 await expect(activateInitialMigration(partner,id)).rejects.toThrow('世帯管理者')
 await expect(approveInitialMigration(partner,id)).resolves.toEqual({approved:true,alreadyApproved:false})
 await assertSucceeds(activateInitialMigration(owner,id))
 const current=await readDailyTrial(partner,id)
 await assertSucceeds(updateDailyTrial(partner,id,current.revisions,state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})})))
 expect((await getDocFromServer(old.shared)).data()).toEqual(original)
 await assertFails(updateCloudHousehold(owner,{shared:1,personal:1},state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})})))
 await assertFails(deleteDoc(lock))
 expect((await readIndexedGenerationMonth(owner,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
})

it('繰越も両者の元世代に紐付く本人承認で切替し、旧履歴と本人記録を保持する',async()=>{
 const {owner,partner}=await fixture(),first='consent-first',next='consent-next'
 const saved=await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:first,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,first)
 await approveInitialMigration(partner,first)
 await activateInitialMigration(owner,first)
 const initial=await readDailyTrial(owner,first)
 await updateDailyTrial(owner,first,initial.revisions,state=>{
  const slot={...getSlot(state,today,'dinner'),recipeId:'natto-rice'}
  const amounts=recipeAmounts(findRecipe('natto-rice')!.grams,2)
  const lots:Lot[]=Object.entries(amounts).map(([foodId,grams],i)=>({id:uuid(2000+i),foodId:foodId as Lot['foodId'],grams:grams!,measured:true,location:'常温',expiry:null,opened:null,source:'purchase',at:'2026-11-30T10:00:00Z',purchase:{grams:grams!,spent:null,storeId:null}}))
  const planned=saveSlot({...state,lots:[...state.lots,...lots]},slot)
  const cooked=finishCooking(planned,slot,'natto-rice',2,today,uuid(2100),today+'T10:00:00Z')
  const recorded=getSlot(cooked,today,'dinner')
  return {state:saveSlot(cooked,{...recorded,preparation:{...recorded.preparation!,locked:true,eatenBy:['m1']}})}
 })
 const old=await readDailyTrial(partner,first)
 await updateDailyTrial(partner,first,old.revisions,state=>({state:{...state,members:state.members.map(m=>m.id==='m2'?{...m,activityDays:[{date:today,kind:'training' as const,extraKcal:100}]}:m)}}))
 const prior=(await getDocFromServer(lock)).data()!,nextCutoff='2027-01-01'
 const frozen=await readDailyTrial(partner,first)
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{...prior,mode:'rolloverConsent',next,nextCutoff})})
 await expect(updateDailyTrial(partner,first,frozen.revisions,state=>({state}))).rejects.toThrow('有効ではありません')
 await prepareRollover(owner,first,next,'2027-04-01')
 await prepareRollover(partner,first,next,'2027-04-01')
 await approveRolloverMigration(owner,next)
 await assertFails(activateRolloverMigration(owner,next))
 await expect(approveInitialMigration(partner,next)).rejects.toThrow('段階')
 await approveRolloverMigration(partner,next)
 await expect(approveRolloverMigration(partner,next)).resolves.toEqual({approved:true,alreadyApproved:true})
 await assertFails(setDoc(lock,{mode:'daily',trial:next,cutoff:nextCutoff,index:{version:1,revision:1,generations:[{id:next,cutoff:nextCutoff}]}}))
 await assertSucceeds(activateRolloverMigration(owner,next))
 expect((await getDocFromServer(lock)).data()?.index.generations).toEqual([{id:first,cutoff:saved.shared.cutoff},{id:next,cutoff:nextCutoff}])
 expect((await readDailyTrial(partner,first)).state).toEqual(frozen.state)
 await expect(compareNormalizedMonth(owner,'2026-05')).rejects.toThrow('履歴文書')
 for(const id of [first,next]){
  await saveNormalizedArchive(owner,id)
  await saveNormalizedArchive(partner,id)
 }
 for(const session of [owner,partner]){
  for(const month of ['2026-05','2026-11','2026-12','2027-04']){
   const compared=await compareNormalizedMonth(session,month)
   const original=await readIndexedGenerationMonth(session,month)
   expect(compared.matched).toBe(true)
   expect(comparableMonth(compared.history)).toEqual(comparableMonth(original))
  }
 }
 expect((await compareNormalizedMonth(partner,'2026-12')).history.personal.activityDays).toEqual([{date:today,kind:'training',extraKcal:100}])
 expect((await compareNormalizedMonth(owner,'2026-12')).history.personal.activityDays).toEqual([])
 const cookedMonth=(await compareNormalizedMonth(owner,'2026-12')).history
 expect(cookedMonth.personal.eaten).toEqual([uuid(2100)])
 expect(cookedMonth.shared.lots.length).toBeGreaterThan(0)
 expect(cookedMonth.shared.lots.every(l=>l.at.startsWith('2026-11-30'))).toBe(true)
 expect((await compareNormalizedMonth(partner,'2026-12')).history.personal.eaten).toEqual([])
 await expect(readNormalizedIndexedMonth(owner,'2026-12')).rejects.toThrow('月別索引')
 await expect(prepareNormalizedMonthIndex(partner,'2026-12')).rejects.toThrow('管理者')
 for(const month of ['2026-05','2026-11','2026-12','2027-04']){
  const route=await prepareNormalizedMonthIndex(owner,month)
  expect(await prepareNormalizedMonthIndex(owner,month)).toEqual(route)
  await prepareNormalizedMonthIndex(partner,month)
  for(const session of [owner,partner]){
   const direct=await verifyNormalizedIndexedMonth(session,month)
   expect(direct.sourceManifestReads).toBe(0)
   expect(direct.indexReads).toBe(2)
  }
 }
 const ownIndex=doc(owner.db,'households',group,'private','sample-a','normalizedMonthIndexes',next,'months','2026-12')
 const sharedIndex=doc(owner.db,'households',group,'normalizedMonthIndexes',next,'months','2026-12')
 await assertFails(getDocFromServer(doc(partner.db,ownIndex.path)))
 await assertFails(setDoc(sharedIndex,{json:'{}'}))
 await assertFails(deleteDoc(sharedIndex))
 const indexRaw=(await getDocFromServer(sharedIndex)).data()!.json
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),sharedIndex.path),{json:indexRaw.replace('"digest":','"invalid":')})})
 await expect(readNormalizedIndexedMonth(owner,'2026-12')).rejects.toThrow()
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),sharedIndex.path),{json:indexRaw})})


 const target=doc(owner.db,'households',group,'normalizedArchives',first,'parts','slots-2026-05-1')
 const raw=(await getDocFromServer(target)).data()!.json
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),target.path),{json:raw+' '})})
 await expect(compareNormalizedMonth(owner,'2026-05')).rejects.toThrow('欠損または変更')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),target.path),{json:raw})})

 expect((await readIndexedGenerationMonth(partner,'2026-12')).personal.activityDays).toEqual([{date:today,kind:'training',extraKcal:100}])
 expect((await readIndexedGenerationMonth(owner,'2026-12')).personal.activityDays).toEqual([])
 expect((await readIndexedGenerationMonth(owner,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
 const active=await readDailyTrial(owner,next)
 await updateDailyTrial(owner,next,active.revisions,state=>({state:saveSlot(state,{...getSlot(state,'2027-04-01','dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,next)).state,'2027-04-01','dinner').recipeId).toBe('natto-rice')
},120_000)

it('未切替の繰越を取り消すと現行世代へ戻り、取消済みIDを再利用しない',async()=>{
 const {owner,partner}=await fixture(),first='resume-first',abandoned='resume-abandoned',next='resume-next'
 const saved=await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:first,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,first)
 await approveInitialMigration(partner,first)
 await activateInitialMigration(owner,first)
 const prior=(await getDocFromServer(lock)).data()!
 const before=await readDailyTrial(partner,first)
 await expect(beginRolloverMigration(partner,abandoned,'2027-01-01')).rejects.toThrow('世帯管理者')
 await assertSucceeds(beginRolloverMigration(owner,abandoned,'2027-01-01'))
 await prepareRollover(owner,first,abandoned,'2027-04-01')
 await approveRolloverMigration(owner,abandoned)
 await assertFails(setDoc(lock,prior))
 await expect(cancelRolloverMigration(partner,abandoned)).rejects.toThrow('世帯管理者')
 await assertSucceeds(cancelRolloverMigration(owner,abandoned))
 expect((await getDocFromServer(lock)).data()).toEqual(prior)
 expect((await readDailyTrial(partner,first)).state).toEqual(before.state)
 const marker=doc(owner.db,'households',group,'cancelledMigrations',abandoned)
 expect((await getDocFromServer(marker)).data()).toEqual({trial:abandoned,sourceTrial:first,cutoff:'2027-01-01'})
 await assertFails(deleteDoc(marker))
 await expect(beginRolloverMigration(owner,abandoned,'2027-01-01')).rejects.toThrow('未使用')
 await expect(activateRolloverMigration(owner,abandoned)).rejects.toThrow()
 await updateDailyTrial(partner,first,before.revisions,state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})}))
 await assertSucceeds(beginRolloverMigration(owner,next,'2027-01-01'))
 await prepareRollover(owner,first,next,'2027-04-01')
 await prepareRollover(partner,first,next,'2027-04-01')
 await approveRolloverMigration(owner,next)
 await approveRolloverMigration(partner,next)
 await activateRolloverMigration(owner,next)
 await expect(cancelRolloverMigration(owner,next)).rejects.toThrow()
 expect((await readIndexedGenerationMonth(partner,'2026-12')).shared.slots.some(s=>s.date===today&&s.recipeId==='natto-rice')).toBe(true)
})

it.each(['legacy','paged'])('各自のファイルだけで空の世帯に復元し、両者の承認と共有一致を要求する (%s)',async kind=>{
 const state=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-01','dinner'),recipeId:'natto-rice'})
 state.members=state.members.map(m=>({...m,sharingReady:true}))
 state.members[0]!.activityDays=[{date:'2026-05-01',kind:'training',extraKcal:200}]
 state.members[1]!.activityDays=[{date:'2026-05-01',kind:'usual',extraKcal:0}]
 const active=defaultState()
 active.members=active.members.map(m=>({...m,sharingReady:true}))
 const id='member-restore-one',target='restore-test-member'
 async function make(member:'m1'|'m2'){
  const archived=await buildArchiveSnapshots(state,today,member,{shared:1,personal:1})
  const split=splitSharedState(active,member)
  const data:ArchiveBackup={format:'meallife-archive-backup',version:1,member,exportedAt:today+'T10:00:00Z',
   index:appendGeneration(undefined,{id,cutoff:archived.shared.manifest.cutoff}),generations:[{id,...archived}],
   current:{shared:{revision:2,...encodeShared(split.shared,'m1'),m2:JSON.stringify(split.shared.members[1])},personal:{revision:2,json:JSON.stringify(split.personal)}}}
  return data
 }
 const a=await make('m1'),b=await make('m2')
 const file=async(data:ArchiveBackup)=>{
  if(kind==='legacy')return new Blob([await encodeArchiveBackup(data)])
  const header=validateSplitHeader({...splitHeaderFromBackup(data),version:3,index:{...data.index,version:3}})
  const index=new File([await encodeSplitHeader(header)],splitIndexName)
  const parts=await Promise.all(data.generations.map(async g=>new File([await encodeSplitGeneration(header,g)],splitGenerationName(g.id))))
  return [index,...parts]
 }
 const af=await file(a),bf=await file(b),cutoff=a.index.generations[0]!.cutoff
 const paged=await buildPagedCatalog(a.index.generations)
 const activeIndex=kind==='legacy'?a.index:{...paged.root,tail:paged.pages.at(-1)!}
 await emulator.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore()
  await setDoc(doc(db,'households',target),{ownerUid:'sample-a',partnerUid:'sample-b'})
  await setDoc(doc(db,'households',target,'migrationControl','lock'),{mode:'restoreConsent',trial:id,cutoff,index:activeIndex})
 })
 const owner=await readMembership(client('sample-a'),target,'sample-a'),partner=await readMembership(client('sample-b'),target,'sample-b')
 await expect(prepareMemberRecovery(owner,bf)).rejects.toThrow('本人')
 await assertFails(activateMemberRecovery(owner))
 await expect(prepareMemberRecovery(partner,bf)).rejects.toThrow('履歴索引が一致')
 await expect(prepareMemberRecovery(owner,af)).resolves.toEqual({approved:true,alreadyApproved:false})
 await expect(prepareMemberRecovery(owner,af)).resolves.toEqual({approved:true,alreadyApproved:true})
 await assertFails(activateMemberRecovery(owner))
 const marker=doc(owner.db,'households',target,'recoveryApprovals',id,'members','sample-b')
 await assertFails(setDoc(marker,{trial:id,sharedRevision:2,personalRevision:2}))
 const mismatched=await file({...b,current:{...b.current,shared:{...b.current.shared,revision:3}}})
 await expect(prepareMemberRecovery(partner,mismatched)).rejects.toThrow('共有の現行バックアップが一致')
 const legacyHeader=splitHeaderFromBackup(b)
 const header=kind==='legacy'?legacyHeader:validateSplitHeader({...legacyHeader,version:3,index:{...legacyHeader.index,version:3}})
 const splitIndex=new File([await encodeSplitHeader(header)],splitIndexName)
 const splitParts=await Promise.all(b.generations.map(async g=>new File([await encodeSplitGeneration(header,g)],splitGenerationName(g.id))))
 await expect(prepareMemberRecovery(partner,[splitIndex,...splitParts])).resolves.toEqual({approved:true,alreadyApproved:false})
 await expect(prepareMemberRecovery(partner,[splitIndex,...splitParts])).resolves.toEqual({approved:true,alreadyApproved:true})
 await assertFails(getDocFromServer(marker))
 await assertFails(getDocFromServer(doc(partner.db,dailyReferences(owner,id).personal.path)))
 await expect(activateMemberRecovery(partner)).rejects.toThrow('世帯管理者')
 await assertSucceeds(activateMemberRecovery(owner))
 expect((await readActiveCatalog(owner,(await getDocFromServer(doc(owner.db,'households',target,'migrationControl','lock'))).data())).index.version).toBe(kind==='legacy'?1:2)
 expect((await readIndexedGenerationMonth(owner,'2026-05')).personal.activityDays).toEqual(state.members[0]!.activityDays)
 expect((await readIndexedGenerationMonth(partner,'2026-05')).personal.activityDays).toEqual(state.members[1]!.activityDays)
 await expect(prepareMemberRecovery(owner,af)).rejects.toThrow()
 const current=await readDailyTrial(owner,id)
 await updateDailyTrial(owner,id,current.revisions,s=>({state:saveSlot(s,{...getSlot(s,today,'dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,id)).state,today,'dinner').recipeId).toBe('natto-rice')
})

it('60日の保持期間で双方が同じ基準日の繰越を承認し、過去記録を保持する',async()=>{
 const {owner,partner}=await fixture(),first='capacity-first',next='capacity-next'
 const saved=await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:first,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,first)
 await approveInitialMigration(partner,first)
 await activateInitialMigration(owner,first)
 const current=await readDailyTrial(owner,first)
 await updateDailyTrial(owner,first,current.revisions,s=>({state:saveSlot(s,{...getSlot(s,today,'dinner'),recipeId:'natto-rice'})}))
 const nextToday='2027-02-01',cutoff=archiveCutoff(nextToday,60)
 await beginRolloverMigration(owner,next,cutoff)
 await prepareRollover(owner,first,next,nextToday)
 await prepareRollover(partner,first,next,nextToday)
 await approveRolloverMigration(owner,next)
 await approveRolloverMigration(partner,next)
 await activateRolloverMigration(owner,next)
 expect((await getDocFromServer(lock)).data()?.cutoff).toBe(cutoff)
 expect((await readIndexedGenerationMonth(partner,'2026-12')).shared.slots.some(s=>s.date===today)).toBe(true)
 expect((await readIndexedGenerationMonth(owner,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
})

it('確定済み世代から現行設定を含まない月別の履歴差分を本人認証で保存する',async()=>{
 const {owner,partner}=await fixture(),id='normalized-one'
 const saved=await saveArchiveTrial(owner,id,today)
 await saveOwnArchiveTrial(partner,id,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:id,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,id)
 await approveInitialMigration(partner,id)
 await activateInitialMigration(owner,id)
 await expect(saveNormalizedArchive(owner,'unknown')).rejects.toThrow('確定済み')
 await expect(saveNormalizedArchive(partner,id)).rejects.toThrow()
 const a=await saveNormalizedArchive(owner,id)
 const b=await saveNormalizedArchive(partner,id)
 expect(a.shared).toEqual(b.shared)
 expect(a.shared.manifest.sourceDigest).toBe(saved.shared.digest)
 expect(a.shared.manifest.parts.map(p=>p.key)).toEqual(saved.shared.parts.map(p=>p.key))
 expect(JSON.stringify(a.shared)).not.toContain('本人の架空記録')
 expect(JSON.stringify(a.shared.manifest)).not.toContain('active')
 expect(JSON.stringify(a.personal)).toContain('本人の架空記録')
 expect(JSON.stringify(b.personal)).not.toContain('本人の架空記録')
 expect(await saveNormalizedArchive(owner,id)).toEqual(a)
 expect(await listNormalizedGenerations(owner)).toEqual([{id,cutoff:saved.shared.cutoff}])
 const review=await inspectNormalizedArchive(owner,id)
 expect(review.verified).toBe(true)
 expect(review.canDeleteSource).toBe(false)
 expect(review.shared.combinedBytes).toBe(review.shared.legacy.payloadBytes+review.shared.candidate.payloadBytes)
 expect(review.shared.hypotheticalReductionBytes).toBe(review.shared.legacy.payloadBytes-review.shared.candidate.payloadBytes)
 const partnerReview=await inspectNormalizedArchive(partner,id)
 expect(partnerReview.shared).toEqual(review.shared)
 expect(partnerReview.personal.legacy.payloadBytes).not.toBe(review.personal.legacy.payloadBytes)

 const shared=doc(owner.db,'households',group,'normalizedArchives',id)
 const own=doc(owner.db,'households',group,'private','sample-a','normalizedArchives',id)
 const manifest=parseNormalizedManifest((await getDocFromServer(shared)).data()!.json,saved.shared)
 const key=manifest.parts.find(p=>p.key.startsWith('slots-'))!.key
 const raw=(await getDocFromServer(doc(shared,'parts',key))).data()!.json
 expect(await verifyNormalizedPart(manifest,key,raw)).toEqual([getSlot((await readArchiveTrial(owner,id)).shared,'2026-05-01','dinner')])
 await expect(verifyNormalizedPart(manifest,key,raw+' ')).rejects.toThrow()
 const target=doc(shared,'parts',key)
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),target.path),{json:raw+' '})})
 await expect(inspectNormalizedArchive(owner,id)).rejects.toThrow('本文が一致')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),target.path),{json:raw})})
 expect((await inspectNormalizedArchive(owner,id)).verified).toBe(true)
 const header=await prepareNormalizedBackupHeader(owner)
 const generation=await verifiedNormalizedGeneration(owner,id)
 const files=[new File([await encodeNormalizedHeader(header)],normalizedIndexName),new File([await encodeNormalizedGeneration(header,generation)],normalizedGenerationName(id))]
 const independent=await openNormalizedBackup(files,'m1')
 expect((await independent.verify()).generations).toBe(1)
 expect(comparableMonth(await independent.readMonth('2026-05'))).toEqual(comparableMonth(await readIndexedGenerationMonth(owner,'2026-05')))
 await expect(openNormalizedBackup(files,'m2')).rejects.toThrow('本人')

 await assertFails(getDocFromServer(doc(partner.db,own.path)))
 await assertFails(setDoc(shared,{json:'{}'}))
 await assertFails(deleteDoc(shared))
 await assertFails(setDoc(doc(shared,'parts','slots-2026-07-1'),{json:'{}'}))
 await assertFails(getDocFromServer(doc(client('outsider'),shared.path)))
 expect((await readArchiveTrial(owner,id)).personal.externalMeals?.[0]?.title).toBe('本人の架空記録')
})

it('前世代の月別索引に新世代だけを追加し、旧manifest再取得なしで従来と同じ履歴を読める',async()=>{
 const {owner,partner}=await fixture(),first='route-first',next='route-next'
 const saved=await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:first,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,first)
 await approveInitialMigration(partner,first)
 await activateInitialMigration(owner,first)
 await saveNormalizedArchive(owner,first)
 await saveNormalizedArchive(partner,first)
 await expect(advanceNormalizedMonthIndex(owner,'2026-05')).rejects.toThrow('前世代')
 for(const month of ['2026-05','2026-12']){
  await prepareNormalizedMonthIndex(owner,month)
  await prepareNormalizedMonthIndex(partner,month)
 }
 // Existing v1 month routes must survive a metadata-only v2 conversion.
 const legacyRoute=await prepareNormalizedMonthIndex(owner,'2026-05')
 await activatePagedIndex(owner)
 expect(await prepareNormalizedMonthIndex(owner,'2026-05')).toEqual(legacyRoute)
 for(const session of [owner,partner])await verifyNormalizedIndexedMonth(session,'2026-05')
 const old=await readDailyTrial(owner,first)
 await updateDailyTrial(owner,first,old.revisions,state=>{
  const slot={...getSlot(state,today,'dinner'),recipeId:'natto-rice'}
  const amounts=recipeAmounts(findRecipe('natto-rice')!.grams,2)
  const lots:Lot[]=Object.entries(amounts).map(([foodId,grams],i)=>({id:uuid(3000+i),foodId:foodId as Lot['foodId'],grams:grams!,measured:true,location:'常温',expiry:null,opened:null,source:'purchase',at:'2026-11-30T10:00:00Z',purchase:{grams:grams!,spent:null,storeId:null}}))
  const planned=saveSlot({...state,lots:[...state.lots,...lots]},slot)
  const cooked=finishCooking(planned,slot,'natto-rice',2,today,uuid(3100),today+'T10:00:00Z')
  const recorded=getSlot(cooked,today,'dinner')
  return {state:saveSlot(cooked,{...recorded,preparation:{...recorded.preparation!,locked:true,eatenBy:['m1']}})}
 })
 await beginRolloverMigration(owner,next,'2027-01-01')
 await prepareRollover(owner,first,next,'2027-04-01')
 await prepareRollover(partner,first,next,'2027-04-01')
 await approveRolloverMigration(owner,next)
 await approveRolloverMigration(partner,next)
 await activateRolloverMigration(owner,next)
 await saveNormalizedArchive(owner,next)
 await saveNormalizedArchive(partner,next)
 await expect(advanceNormalizedMonthIndex(owner,'2026-06')).rejects.toThrow('月別索引')
 // Make the old manifest inaccessible during extension: new index creation
 // and direct read must not depend on it. Restore it for the legacy oracle.
 const oldSource=doc(owner.db,'households',group,'archiveTrials',first)
 const raw=(await getDocFromServer(oldSource)).data()!
 await emulator.withSecurityRulesDisabled(async ctx=>{await deleteDoc(doc(ctx.firestore(),oldSource.path))})
 try{
  for(const month of ['2026-05','2026-12']){
   const a=await advanceNormalizedMonthIndex(owner,month)
   expect(a.previousManifestReads).toBe(0)
   expect(a.newManifestReads).toBe(4)
   await advanceNormalizedMonthIndex(partner,month)
   expect(await advanceNormalizedMonthIndex(owner,month)).toEqual(a)
  }
  // The source manifest is absent, and no month route exists for June.
  // Independent normalized reconstruction must work without either.
  const independent=await readStandaloneStoredMonth(owner,'2026-12')
  expect(independent.sourceReads).toBe(0)
  expect(independent.history.personal.eaten).toEqual([uuid(3100)])
  expect(independent.history.shared.lots.every(l=>l.at.startsWith('2026-11-30'))).toBe(true)
  expect((await readStandaloneStoredMonth(owner,'2026-06')).history.shared.slots).toEqual([])
  const history=(await readNormalizedIndexedMonth(owner,'2026-12')).history
  expect(history.personal.eaten).toEqual([uuid(3100)])
  expect(history.shared.lots.every(l=>l.at.startsWith('2026-11-30'))).toBe(true)
 }finally{
  await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),oldSource.path),raw)})
 }
 for(const session of [owner,partner])for(const month of ['2026-05','2026-11','2026-12','2027-04']){
  await verifyStandaloneStoredMonth(session,month)
  if(month==='2026-05'||month==='2026-12')await verifyNormalizedIndexedMonth(session,month)
 }
},90_000)

it('従来の索引を不可変のページに移し、両者が読み取れ、別世帯は参照できない',async()=>{
 const {owner,partner}=await fixture(),id='paged-one'
 const saved=await saveArchiveTrial(owner,id,today)
 await saveOwnArchiveTrial(partner,id,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:id,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,id)
 await approveInitialMigration(partner,id)
 await activateInitialMigration(owner,id)
 await expect(publishPagedCatalog(partner)).rejects.toThrow('世帯管理者')
 const root=await publishPagedCatalog(owner)
 expect(await publishPagedCatalog(owner)).toEqual(root)
 expect((await verifyPublishedPagedCatalog(partner)).generations).toEqual([{id,cutoff:saved.shared.cutoff}])
 const rootRef=doc(owner.db,'households',group,'pagedCatalogs',id)
 const pageRef=doc(rootRef,'pages',root.head)
 await assertFails(getDocFromServer(doc(client('outsider'),pageRef.path)))
 await assertFails(setDoc(rootRef,{json:'{}'}))
 await assertFails(deleteDoc(pageRef))
 await assertFails(setDoc(doc(rootRef,'pages','a'.repeat(64)),{json:'{}'}))
 const raw=(await getDocFromServer(pageRef)).data()!
 await emulator.withSecurityRulesDisabled(async ctx=>{await deleteDoc(doc(ctx.firestore(),pageRef.path))})
 await expect(verifyPublishedPagedCatalog(partner)).rejects.toThrow('ページがありません')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),pageRef.path),raw)})
 expect((await verifyPublishedPagedCatalog(owner)).root).toEqual(root)
})

it('v2索引へ実際に切替え、従来の双方承認・取消・繰越と月別閲覧を維持する',async()=>{
 const {owner,partner}=await fixture(),first='v2-first',abandoned='v2-cancelled',next='v2-next'
 const saved=await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:first,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,first)
 await approveInitialMigration(partner,first)
 await activateInitialMigration(owner,first)
 const before=(await getDocFromServer(lock)).data()!
 const original=await readIndexedGenerationMonth(owner,'2026-05')
 await expect(activatePagedIndex(partner)).rejects.toThrow('世帯管理者')
 const index=await activatePagedIndex(owner)
 expect(index.revision).toBe(1)
 await assertFails(setDoc(lock,before))
 expect((await readActiveCatalog(partner,(await getDocFromServer(lock)).data())).generations).toEqual(before.index.generations)
 expect(comparableMonth(await readIndexedGenerationMonth(owner,'2026-05'))).toEqual(comparableMonth(original))
 await beginRolloverMigration(owner,abandoned,'2027-01-01')
 await cancelRolloverMigration(owner,abandoned)
 expect((await getDocFromServer(lock)).data()?.index).toEqual(index)
 const live=await readDailyTrial(owner,first)
 await updateDailyTrial(owner,first,live.revisions,state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})}))
 await beginRolloverMigration(owner,next,'2027-01-01')
 await prepareRollover(owner,first,next,'2027-04-01')
 await prepareRollover(partner,first,next,'2027-04-01')
 await approveRolloverMigration(owner,next)
 await assertFails(activateRolloverMigration(owner,next))
 await approveRolloverMigration(partner,next)
 const frozen=(await getDocFromServer(lock)).data()!
 const appended=await appendActiveCatalog(owner,{mode:'daily',trial:first,cutoff:frozen.cutoff,index:frozen.index},{id:next,cutoff:frozen.nextCutoff})
 await assertFails(setDoc(lock,{mode:'daily',trial:next,cutoff:frozen.nextCutoff,index:{...appended.index,revision:1}}))
 await activateRolloverMigration(owner,next)
 expect((await readActiveCatalog(partner,(await getDocFromServer(lock)).data())).generations).toEqual([...before.index.generations,{id:next,cutoff:'2027-01-01'}])
 expect((await readIndexedGenerationMonth(partner,'2026-12')).shared.slots.some(s=>s.date===today)).toBe(true)
 const active=await readDailyTrial(partner,next)
 await updateDailyTrial(partner,next,active.revisions,state=>({state:saveSlot(state,{...getSlot(state,'2027-04-01','dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(owner,next)).state,'2027-04-01','dinner').recipeId).toBe('natto-rice')
},60_000)

it.each([32,120])('旧索引%d世代のメタデータをページ化して実際の承認付き繰越を1回実行する',async count=>{
 const {owner,partner}=await fixture(),first='boundary-first',next='boundary-next'
 const saved=await saveArchiveTrial(owner,first,today)
 await saveOwnArchiveTrial(partner,first,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:first,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,first)
 await approveInitialMigration(partner,first)
 await activateInitialMigration(owner,first)
 // Synthetic metadata only, not 120 fabricated snapshots. The real last
 // generation contains the fixture's shared and personal records.
 const cutoff=saved.shared.cutoff
 const start=Date.parse(cutoff+'T00:00:00Z')
 const generations=[...Array.from({length:count-1},(_,i)=>({id:'synthetic-'+i,cutoff:new Date(start-(count-1-i)*86400000).toISOString().slice(0,10)})),{id:first,cutoff}]
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'daily',trial:first,cutoff,index:{version:1,revision:count,generations}})})
 const index=await activatePagedIndex(owner)
 expect(index.revision).toBe(count)
 expect((await readActiveCatalog(partner,(await getDocFromServer(lock)).data())).generations).toEqual(generations)
 await beginRolloverMigration(owner,next,'2027-01-01')
 await prepareRollover(owner,first,next,'2027-04-01')
 await prepareRollover(partner,first,next,'2027-04-01')
 await approveRolloverMigration(owner,next)
 await assertFails(activateRolloverMigration(owner,next))
 await approveRolloverMigration(partner,next)
 await activateRolloverMigration(owner,next)
 const current=(await getDocFromServer(lock)).data()!
 expect(current.index.revision).toBe(count+1)
 expect((await readActiveCatalog(owner,current)).generations).toEqual([...generations,{id:next,cutoff:'2027-01-01'}])
 if(count===32){
  const sealed=doc(owner.db,'households',group,'sealedCatalogPages',index.head)
  expect((await getDocFromServer(sealed)).data()).toEqual(index.tail)
  await assertFails(deleteDoc(sealed))
  await assertFails(setDoc(sealed,index.tail))
 }
 const live=await readDailyTrial(owner,next)
 await updateDailyTrial(owner,next,live.revisions,state=>({state:saveSlot(state,{...getSlot(state,'2027-04-01','dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,next)).state,'2027-04-01','dinner').recipeId).toBe('natto-rice')
},60_000)

it('正規化ファイルだけを空の試験世帯に本人別に復元し、双方承認後に履歴閲覧と日常更新を再開する',async()=>{
 const state=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-01','dinner'),recipeId:'natto-rice'})
 state.members=state.members.map(m=>({...m,sharingReady:true}))
 state.members[0]!.activityDays=[{date:'2026-05-01',kind:'training',extraKcal:200}]
 state.members[1]!.activityDays=[{date:'2026-05-01',kind:'usual',extraKcal:0}]
 const later=saveSlot(defaultState(),{...getSlot(defaultState(),today,'dinner'),recipeId:'natto-rice'})
 later.members=later.members.map(m=>({...m,sharingReady:true}))
 const active=defaultState()
 active.members=active.members.map(m=>({...m,sharingReady:true}))
 const target='restore-test-normalized',first='normalized-restore-first',last='normalized-restore-last'
 async function make(member:'m1'|'m2'){
  const a=await buildArchiveSnapshots(state,today,member,{shared:1,personal:1})
  const b=await buildArchiveSnapshots(later,'2027-04-01',member,{shared:2,personal:2})
  const generations=[{id:first,cutoff:a.shared.manifest.cutoff},{id:last,cutoff:b.shared.manifest.cutoff}]
  const normalized=[{id:first,...await normalizeArchivePair(a.shared,a.personal,member)},{id:last,...await normalizeArchivePair(b.shared,b.personal,member)}]
  const split=splitSharedState(active,member)
  const header=validateNormalizedHeader({format:'meallife-normalized-index',version:1,member,exportedAt:'2027-04-01T00:00:00Z',generations,
   current:{shared:{revision:3,...encodeShared(split.shared,'m1'),m2:JSON.stringify(split.shared.members[1])},personal:{revision:3,json:JSON.stringify(split.personal)}},
   digests:await Promise.all(normalized.map(normalizedGenerationDigest))})
  const files=[new File([await encodeNormalizedHeader(header)],normalizedIndexName),...await Promise.all(normalized.map(async g=>new File([await encodeNormalizedGeneration(header,g)],normalizedGenerationName(g.id))))]
  return {header,files}
 }
 const a=await make('m1'),b=await make('m2'),paged=await buildPagedCatalog(a.header.generations)
 await emulator.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore()
  await setDoc(doc(db,'households',target),{ownerUid:'sample-a',partnerUid:'sample-b'})
  await setDoc(doc(db,'households',target,'migrationControl','lock'),{mode:'restoreConsent',format:'normalized',trial:last,cutoff:a.header.generations[1]!.cutoff,index:{...paged.root,tail:paged.pages.at(-1)!}})
  for(const g of a.header.generations)await setDoc(doc(db,'households',target,'normalizedRestoreGenerations',g.id),{cutoff:g.cutoff})
 })
 const owner=await readMembership(client('sample-a'),target,'sample-a'),partner=await readMembership(client('sample-b'),target,'sample-b')
 const sharedRef=doc(owner.db,'households',target,'normalizedArchives',first)
 const ownRef=doc(owner.db,'households',target,'private','sample-a','normalizedArchives',first)
 const originalRef=doc(owner.db,'households',target,'archiveTrials',first)
 await expect(prepareNormalizedMemberRecovery(owner,b.files)).rejects.toThrow('本人')
 await expect(prepareNormalizedMemberRecovery(owner,a.files.slice(0,2))).rejects.toThrow('不足')
 await assertFails(setDoc(doc(owner.db,'households',target,'normalizedArchives','unplanned'),{json:'{}'}))
 await assertFails(setDoc(doc(owner.db,'households',target,'normalizedRestoreGenerations','unplanned'),{cutoff:'2027-01-01'}))
 await assertFails(activateMemberRecovery(owner))
 await expect(prepareNormalizedMemberRecovery(partner,b.files)).rejects.toThrow('履歴索引が一致')
 expect((await getDocFromServer(sharedRef)).exists()).toBe(false)
 await expect(prepareNormalizedMemberRecovery(owner,a.files)).resolves.toEqual({approved:true,alreadyApproved:false})
 await expect(prepareNormalizedMemberRecovery(owner,a.files)).resolves.toEqual({approved:true,alreadyApproved:true})
 await assertFails(activateMemberRecovery(owner))
 await assertFails(getDocFromServer(doc(partner.db,ownRef.path)))
 await assertFails(deleteDoc(sharedRef))
 const changed=validateNormalizedHeader({...b.header,current:{...b.header.current,shared:{...b.header.current.shared,revision:4}}})
 const bad=[new File([await encodeNormalizedHeader(changed)],normalizedIndexName),...b.files.slice(1)]
 await expect(prepareNormalizedMemberRecovery(partner,bad)).rejects.toThrow('共有の現行バックアップが一致')
 await expect(prepareNormalizedMemberRecovery(partner,b.files)).resolves.toEqual({approved:true,alreadyApproved:false})
 await expect(prepareNormalizedMemberRecovery(partner,b.files)).resolves.toEqual({approved:true,alreadyApproved:true})
 await expect(activateMemberRecovery(partner)).rejects.toThrow('世帯管理者')
 await activateMemberRecovery(owner)
 expect((await getDocFromServer(originalRef)).exists()).toBe(false)
 expect((await getDocFromServer(doc(owner.db,'households',target,'archiveTrials',last))).exists()).toBe(false)
 for(const [session,backup] of [[owner,a],[partner,b]] as const){
  const source=await openNormalizedBackup(backup.files,session.member)
  for(const month of ['2026-05','2026-12','2027-04'])expect(comparableMonth((await readStandaloneStoredMonth(session,month)).history)).toEqual(comparableMonth(await source.readMonth(month)))
 }
 expect((await readStandaloneStoredMonth(owner,'2026-05')).history.personal.activityDays).toEqual(state.members[0]!.activityDays)
 expect((await readStandaloneStoredMonth(partner,'2026-05')).history.personal.activityDays).toEqual(state.members[1]!.activityDays)
 await expect(prepareNormalizedMemberRecovery(owner,a.files)).rejects.toThrow()
 const current=await readDailyTrial(owner,last)
 await updateDailyTrial(owner,last,current.revisions,s=>({state:saveSlot(s,{...getSlot(s,'2027-04-01','dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,last)).state,'2027-04-01','dinner').recipeId).toBe('natto-rice')
 const proof=doc(owner.db,'households',target,'normalizedRestoreProofs',first)
 const ownProof=doc(owner.db,'households',target,'private','sample-a','normalizedRestoreProofs',first)
 expect((await getDocFromServer(proof)).data()).toEqual({digest:a.header.digests[0]!.shared})
 expect((await getDocFromServer(ownProof)).data()).toEqual({digest:a.header.digests[0]!.personal})
 await assertFails(getDocFromServer(doc(partner.db,ownProof.path)))
 await assertFails(setDoc(proof,{digest:'0'.repeat(64)}))
 await assertFails(deleteDoc(ownProof))
 for(const [session,backup] of [[owner,a],[partner,b]] as const){
  const header=await prepareNormalizedBackupHeader(session)
  expect(header.generations).toEqual(backup.header.generations)
  expect(header.digests).toEqual(backup.header.digests)
  expect(header.current.shared.revision).toBeGreaterThan(backup.header.current.shared.revision)
  const files=[new File([await encodeNormalizedHeader(header)],normalizedIndexName)]
  for(const g of header.generations){
   const value=await verifiedNormalizedGeneration(session,g.id)
   files.push(new File([await encodeNormalizedGeneration(header,value)],normalizedGenerationName(g.id)))
  }
  const reexported=await openNormalizedBackup(files,session.member)
  expect((await reexported.verify()).generations).toBe(2)
  for(const month of ['2026-05','2026-12','2027-04'])expect(comparableMonth(await reexported.readMonth(month))).toEqual(comparableMonth((await readStandaloneStoredMonth(session,month)).history))
 }
 const saved=(await getDocFromServer(ownProof)).data()!
 await emulator.withSecurityRulesDisabled(async ctx=>{await deleteDoc(doc(ctx.firestore(),ownProof.path))})
 await expect(verifiedNormalizedGeneration(owner,first)).rejects.toThrow('照合記録')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),ownProof.path),saved)})
 expect((await verifiedNormalizedGeneration(owner,first)).id).toBe(first)
 // Initial index construction uses restored receipts, not missing old headers.
 await expect(prepareNormalizedMonthIndex(partner,'2026-05')).rejects.toThrow('管理者')
 for(const month of ['2026-05','2026-12','2027-04']){
  const routes=await prepareNormalizedMonthIndex(owner,month)
  expect(await prepareNormalizedMonthIndex(owner,month)).toEqual(routes)
  await prepareNormalizedMonthIndex(partner,month)
  for(const session of [owner,partner]){
   const direct=await verifyNormalizedIndexedMonth(session,month)
   expect(direct.verification).toBe('standalone')
   expect(direct.sourceManifestReads).toBe(0)
  }
 }
 await emulator.withSecurityRulesDisabled(async ctx=>{await deleteDoc(doc(ctx.firestore(),ownProof.path))})
 await expect(prepareNormalizedMonthIndex(owner,'2026-06')).rejects.toThrow('照合記録')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),ownProof.path),saved)})
 // Real subsequent rollover: restored prefix + ordinary new generation.
 const next='normalized-restore-next'
 await beginRolloverMigration(owner,next,'2027-05-01')
 await prepareRollover(owner,last,next,'2027-07-30')
 await prepareRollover(partner,last,next,'2027-07-30')
 await approveRolloverMigration(owner,next)
 await approveRolloverMigration(partner,next)
 await activateRolloverMigration(owner,next)
 await saveNormalizedArchive(owner,next)
 await saveNormalizedArchive(partner,next)
 for(const month of ['2026-05','2027-04']){
  await advanceNormalizedMonthIndex(owner,month)
  await advanceNormalizedMonthIndex(partner,month)
  for(const session of [owner,partner]){
   const direct=await verifyNormalizedIndexedMonth(session,month)
   expect(direct.verification).toBe('standalone')
   expect(comparableMonth(direct.history)).toEqual(comparableMonth((await readStandaloneStoredMonth(session,month)).history))
  }
 }
 expect((await readNormalizedIndexedMonth(owner,'2027-04')).history.shared.slots.some(s=>s.date==='2027-04-01')).toBe(true)
 // Rebuilding the same route must be idempotent even in mixed storage.
 await prepareNormalizedMonthIndex(owner,'2027-04')
 await prepareNormalizedMonthIndex(partner,'2027-04')
},180_000)

it('全月照合後の双方承認を現在の文書に結び付け、閲覧切替のみを許可する',async()=>{
 const {owner,partner}=await fixture(),id='read-cutover'
 const saved=await saveArchiveTrial(owner,id,today)
 await saveOwnArchiveTrial(partner,id,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:id,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,id)
 await approveInitialMigration(partner,id)
 await activateInitialMigration(owner,id)
 await saveNormalizedArchive(owner,id)
 await saveNormalizedArchive(partner,id)
 async function files(session:typeof owner){
  const header=await prepareNormalizedBackupHeader(session)
  const base=doc(session.db,'households',group)
  const source={id,shared:await readSnapshot(doc(base,'archiveTrials',id)),personal:await readSnapshot(doc(base,'private',session.uid,'archiveTrials',id))}
  const legacy=validateSplitHeader({format:'meallife-archive-index',version:2,member:session.member,exportedAt:header.exportedAt,index:{version:1,revision:1,generations:header.generations},current:header.current,digests:[{id,shared:source.shared.manifest.digest,personal:source.personal.manifest.digest}]})
  const legacyFiles=[new File([await encodeSplitHeader(legacy)],splitIndexName),new File([await encodeSplitGeneration(legacy,source)],splitGenerationName(id))]
  const normalizedFiles=[new File([await encodeNormalizedHeader(header)],normalizedIndexName),new File([await encodeNormalizedGeneration(header,await verifiedNormalizedGeneration(session,id))],normalizedGenerationName(id))]
  return {legacyFiles,normalizedFiles}
 }
 const a=await files(owner),b=await files(partner)
 const marker=doc(owner.db,'households',group,'normalizedReadModes',id)
 expect(await normalizedReadMode(owner,id)).toBe(false)
 await expect(approveNormalizedReadMode(owner,b.legacyFiles,b.normalizedFiles)).rejects.toThrow('本人')
 await approveNormalizedReadMode(owner,a.legacyFiles,a.normalizedFiles)
 await assertFails(activateNormalizedReadMode(owner))
 await approveNormalizedReadMode(partner,b.legacyFiles,b.normalizedFiles)
 const old=await readDailyTrial(owner,id)
 await updateDailyTrial(owner,id,old.revisions,s=>({state:saveSlot(s,{...getSlot(s,today,'dinner'),recipeId:'natto-rice'})}))
 await expect(activateNormalizedReadMode(owner)).rejects.toThrow('最新文書')
 await expect(approveNormalizedReadMode(owner,a.legacyFiles,a.normalizedFiles)).rejects.toThrow('最新文書')
 const fresh=await files(owner)
 const approved=await approveNormalizedReadMode(owner,fresh.legacyFiles,fresh.normalizedFiles)
 await assertFails(activateNormalizedReadMode(owner))
 const other=await files(partner)
 await approveNormalizedReadMode(partner,other.legacyFiles,other.normalizedFiles)
 await expect(activateNormalizedReadMode(partner)).rejects.toThrow('世帯管理者')
 const result=await activateNormalizedReadMode(owner)
 expect(result.sharedDigest).toBe(approved.approval.sharedDigest)
 expect(await activateNormalizedReadMode(owner)).toEqual(result)
 expect(await normalizedReadMode(partner,id)).toBe(true)
 await assertFails(getDocFromServer(doc(client('outsider'),marker.path)))
 await assertFails(getDocFromServer(doc(partner.db,'households',group,'private','sample-a','normalizedReadApprovals',id)))
 await assertFails(setDoc(marker,result))
 await assertFails(deleteDoc(marker))
 await expect(approveNormalizedReadMode(owner,fresh.legacyFiles,fresh.normalizedFiles)).rejects.toThrow('切替済み')
 for(const session of [owner,partner])expect(comparableMonth((await readStandaloneStoredMonth(session,'2026-05')).history)).toEqual(comparableMonth(await readIndexedGenerationMonth(session,'2026-05')))
 await assertFails(deleteDoc(doc(owner.db,'households',group,'archiveTrials',id)))
 expect((await getDocFromServer(doc(owner.db,'households',group,'archiveTrials',id))).exists()).toBe(true)
 const month='2026-05'
 await expect(approveInheritedNormalizedReadMode(owner)).rejects.toThrow('前世代')
 expect(await readCertifiedNormalizedMonth(owner,id,month)).toBeUndefined()
 await prepareNormalizedMonthIndex(owner,month)
 await prepareNormalizedMonthIndex(partner,month)
 for(const session of [owner,partner]){
  expect(await readCertifiedNormalizedMonth(session,id,month)).toBeUndefined()
  const certified=await certifyNormalizedIndexedMonth(session,month)
  expect((await readCertifiedNormalizedMonth(session,id,month))?.history).toEqual(certified.history)
 }
 const receipt=doc(owner.db,'households',group,'private','sample-a','verifiedMonthRoutes',id,'months',month)
 await assertFails(getDocFromServer(doc(partner.db,receipt.path)))
 const route=doc(owner.db,'households',group,'normalizedMonthIndexes',id,'months',month)
 const raw=(await getDocFromServer(route)).data()!
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),route.path),{json:'{}'})})
 await expect(readCertifiedNormalizedMonth(owner,id,month)).rejects.toThrow()
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),route.path),raw)})
 const live=await readDailyTrial(owner,id)
 await updateDailyTrial(owner,id,live.revisions,s=>({state:saveSlot(s,{...getSlot(s,'2026-12-02','dinner'),recipeId:'natto-rice'})}))
 expect(await readCertifiedNormalizedMonth(owner,id,month)).toBeUndefined()
 await certifyNormalizedIndexedMonth(owner,month)
 expect(await readCertifiedNormalizedMonth(owner,id,month)).toBeDefined()
 const next='read-cutover-next'
 await beginRolloverMigration(owner,next,'2027-01-01')
 await prepareRollover(owner,id,next,'2027-04-01')
 await prepareRollover(partner,id,next,'2027-04-01')
 await approveRolloverMigration(owner,next)
 await approveRolloverMigration(partner,next)
 await activateRolloverMigration(owner,next)
 expect(await normalizedReadMode(owner,next)).toBe(false)
 await expect(approveInheritedNormalizedReadMode(owner)).rejects.toThrow()
 await saveNormalizedArchive(owner,next)
 await saveNormalizedArchive(partner,next)
 const inherited=await approveInheritedNormalizedReadMode(owner)
 expect(inherited.previous).toBe(id)
 await assertFails(activateNormalizedReadMode(owner))
 await approveInheritedNormalizedReadMode(partner)
 await assertFails(setDoc(doc(owner.db,'households',group,'normalizedReadModes',next),{trial:next,sharedRevision:inherited.sharedRevision,sharedDigest:inherited.sharedDigest,previous:'unplanned'}))
 expect((await activateNormalizedReadMode(owner)).previous).toBe(id)
 expect(await normalizedReadMode(partner,next)).toBe(true)
 for(const session of [owner,partner]){
  await advanceNormalizedMonthIndex(session,month)
  await certifyNormalizedIndexedMonth(session,month)
  expect(comparableMonth((await readCertifiedNormalizedMonth(session,next,month))!.history)).toEqual(comparableMonth(await readIndexedGenerationMonth(session,month)))
 }
},180_000)

it('試験画面用の繰越提案・準備を再試行でき、承認後に日常保存へ戻る',async()=>{
 const {owner,partner}=await fixture(),id='operable-first'
 const saved=await saveArchiveTrial(owner,id,today)
 await saveOwnArchiveTrial(partner,id,today)
 const lock=doc(owner.db,'households',group,'migrationControl','lock')
 await emulator.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),lock.path),{mode:'consent',trial:id,cutoff:saved.shared.cutoff})})
 await approveInitialMigration(owner,id);await approveInitialMigration(partner,id);await activateInitialMigration(owner,id)
 await activatePagedIndex(owner)
 expect((await previewBrowserRollover(owner,today)).due).toBe(false)
 const date='2027-04-01',proposal=await previewBrowserRollover(owner,date)
 expect(proposal.due).toBe(true)
 expect(proposal.choice.days).toBe(90)
 await expect(startBrowserRollover(partner,date)).rejects.toThrow('世帯管理者')
 const cancelled=await startBrowserRollover(owner,date)
 await cancelRolloverMigration(owner,cancelled)
 const next=await startBrowserRollover(owner,date)
 expect(next).not.toBe(cancelled)
 const plan=browserRolloverPlan((await getDocFromServer(lock)).data())
 expect(plan.today).toBe(date)
 expect(plan.nextCutoff).toBe(proposal.choice.cutoff)
 await expect(prepareBrowserRollover(partner,next)).rejects.toThrow('先に管理者')
 await expect(prepareBrowserRollover(owner,cancelled)).rejects.toThrow('対象')
 expect(await prepareBrowserRollover(owner,next)).toEqual({approved:true,alreadyApproved:false})
 expect(await prepareBrowserRollover(owner,next)).toEqual({approved:true,alreadyApproved:true})
 await assertFails(activateRolloverMigration(owner,next))
 await prepareBrowserRollover(partner,next)
 await activateRolloverMigration(owner,next)
 expect((await readActiveCatalog(partner,(await getDocFromServer(lock)).data())).generations.at(-1)?.id).toBe(next)
 expect((await readIndexedGenerationMonth(partner,'2026-05')).shared.slots.map(s=>s.date)).toEqual(['2026-05-01'])
 const current=await readDailyTrial(owner,next)
 await updateDailyTrial(owner,next,current.revisions,s=>({state:saveSlot(s,{...getSlot(s,date,'dinner'),recipeId:'natto-rice'})}))
 expect(getSlot((await readDailyTrial(partner,next)).state,date,'dinner').recipeId).toBe('natto-rice')
},90_000)
