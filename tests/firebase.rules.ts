import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, disableNetwork, doc, enableNetwork, getDocFromServer, getDocs, setDoc, type Firestore } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { cloudReferences, createCloudHousehold, readMembership, updateCloudHousehold } from '../src/data/cloud'
import { decodePersonal, decodeShared } from '../src/data/sharedState'
import { finishCooking, shoppingList, recordPurchase } from '../src/domain/inventory'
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
  await assertSucceeds(getDocFromServer(cloudReferences(partner).shared))
  for (const uid of [undefined, 'sample-else', 'sample-outsider']) {
    const db = client(uid)
    await assertFails(getDocFromServer(doc(db, 'households', group, 'plans', 'active')))
    await assertFails(getDocFromServer(doc(db, 'households', group)))
    await assertFails(setDoc(doc(db, 'households', group, 'plans', 'active'), { revision: 2, json: '{}' }))
  }
  for (const db of [owner.db, partner.db]) {
    await assertFails(setDoc(doc(db, 'households', group), { ownerUid: 'sample-b', partnerUid: 'sample-outsider' }))
    await assertFails(setDoc(doc(db, 'households', 'invented'), { ownerUid: 'sample-b', partnerUid: 'sample-outsider' }))
    await assertFails(getDocFromServer(doc(db, 'households', 'other-test-household', 'plans', 'active')))
  }
  await expect(createCloudHousehold(owner)).rejects.toThrow('すでに作成')
})

it('本人分だけをローカルから移行し、共有文書と他のアカウントに栄養情報を公開しない', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  const partner = await readMembership(client('sample-b'), group, 'sample-b')
  const original = defaultState()
  original.members[0]!.nutritionTargets = { salt: { kind: 'max', max: 6 } }
  original.members[1]!.nutritionTargets = { kcal: { kind: 'min', min: 1700 } }
  original.members[1]!.allergens = ['卵']
  original.recipeLinks = [{ id: crypto.randomUUID(), title: 'テスト', url: 'https://example.com/test' }]
  await createCloudHousehold(owner, original)
  const refs = cloudReferences(owner)
  const plan = decodeShared((await getDocFromServer(cloudReferences(partner).shared)).data()!.json)
  expect(plan.members.every((member) => !member.nutritionTargets)).toBe(true)
  expect(plan.members[1]?.allergens).toEqual([])
  expect(plan.recipeLinks).toBeUndefined()
  expect(decodePersonal((await getDocFromServer(refs.personal)).data()!.json).targets)
    .toEqual({ salt: { kind: 'max', max: 6 } })
  await assertFails(getDocFromServer(doc(partner.db, refs.personal.path)))
  await assertFails(setDoc(doc(partner.db, refs.personal.path), { revision: 2, json: '{}' }))
  await expect(updateCloudHousehold(partner, { shared: 1, personal: 0 }, (state) => ({
    state: { ...state, members: state.members.map((member) => member.id === 'm1' ? { ...member, allergens: ['卵'] } : member) },
  }))).rejects.toThrow('他のメンバー')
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
  expect(decodeShared(cooked.json).lots.find(({ foodId }) => foodId === 'rice')?.grams).toBe(0)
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
  const publicRecord = decodeShared((await getDocFromServer(cloudReferences(owner).shared)).data()!.json)
  expect(getSlot(publicRecord, today, 'dinner').preparation).toMatchObject({ locked: true, eatenBy: [] })
  expect(decodePersonal((await getDocFromServer(cloudReferences(partner).personal)).data()!.json).eaten).toHaveLength(1)
})

it('共有と個人の文書形式、リビジョン、列挙と削除を制限する', async () => {
  const owner = await readMembership(client('sample-a'), group, 'sample-a')
  await createCloudHousehold(owner)
  const refs = cloudReferences(owner)
  for (const data of [
    { revision: 1, json: '{}' },
    { revision: 2, json: 1 },
    { revision: 2 },
    { revision: 2, json: '{}' , extra: true },
    { revision: 2, json: 'text' },
    { revision: 2, json: '{' + ' '.repeat(750000) + '}' },
  ]) await assertFails(setDoc(refs.shared, data))
  await assertFails(getDocs(collection(owner.db, 'households')))
  await assertFails(getDocs(collection(owner.db, 'households', group, 'private')))
  await assertFails(deleteDoc(refs.shared))
  await assertFails(getDocFromServer(doc(owner.db, 'households', 'missing', 'plans', 'active')))
  await assertFails(setDoc(refs.personal, { revision: 1, json: '{' + ' '.repeat(150000) + '}' }))
  await assertSucceeds(setDoc(refs.personal, { revision: 1, json: '{"eaten":[]}' }))
  await assertFails(setDoc(refs.personal, { revision: 1, json: '{}' }))
  await assertFails(deleteDoc(refs.personal))
})
