import { initializeApp } from 'firebase/app'
import { browserPopupRedirectResolver, browserSessionPersistence, connectAuthEmulator, initializeAuth } from 'firebase/auth'
import {
  connectFirestoreEmulator, doc, getDocFromServer, initializeFirestore, memoryLocalCache, runTransaction, type Firestore,
} from 'firebase/firestore'
import { decodePersonal, decodeShared, dataJson, encodeShared, personalLimit, joinShared, migrationState, sharedDocumentSchema, splitSharedState, type HouseholdMember } from './sharedState'
import { stateSchema, type State } from '../domain/state'
import type { Update } from './local'


export function openCloud() {
  const options = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
    appId: import.meta.env.VITE_FIREBASE_APP_ID as string,
  }
  const household = import.meta.env.VITE_FIREBASE_HOUSEHOLD_ID as string
  if (!Object.values(options).every(Boolean) || !/^[a-zA-Z0-9_-]{1,64}$/.test(household)) {
    throw new Error('Firebaseの公開設定が不足しています。')
  }
  const app = initializeApp(options)
  const auth = initializeAuth(app, { persistence: browserSessionPersistence, popupRedirectResolver: browserPopupRedirectResolver })
  const db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalForceLongPolling: true })
  if (import.meta.env.VITE_MEALLIFE_EMULATORS === '1') {
    if (options.projectId !== 'demo-meallife' || !['127.0.0.1', 'localhost'].includes(location.hostname)) {
      throw new Error('エミュレーター用ビルドはローカルでのみ利用できます。')
    }
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8089)
  }
  return { auth, db, household }
}

export interface CloudSession {
  db: Firestore
  household: string
  uid: string
  member: HouseholdMember
}

export async function readMembership(db: Firestore, household: string, uid: string): Promise<CloudSession> {
  const allowed = await getDocFromServer(doc(db, 'households', household))
  const membership = allowed.data()
  const member = membership?.ownerUid === uid ? 'm1' : membership?.partnerUid === uid ? 'm2' : null
  if (!member || !membership?.ownerUid || !membership?.partnerUid || membership.ownerUid === membership.partnerUid) {
    throw new Error('2人分の参加設定を確認してください。')
  }
  return { db, household, uid, member }
}

export function cloudReferences(session: CloudSession) {
  const { db, household, uid } = session
  return {
    shared: doc(db, 'households', household, 'plans', 'active'),
    personal: doc(db, 'households', household, 'private', uid),
  }
}

export async function createCloudHousehold(session: CloudSession, local?: State) {
  const refs = cloudReferences(session)
  const { shared, personal } = migrationState(local, session.member)
  await getDocFromServer(refs.shared)
  return runTransaction(session.db, async (transaction) => {
    const existing = await transaction.get(refs.shared)
    if (existing.exists()) throw new Error('世帯データはすでに作成されています。')
    // A missing personal document is created only if there are personal settings or history.
    transaction.set(refs.shared, { revision: 1, ...encodeShared(shared, session.member) })
    if (personal.targets || personal.eaten.length || personal.externalMeals?.length || personal.activityDays?.length || personal.wellness) {
      transaction.set(refs.personal, { revision: 1, json: dataJson(personal, personalLimit) })
    }
  })
}

export async function updateCloudHousehold(session: CloudSession, expected: { shared: number; personal: number }, update: Update) {
  return updateCloudDocuments(session,cloudReferences(session),expected,update)
}

// Shared transaction implementation for the legacy store and the isolated daily-store prototype.
export async function updateCloudDocuments(session: CloudSession, refs: ReturnType<typeof cloudReferences>, expected: { shared: number; personal: number }, update: Update) {
  // Transactions can contact Firestore separately from the snapshot stream.
  await getDocFromServer(refs.shared)
  return runTransaction(session.db, async (transaction) => {
    const [sharedDoc, personalDoc] = await Promise.all([transaction.get(refs.shared), transaction.get(refs.personal)])
    const publicData = sharedDoc.exists() ? sharedDocumentSchema.parse(sharedDoc.data()) : undefined
    const privateData = personalDoc.data()
    if (!publicData || publicData.revision !== expected.shared || (privateData?.revision ?? 0) !== expected.personal) {
      throw new Error('別の端末で更新されました。最新の内容を確認してやり直してください。')
    }
    const shared = decodeShared(publicData)
    const personal = decodePersonal(privateData?.json)
    const current = joinShared(shared, personal, session.member)
    const result = update(current)
    if (result.state === current) return result.message
    const checked = stateSchema.parse(result.state)
    const split = splitSharedState(checked, session.member)
    if (split.shared.members.some((member) => member.id !== session.member &&
      JSON.stringify(member) !== JSON.stringify(shared.members.find((old) => old.id === member.id)))) {
      throw new Error('他のメンバーの食事制約や設定は変更できません。')
    }
    const sharedPayload = encodeShared(split.shared, session.member, publicData)
    const privateJson = dataJson(split.personal, personalLimit)
    const original = encodeShared(shared, session.member, publicData)
    if (sharedPayload.json !== original.json || sharedPayload.m1 !== original.m1 || sharedPayload.m2 !== original.m2) {
      transaction.set(refs.shared, { revision: expected.shared + 1, ...sharedPayload })
    }
    if (privateJson !== dataJson(personal, personalLimit)) transaction.set(refs.personal, { revision: expected.personal + 1, json: privateJson })
    return result.message
  }, { maxAttempts: 3 })
}
