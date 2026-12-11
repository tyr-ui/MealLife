import { z } from 'zod'
import { defaultState, newMember, stateSchema, type MemberId, type State } from '../domain/state'
import { targetsSchema } from '../domain/targets'
import { externalMealsSchema } from '../domain/externalMeals'
import { activityDaysSchema } from '../domain/activity'
import { wellnessSchema } from '../domain/wellness'

const privateSchema = z.strictObject({
  targets: targetsSchema.optional(),
  externalMeals: externalMealsSchema.optional(),
  activityDays: activityDaysSchema.optional(),
  wellness: wellnessSchema.optional(),
  eaten: z.array(z.uuid()).max(3500),
})
type Personal = z.infer<typeof privateSchema>
export type HouseholdMember = Extract<MemberId, 'm1' | 'm2'>

export const sharedLimit = 750_000
export const memberLimit = 60_000
export const personalLimit = 150_000
export const sharedDocumentSchema = z.strictObject({
  revision: z.number().int().min(1).max(2_147_483_647),
  json: z.string(),
  m1: z.string(),
  m2: z.string().nullable(),
})
type SharedDocument = z.infer<typeof sharedDocumentSchema>

export function encodeShared(state: State, me: HouseholdMember, current?: SharedDocument) {
  const { members, ...plan } = state
  const first = members.find(({ id }) => id === 'm1')
  const second = members.find(({ id }) => id === 'm2')
  if (!first || !second) throw new Error('2人分の世帯設定が必要です。')
  const m1 = !current || me === 'm1' ? dataJson(first, memberLimit) : current.m1
  let m2 = current?.m2 ?? null
  if (current && me === 'm2' && (second.sharingReady || m2 !== null)) m2 = dataJson(second, memberLimit)
  return { json: dataJson(plan, sharedLimit), m1, m2 }
}

export function splitSharedState(state: State, me: HouseholdMember) {
  const own = state.members.find(({ id }) => id === me)
  if (state.members.length !== 2 || !own || !state.members.every(({ id, active }) => active && (id === 'm1' || id === 'm2'))) {
    throw new Error('共有ベータでは2人の世帯を使います。')
  }
  const personal: Personal = { targets: own.nutritionTargets, externalMeals: own.externalMeals, activityDays: own.activityDays, wellness: own.wellness, eaten: [] }
  const shared = {
    ...state,
    recipeLinks: undefined,
    members: state.members.map((member) => ({ ...member, nutritionTargets: undefined, externalMeals: undefined, activityDays: undefined, wellness: undefined })),
    slots: state.slots.map((slot) => {
      const prep = slot.preparation
      if (!prep) return slot
      const eatenHere = prep.eatenBy.includes(me)
      if (eatenHere) {
        if (!prep.locked) throw new Error('先に共有の調理記録を確定してください。')
        personal.eaten.push(prep.id)
      }
      return { ...slot, preparation: { ...prep, eatenBy: [] } }
    }),
  }
  return { shared, personal }
}

export function migrationState(local: State | undefined, me: HouseholdMember) {
  if (!local) return splitSharedState(defaultState(), me)
  if (local.slots.some(slot => slot.preparation?.untrackedGrams !== undefined)) {
    throw new Error('在庫不足時の調理記録が含まれるため、現在は共有データへコピーできません。元の記録は変更していません。端末内での利用とJSON保存は引き続き可能です。')
  }
  const base = {
    ...local,
    members: local.members.map((member) => ({
      ...newMember(member.id, member.id === 'm1' ? 0 : 1),
      active: member.active,
      snackPlans: member.id === me ? member.snackPlans : undefined,
      nutritionTargets: member.id === me ? member.nutritionTargets : undefined,
      externalMeals: member.id === me ? member.externalMeals : undefined,
      activityDays: member.id === me ? member.activityDays : undefined,
      wellness: member.id === me ? member.wellness : undefined,
    })),
    // Preserve a conservative lock when a previously recorded meal is migrated.
    slots: local.slots.map((slot) => slot.preparation ?
      { ...slot, preparation: { ...slot.preparation, locked: true } } : slot),
  }
  return splitSharedState(base, me)
}

export function decodeShared(value: unknown) {
  const envelope = sharedDocumentSchema.parse(value)
  const plan: unknown = JSON.parse(envelope.json)
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) || 'members' in plan) {
    throw new Error('共有データの形式が現在のアプリに対応していません。')
  }
  const first = JSON.parse(envelope.m1)
  const second = envelope.m2 === null ? newMember('m2', 1) : JSON.parse(envelope.m2)
  const result = stateSchema.safeParse({ ...plan, members: [first, second] })
  if (!result.success || result.data.members.some((member, index) =>
    !member.active || member.id !== (index === 0 ? 'm1' : 'm2') || (member.nutritionTargets !== undefined || member.externalMeals !== undefined || member.activityDays !== undefined || member.wellness !== undefined)) ||
    result.data.recipeLinks !== undefined || result.data.slots.some((slot) => slot.preparation?.eatenBy.length)) {
    throw new Error('共有データの形式が現在のアプリに対応していません。')
  }
  return result.data
}

export function decodePersonal(json?: string): Personal {
  return json ? privateSchema.parse(JSON.parse(json)) : { eaten: [] }
}

export function joinShared(shared: State, personal: Personal, me: HouseholdMember): State {
  const eaten = new Set(personal.eaten)
  return {
    ...shared,
    members: shared.members.map((member) => member.id === me ? { ...member, nutritionTargets: personal.targets, externalMeals: personal.externalMeals, activityDays: personal.activityDays, wellness: personal.wellness } : member),
    slots: shared.slots.map((slot) => {
      const prep = slot.preparation
      return prep && prep.people[me] && eaten.has(prep.id) ? { ...slot, preparation: { ...prep, eatenBy: [me] } } : slot
    }),
  }
}

export function dataJson(value: unknown, limit: number) {
  const json = JSON.stringify(value)
  if (new TextEncoder().encode(json).length > limit) {
    throw new Error('共有ベータの保存上限に達しました。JSONを保存し、運用手順を確認してください。')
  }
  return json
}
