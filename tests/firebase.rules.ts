import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, disableNetwork, doc, enableNetwork, getDocFromServer, getDocs, setDoc, type Firestore } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { cloudReferences, createCloudHousehold, readMembership, updateCloudHousehold } from '../src/data/cloud'
import { decodePersonal, decodeShared } from '../src/data/sharedState'
import { backupJson, loadBackup } from '../src/import/backup'
import { cookingStockPreview, finishCooking, shoppingList, recordPurchase, undoCooking } from '../src/domain/inventory'
import { defaultState, getSlot, saveSlot } from '../src/domain/state'

const group = 'sample-test-household'
const today = '2026-11-28'
const at = today + 'T08:00:00Z'
let emulator: RulesTestEnvironment

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('Use npm run test:firebase to start the local Firestore emulator.')
  }
  emulator = await initializeTestEnvironment({
    projectId: 'demo-meallife',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  })
})
beforeEach(async () => {
  await emulator.clearFirestore()
  await emulator.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, 'households', group), { ownerUid: 'sample-a', partnerUid: 'sample-b' })
    await setDoc(doc(db, 'households', 'other-test-household'), { ownerUid: 'sample-else', partnerUid: 'sample-alt' })
  })
})
afterAll(async () => { await emulator?.cleanup() })

function client(uid?: string): Firestore {
  // The rules testing library exposes a compat wrapper around the same Firestore SDK.
  const context = uid ? emulator.authenticatedContext(uid) : emulator.unauthenticatedContext()
  return context.firestore() as unknown as Firestore
}

it('世帯外・未認証・別世帯・メンバーによる権限昇格を拒否する', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  const partner = await readMembership(client('sample-b'), group, 'sample-b')
  await assertFails(createCloudHousehold(partner))
  await assertSucceeds(createCloudHousehold(owner))
  const initial = (await assertSucceeds(getDocFromServer(cloudReferences(partner).shared))).data()!
  for (const uid of [undefined, 'sample-else', 'sample-outsider']) {
    const db = client(uid)
    await assertFails(getDocFromServer(doc(db, 'households', group, 'plans', 'active')))
    await assertFails(getDocFromServer(doc(db, 'households', group)))
    await assertFails(setDoc(doc(db, 'households', group, 'plans', 'active'), { ...initial, revision: 2 }))
  }
  for (const db of [owner.db, partner.db]) {
    await assertFails(setDoc(doc(db, 'households', group), { ownerUid: 'sample-b', partnerUid: 'sample-outsider' }))
    await assertFails(setDoc(doc(db, 'households', 'invented'), { ownerUid: 'sample-b', partnerUid: 'sample-outsider' }))
    await assertFails(getDocFromServer(doc(db, 'households', 'other-test-household', 'plans', 'active')))
  }
  await expect(createCloudHousehold(owner)).rejects.toThrow('すでに作成')
})

it('確認前の食事制約と氏名を共有せず、栄養情報は本人分だけを移行する', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  const partner = await readMembership(client('sample-b'), group, 'sample-b')
  const original = defaultState()
  original.members[0]!.nutritionTargets = { salt: { kind: 'max', max: 6 } }
  original.members[1]!.nutritionTargets = { kcal: { kind: 'min', min: 1700 } }
  original.members[0]!.name = 'テスト移行者'
  original.members[1]!.name = 'テスト二人目'
  original.members[0]!.allergens = ['乳']
  original.members[0]!.excludedFoods = ['rice']
  original.members[1]!.allergens = ['卵']
  original.recipeLinks = [{ id: crypto.randomUUID(), title: 'テスト', url: 'https://example.com/test' }]
  await createCloudHousehold(owner, original)
  const refs = cloudReferences(owner)
  const data = (await getDocFromServer(cloudReferences(partner).shared)).data()!
  const plan = decodeShared(data)
  expect(data.m2).toBeNull()
  expect(plan.members.map(({ name }) => name)).toEqual(defaultState().members.map(({ name }) => name))
  for (const member of plan.members) {
    expect(member).toMatchObject({ allergens: [], excludedFoods: [] })
    expect(member.nutritionTargets).toBeUndefined()
    expect(member.sharingReady).toBeFalsy()
  }
  expect(plan.recipeLinks).toBeUndefined()
  expect(decodePersonal((await getDocFromServer(refs.personal)).data()!.json).targets)
    .toEqual({ salt: { kind: 'max', max: 6 } })
  await assertFails(getDocFromServer(doc(partner.db, refs.personal.path)))
  await assertFails(setDoc(doc(partner.db, refs.personal.path), { revision: 2, json: '{}' }))
  await expect(updateCloudHousehold(partner, { shared: 1, personal: 0 }, (state) => ({
    state: { ...state, members: state.members.map((member) => member.id === 'm1' ? { ...member, allergens: ['卵'] } : member) },
  }))).rejects.toThrow('他のメンバー')
})

it('承認済みメンバーも他方の共有設定は変更できず、本人の設定と世帯の献立は更新できる', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  const partner = await readMembership(client('sample-b'), group, 'sample-b')
  const ownerRef = cloudReferences(owner).shared
  const partnerRef = cloudReferences(partner).shared
  const [first, second] = defaultState().members
  const m1 = JSON.stringify({ ...first, allergens: ['乳'], sharingReady: true })
  const m2 = JSON.stringify({ ...second, allergens: ['卵'], sharingReady: true })
  await assertFails(setDoc(ownerRef, { revision: 1, json: '{}', m1, m2 }))
  await createCloudHousehold(owner)
  const initial = (await getDocFromServer(ownerRef)).data()!
  await assertFails(setDoc(partnerRef, { ...initial, revision: 2, m1 }))
  await assertFails(setDoc(ownerRef, { ...initial, revision: 2, m2 }))
  await assertSucceeds(setDoc(ownerRef, { ...initial, revision: 2, m1 }))
  const confirmedFirst = (await getDocFromServer(partnerRef)).data()!
  await assertFails(setDoc(partnerRef, { ...confirmedFirst, revision: 3, m1: initial.m1, m2 }))
  await assertSucceeds(setDoc(partnerRef, { ...confirmedFirst, revision: 3, m2 }))
  const confirmedBoth = (await getDocFromServer(ownerRef)).data()!
  await assertFails(setDoc(ownerRef, { ...confirmedBoth, revision: 4, m2: null }))
  await assertSucceeds(updateCloudHousehold(partner, { shared: 3, personal: 0 }, (state) => ({
    state: saveSlot(state, { ...getSlot(state, today, 'dinner'), recipeId: 'natto-rice' }),
  })))
  const saved = (await getDocFromServer(ownerRef)).data()!
  expect(saved).toMatchObject({ revision: 4, m1 })
  const plan = decodeShared(saved)
  expect(plan.members[1]).toMatchObject({ allergens: ['卵'], sharingReady: true })
  expect(getSlot(plan, today, 'dinner').recipeId).toBe('natto-rice')
})

it('同時に調理しても在庫は一度だけ減り、切断中の操作は再接続後に送信しない', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  const partner = await readMembership(client('sample-b'), group, 'sample-b')
  const initial = defaultState()
  const planned = saveSlot(initial, { ...getSlot(initial, today, 'dinner'), recipeId: 'natto-rice' })
  const purchased = shoppingList(planned, today, today).reduce((state, item) => recordPurchase(state, today, today,
    item.foodId, item.grams, crypto.randomUUID(), at, item.needed), planned)
  await createCloudHousehold(owner, purchased)
  const together = await Promise.allSettled([owner, partner].map((session) =>
    updateCloudHousehold(session, { shared: 1, personal: 0 }, (state) => ({
      state: finishCooking(state, getSlot(state, today, 'dinner'), 'natto-rice', 2, today, crypto.randomUUID(), at),
    }))))
  expect(together.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
  const ref = cloudReferences(partner).shared
  const cooked = (await getDocFromServer(ref)).data()!
  expect(cooked.revision).toBe(2)
  expect(decodeShared(cooked).lots.find(({ foodId }) => foodId === 'rice')?.grams).toBe(0)
  await disableNetwork(partner.db)
  await expect(getDocFromServer(ref)).rejects.toThrow()
  await expect(updateCloudHousehold(partner, { shared: 2, personal: 0 }, () => ({
    state: defaultState(),
  }))).rejects.toThrow()
  await enableNetwork(partner.db)
  expect((await getDocFromServer(ref)).data()!.revision).toBe(2)
  await updateCloudHousehold(partner, { shared: 2, personal: 0 }, (state) => {
    const slot = getSlot(state, today, 'dinner')
    if (!slot.preparation) throw new Error('テスト用の調理記録がありません。')
    return { state: saveSlot(state, { ...slot, preparation: { ...slot.preparation, locked: true } }) }
  })
  const beforePrivate = (await getDocFromServer(ref)).data()!
  await updateCloudHousehold(partner, { shared: 3, personal: 0 }, (state) => {
    const slot = getSlot(state, today, 'dinner')
    if (!slot.preparation) throw new Error('テスト用の調理記録がありません。')
    return { state: saveSlot(state, { ...slot, preparation: { ...slot.preparation, eatenBy: ['m2'] } }) }
  })
  expect((await getDocFromServer(ref)).data()).toEqual(beforePrivate)
  const publicRecord = decodeShared((await getDocFromServer(cloudReferences(owner).shared)).data()!)
  expect(getSlot(publicRecord, today, 'dinner').preparation).toMatchObject({ locked: true, eatenBy: [] })
  expect(decodePersonal((await getDocFromServer(cloudReferences(partner).personal)).data()!.json).eaten).toHaveLength(1)
})

it('共有と個人の文書形式、リビジョン、列挙と削除を制限する', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  await createCloudHousehold(owner)
  const refs = cloudReferences(owner)
  const initial = (await getDocFromServer(refs.shared)).data()!
  const next = { ...initial, revision: 2 }
  for (const data of [
    { ...next, revision: 1 },
    { ...next, json: 1 },
    { revision: 2 },
    { ...next, extra: true },
    { ...next, json: 'text' },
    { ...next, json: '{' + ' '.repeat(750000) + '}' },
    { ...next, m1: null },
    { ...next, m1: '{' + ' '.repeat(60000) + '}' },
  ]) await assertFails(setDoc(refs.shared, data))
  const partnerRef = cloudReferences(await readMembership(client('sample-b'), group, 'sample-b')).shared
  await assertFails(setDoc(partnerRef, { ...next, m2: false }))
  await assertFails(setDoc(partnerRef, { ...next, m2: '{' + ' '.repeat(60000) + '}' }))
  await assertFails(getDocs(collection(owner.db, 'households')))
  await assertFails(getDocs(collection(owner.db, 'households', group, 'private')))
  await assertFails(deleteDoc(refs.shared))
  await assertFails(getDocFromServer(doc(owner.db, 'households', 'missing', 'plans', 'active')))
  await assertFails(setDoc(refs.personal, { revision: 1, json: '{' + ' '.repeat(150000) + '}' }))
  await assertSucceeds(setDoc(refs.personal, { revision: 1, json: '{"eaten":[]}' }))
  await assertFails(setDoc(refs.personal, { revision: 1, json: '{}' }))
  await assertFails(deleteDoc(refs.personal))
})

it('外食の記録は本人専用文書にのみ書き込み、相手の読み取りを拒否する',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a');const partner=await readMembership(client('sample-b'),group,'sample-b');await createCloudHousehold(owner);const refs=cloudReferences(owner);const before=(await getDocFromServer(refs.shared)).data();
 const meal={id:crypto.randomUUID(),date:today,title:'架空コンビニ食',kind:'convenience' as const,accuracy:'label' as const,amounts:{kcal:300}};
 await updateCloudHousehold(owner,{shared:1,personal:0},state=>({state:{...state,members:state.members.map(m=>m.id==='m1'?{...m,externalMeals:[meal]}:m)}}));
 expect((await getDocFromServer(refs.shared)).data()).toEqual(before);expect(decodePersonal((await getDocFromServer(refs.personal)).data()!.json).externalMeals).toEqual([meal]);await assertFails(getDocFromServer(doc(partner.db,refs.personal.path)));
});

it('活動量の記録も本人の文書に保存し共有文書を更新しない',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a');const partner=await readMembership(client('sample-b'),group,'sample-b');await createCloudHousehold(owner);const refs=cloudReferences(owner);const before=(await getDocFromServer(refs.shared)).data();
 const day={date:today,kind:'training' as const,extraKcal:200};
 await updateCloudHousehold(owner,{shared:1,personal:0},state=>({state:{...state,members:state.members.map(m=>m.id==='m1'?{...m,activityDays:[day]}:m)}}));
 expect((await getDocFromServer(refs.shared)).data()).toEqual(before);expect(decodePersonal((await getDocFromServer(refs.personal)).data()!.json).activityDays).toEqual([day]);await assertFails(getDocFromServer(doc(partner.db,refs.personal.path)));
});

it('PFC目標と体重・生活目標は本人専用の文書に保存する',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a'),partner=await readMembership(client('sample-b'),group,'sample-b');await createCloudHousehold(owner);const refs=cloudReferences(owner);const before=(await getDocFromServer(refs.shared)).data();
 const wellness={goal:'muscle' as const,targetKg:60,weights:[{date:today,kg:55}]};
 await updateCloudHousehold(owner,{shared:1,personal:0},state=>({state:{...state,members:state.members.map(m=>m.id==='m1'?{...m,wellness,nutritionTargets:{fat:{kind:'max' as const,max:70},carb:{kind:'min' as const,min:200}}}:m)}}));
 expect((await getDocFromServer(refs.shared)).data()).toEqual(before);const personal=decodePersonal((await getDocFromServer(refs.personal)).data()!.json);expect(personal.wellness).toEqual(wellness);expect(personal.targets?.fat).toEqual({kind:'max',max:70});await assertFails(getDocFromServer(doc(partner.db,refs.personal.path)));
});


it('本番Rulesは管理者・相手を含む全クライアントから試験用保存経路を隔離する',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a')
 const partner=await readMembership(client('sample-b'),group,'sample-b')
 await createCloudHousehold(owner)
 const active=(await getDocFromServer(cloudReferences(owner).shared)).data()!
 const trial='sample-release-boundary',month='2026-05',hash='a'.repeat(64)
 const root='households/'+group+'/'
 const sample={json:'{}'}
 const shared:[string,Record<string,unknown>][]=[
  ['migrationControl/lock',{mode:'daily',trial,cutoff:today,index:{version:1,revision:1,generations:[{id:trial,cutoff:today}]}}],
  ['dailyTrials/'+trial,active],
  ['archiveTrials/'+trial,sample],['archiveTrials/'+trial+'/parts/slots-2026-05-1',sample],
  ['normalizedArchives/'+trial,sample],['normalizedArchives/'+trial+'/parts/slots-2026-05-1',sample],
  ['normalizedMonthIndexes/'+trial+'/months/'+month,sample],['sealedCatalogPages/'+hash,sample],
  ['pagedCatalogs/'+trial,sample],['pagedCatalogs/'+trial+'/pages/'+hash,sample],
  ['normalizedReadModes/'+trial,{trial,sharedRevision:1,sharedDigest:hash}],
  ['normalizedRestoreGenerations/'+trial,{cutoff:today}],['normalizedRestoreProofs/'+trial,{digest:hash}],
  ['cancelledMigrations/'+trial,{trial,sourceTrial:'sample-prior',cutoff:today}],
 ]
 const own=(uid:string):[string,Record<string,unknown>][]=>[
  ['private/'+uid+'/dailyTrials/'+trial,{revision:1,json:'{"eaten":[]}'}],
  ['private/'+uid+'/archiveTrials/'+trial,sample],['private/'+uid+'/archiveTrials/'+trial+'/parts/eaten-2026-05-1',sample],
  ['private/'+uid+'/normalizedArchives/'+trial,sample],['private/'+uid+'/normalizedArchives/'+trial+'/parts/eaten-2026-05-1',sample],
  ['private/'+uid+'/normalizedMonthIndexes/'+trial+'/months/'+month,sample],
  ['private/'+uid+'/normalizedReadApprovals/'+trial,{trial,sharedRevision:1,personalRevision:1,sharedDigest:hash}],
  ['private/'+uid+'/verifiedMonthRoutes/'+trial+'/months/'+month,{sharedDigest:hash,personalDigest:hash,sharedRevision:1,personalRevision:1}],
  ['private/'+uid+'/normalizedRestoreProofs/'+trial,{digest:hash}],
  ['migrationApprovals/'+trial+'/members/'+uid,{trial,cutoff:today,sharedRevision:1,sourceRevision:1}],
  ['recoveryApprovals/'+trial+'/members/'+uid,{trial,sharedRevision:1,personalRevision:1}],
 ]
 const rows=[...shared,...own('sample-a'),...own('sample-b')]
 // Test existing documents, not only reads of nonexistent paths.
 await emulator.withSecurityRulesDisabled(async ctx=>{
  for(const [path,value] of rows)await setDoc(doc(ctx.firestore(),root+path),value)
 })
 for(const session of [owner,partner]){
  // Include both own and other member paths. No production client may
  // read, overwrite, delete or create the isolated experimental data.
  for(const [path,value] of [...shared,...own(session.uid)]){
   const target=doc(session.db,root+path)
   await assertFails(getDocFromServer(target))
   await assertFails(setDoc(target,value))
   await assertFails(deleteDoc(target))
  }
  const other=session.uid==='sample-a'?'sample-b':'sample-a'
  await assertFails(getDocFromServer(doc(session.db,root+'private/'+other+'/normalizedArchives/'+trial)))
  await assertFails(setDoc(doc(session.db,root+'archiveTrials/new-trial'),sample))
  await assertFails(setDoc(doc(session.db,root+'private/'+session.uid+'/normalizedArchives/new-trial'),sample))
 }
 // A test lock does not disable the actual production daily route.
 await assertSucceeds(updateCloudHousehold(owner,{shared:1,personal:0},state=>({state:saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})})))
 expect(getSlot(decodeShared((await getDocFromServer(cloudReferences(partner).shared)).data()),today,'dinner').recipeId).toBe('natto-rice')
},90_000)

it.each([true,false])('部分調理の共有保存と競合・取消・本人データの分離（登録在庫あり=%s）',async(withRice)=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a'),partner=await readMembership(client('sample-b'),group,'sample-b')
 const initial=defaultState()
 initial.members[0]!.nutritionTargets={salt:{kind:'max',max:6}}
 let planned=saveSlot(initial,{...getSlot(initial,today,'dinner'),recipeId:'natto-rice'})
 if(withRice){
  const rice=shoppingList(planned,today,today).find(item=>item.foodId==='rice')!
  planned=recordPurchase(planned,today,today,'rice',rice.grams,crypto.randomUUID(),at,rice.needed)
 }
 await createCloudHousehold(owner,planned)
 const refs=cloudReferences(owner),partnerRefs=cloudReferences(partner)
 const start=(await getDocFromServer(refs.shared)).data()!,privateBefore=(await getDocFromServer(refs.personal)).data()
 const state=decodeShared(start),preview=cookingStockPreview(state,getSlot(state,today,'dinner'),today)!
 expect(preview.shortages.length).toBeGreaterThan(0)
 expect(preview.deductions.length>0).toBe(withRice)
 const cook=(session:typeof owner,personal:number,shared=1)=>updateCloudHousehold(session,{shared,personal},latest=>({
  state:finishCooking(latest,getSlot(latest,today,'dinner'),'natto-rice',2,today,crypto.randomUUID(),at,undefined,[],14,preview.token)
 }))
 const results=await Promise.allSettled([cook(owner,1),cook(partner,0)])
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
 const saved=(await getDocFromServer(partnerRefs.shared)).data()!,cooked=decodeShared(saved),slot=getSlot(cooked,today,'dinner')
 expect(saved.revision).toBe(2)
 expect(slot.preparation?.actualMinutes).toBe(14)
 expect(Object.keys(slot.preparation?.untrackedGrams??{}).length).toBeGreaterThan(0)
 expect(cooked.lots.map(l=>l.grams)).toEqual(withRice?[0]:[])
 expect(slot.preparation).not.toBeNull()
 expect((slot.preparation?.uses.length??0)>0).toBe(withRice)
 // A stale tab must not overwrite the new record. The current client can retry safely.
 await expect(updateCloudHousehold(owner,{shared:1,personal:1},()=>({state:defaultState()}))).rejects.toThrow('別の端末で更新')
 await cook(partner,0,2)
 expect((await getDocFromServer(refs.shared)).data()).toEqual(saved)
 expect((await getDocFromServer(refs.personal)).data()).toEqual(privateBefore)
 expect((await getDocFromServer(partnerRefs.personal)).exists()).toBe(false)
 await assertFails(getDocFromServer(doc(partner.db,refs.personal.path)))
 const undo=(session:typeof owner,personal:number)=>updateCloudHousehold(session,{shared:2,personal},latest=>({
  state:undoCooking(latest,getSlot(latest,today,'dinner'),slot.preparation!.id)
 }))
 const cancelled=await Promise.allSettled([undo(owner,1),undo(partner,0)])
 expect(cancelled.filter(r=>r.status==='fulfilled')).toHaveLength(1)
 const final=(await getDocFromServer(refs.shared)).data()!
 expect(final.revision).toBe(3)
 const restored=decodeShared(final)
 expect(restored.lots).toEqual(state.lots)
 expect(getSlot(restored,today,'dinner').preparation).toBeNull()
 expect((await getDocFromServer(refs.personal)).data()).toEqual(privateBefore)
})

it('部分調理の確認後に在庫が変わった場合は最新revisionでも古い確認を拒否する',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a'),partner=await readMembership(client('sample-b'),group,'sample-b')
 const planned=saveSlot(defaultState(),{...getSlot(defaultState(),today,'dinner'),recipeId:'natto-rice'})
 await createCloudHousehold(owner,planned)
 const refs=cloudReferences(owner),start=decodeShared((await getDocFromServer(refs.shared)).data())
 const preview=cookingStockPreview(start,getSlot(start,today,'dinner'),today)!
 await updateCloudHousehold(partner,{shared:1,personal:0},latest=>{
  const rice=shoppingList(latest,today,today).find(item=>item.foodId==='rice')!
  return {state:recordPurchase(latest,today,today,'rice',rice.grams,crypto.randomUUID(),at,rice.needed)}
 })
 const before=(await getDocFromServer(refs.shared)).data()
 await expect(updateCloudHousehold(owner,{shared:2,personal:0},latest=>({
  state:finishCooking(latest,getSlot(latest,today,'dinner'),'natto-rice',2,today,crypto.randomUUID(),at,undefined,[],14,preview.token)
 }))).rejects.toThrow('在庫の使用量が変わりました')
 expect((await getDocFromServer(refs.shared)).data()).toEqual(before)
})


it('共有作成時に未対応の部分調理データを拒否し元記録と世帯の未作成状態を維持する',async()=>{
 const owner=await readMembership(client('sample-a'),group,'sample-a')
 const initial=defaultState()
 initial.members[0]!.nutritionTargets={salt:{kind:'max',max:6}}
 const planned=saveSlot(initial,{...getSlot(initial,today,'dinner'),recipeId:'natto-rice'})
 const preview=cookingStockPreview(planned,getSlot(planned,today,'dinner'),today)!
 const cooked=finishCooking(planned,getSlot(planned,today,'dinner'),'natto-rice',2,today,crypto.randomUUID(),at,undefined,[],14,preview.token)
 const before=JSON.stringify(cooked),refs=cloudReferences(owner)
 expect(getSlot(cooked,today,'dinner').preparation?.untrackedGrams).toBeDefined()
 await expect(createCloudHousehold(owner,cooked)).rejects.toThrow('現在は共有データへコピーできません')
 expect(JSON.stringify(cooked)).toBe(before)
 expect((await getDocFromServer(refs.shared)).exists()).toBe(false)
 expect((await getDocFromServer(refs.personal)).exists()).toBe(false)
 // The JSON entry uses the real export/import functions before the shared migration.
 const backup=backupJson(cooked)
 const restored=await loadBackup(new Blob([backup],{type:'application/json'}))
 expect(getSlot(restored,today,'dinner').preparation?.untrackedGrams).toEqual(getSlot(cooked,today,'dinner').preparation?.untrackedGrams)
 const restoredBefore=backupJson(restored)
 await expect(createCloudHousehold(owner,restored)).rejects.toThrow('現在は共有データへコピーできません')
 expect(backupJson(restored)).toBe(restoredBefore)
 expect(backupJson(cooked)).toBe(backup)
 expect((await getDocFromServer(refs.shared)).exists()).toBe(false)
 expect((await getDocFromServer(refs.personal)).exists()).toBe(false)
 const compatible=await loadBackup(new Blob([backupJson(planned)],{type:'application/json'}))
 await assertSucceeds(createCloudHousehold(owner,compatible))
 expect((await getDocFromServer(refs.shared)).exists()).toBe(true)
})
