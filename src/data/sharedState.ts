import { z } from 'zod'
import { defaultState, stateSchema, type MemberId, type State } from '../domain/state'
import { targetsSchema } from '../domain/targets'

const privateSchema = z.strictObject({
  targets: targetsSchema.optional(),
  eaten: z.array(z.uuid()).max(3500),
})
type Personal = z.infer<typeof privateSchema>
export type HouseholdMember = Extract<MemberId, 'm1' | 'm2'>

export function splitSharedState(state: State, me: HouseholdMember) {
  const own = state.members.find(({ id }) => id === me)
  if (state.members.length !== 2 || !own || !state.members.every(({ id, active }) => active && (id === 'm1' || id === 'm2'))) {
    throw new Error('共有ベータでは2人の世帯を使います。')
  }
  const personal: Personal = { targets: own.nutritionTargets, eaten: [] }
  const shared = {
    ...state,
    recipeLinks: undefined,
    members: state.members.map((member) => ({ ...member, nutritionTargets: undefined })),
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
  const base = {
    ...local,
    members: local.members.map((member) => member.id === me ? { ...member, sharingReady: false } :
      { ...member, sharingReady: false, allergens: [], excludedFoods: [], nutritionTargets: undefined }),
    // Preserve a conservative lock when a previously recorded meal is migrated.
    slots: local.slots.map((slot) => slot.preparation ?
      { ...slot, preparation: { ...slot.preparation, locked: true } } : slot),
  }
  return splitSharedState(base, me)
}

export function decodeShared(json: string) {
  const result = stateSchema.safeParse(JSON.parse(json))
  if (!result.success || result.data.members.length !== 2 || result.data.members.some((member) =>
    !member.active || (member.id !== 'm1' && member.id !== 'm2') || member.nutritionTargets !== undefined) ||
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
    members: shared.members.map((member) => member.id === me ? { ...member, nutritionTargets: personal.targets } : member),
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
