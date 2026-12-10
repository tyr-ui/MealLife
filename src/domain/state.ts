import { z } from 'zod'
import { offerSchema, storeSchema, yen } from './pricing'
import { stockMeasurement } from './units'
import { targetsSchema } from './targets'
import { externalMealsSchema } from './externalMeals'
import { activityDaysSchema } from './activity'
import { wellnessSchema } from './wellness'
import { snackPlansSchema } from './snackPlans'
import { recipeLinkSchema } from './recipeLinks'
import { externalRecipeDraftsSchema } from './externalRecipeDrafts'
import { externalPlanId, externalPlanSchema, resolveSlotRecipe } from './externalPlan'
import { allergens, combineMenu, componentCategories, findRecipe, foodIds, locations, meals, tools, type Allergen, type Meal } from './catalog'

export const statuses = ['home', 'out', 'late', 'off', 'unsure', 'travel'] as const
export const statusLabels: Record<typeof statuses[number], string> = {
  home: '自宅', out: '外食', late: '遅い帰宅', off: '不要', unsure: '未確定', travel: '旅行',
}

const date = z.iso.date()
const quantity = z.number().min(0).max(1_000_000).multipleOf(0.25)
const id = z.uuid()
const memberId = z.enum(['m1', 'm2', 'm3', 'm4', 'm5', 'm6'])
export type MemberId = z.infer<typeof memberId>
export const memberIds = memberId.options

const duration = z.number().int().min(1).max(240)
const portion = z.number().min(0.5).max(3).multipleOf(0.25)
const attendance = z.strictObject({ status: z.enum(statuses), servings: portion })
const recipeId = z.string().refine((value) => !!findRecipe(value), '未知のレシピ')
const primaryId=z.union([recipeId,externalPlanId])
const lotUsage = z.strictObject({ lotId: id, grams: quantity.min(0.25), countId: id.optional() })

export const templateSchema = z.strictObject({
  from: date,
  day: z.number().int().min(0).max(6),
  meal: z.enum(meals),
  plan: attendance.nullable(),
})

const memberSchema = z.strictObject({
  id: memberId,
  active: z.boolean(),
  templates: z.array(templateSchema).max(1250).optional(),
  nutritionTargets: targetsSchema.optional(),
  externalMeals: externalMealsSchema.optional(),
  activityDays: activityDaysSchema.optional(),
  wellness: wellnessSchema.optional(),
  snackPlans: snackPlansSchema.optional(),
  sharingReady: z.boolean().optional(),
  name: z.string().trim().min(1).max(24),
  allergens: z.array(z.enum(allergens)).max(allergens.length),
  excludedFoods: z.array(z.enum(foodIds())).max(foodIds().length),
})

function buildPreparationSchema(review=false){return z.strictObject({
  id,
  actualMinutes: z.number().int().min(1).max(480).optional(),
  at: z.iso.datetime(),
  uses: z.array(lotUsage).min(review?0:1).max(4000),
  people: z.partialRecord(memberId, portion),
  eatenBy: z.array(memberId).max(6),
  expected: z.array(memberId).max(6).optional(),
  locked: z.boolean().optional(),
})}

function buildSlotSchema(review=false){return z.strictObject({
  date,
  meal: z.enum(meals),
  people: z.partialRecord(memberId, attendance),
  guests: z.number().int().min(0).max(8),
  guestsApprovedFor: primaryId.optional(),
  componentIds: z.array(recipeId).max(3).optional(),
  recipeId: primaryId.nullable(),
  externalPlan: externalPlanSchema.optional(),
  fixed: z.boolean(),
  preparation: buildPreparationSchema(review).nullable(),
}).refine(s=>s.externalPlan ? s.recipeId===s.externalPlan.id&&s.meal===s.externalPlan.meal : s.recipeId===null||!!findRecipe(s.recipeId),'外部レシピの保存内容が一致しません。')}
export const slotSchema=buildSlotSchema()

export const lotSchema = z.strictObject({
  id,
  foodId: z.enum(foodIds()),
  grams: quantity.nullable(),
  measured: z.boolean(),
  location: z.enum(locations),
  expiry: z.strictObject({ kind: z.enum(['消費期限', '賞味期限', '目安']), date }).nullable(),
  opened: date.nullable(),
  source: z.enum(['manual', 'purchase']),
  purchase: z.strictObject({
    grams: quantity.min(0.25),
    spent: yen.nullable(),
    storeId: id.nullable(),
  }).optional(),
  countId: id.optional(),
  measurement: stockMeasurement.optional(),
  at: z.iso.datetime(),
})

function buildStateSchema(reviewPartialCooking=false){
 return z.strictObject({
  version: z.literal(1),
  members: z.array(memberSchema).min(1).max(6),
  settings: z.strictObject({
    weekdayMinutes: duration,
    weekendMinutes: duration,
    tools: z.array(z.enum(tools)).max(tools.length),
    roster: z.array(z.strictObject({ from: date, people: z.array(memberId).min(1).max(6) })).max(7300).optional(),
    adaptivePreference: z.boolean().optional(),
    adaptiveCookingTime: z.boolean().optional(),
    plannerWeights: z.partialRecord(z.enum(['nutrition', 'price', 'preference', 'stock', 'time', 'variety']),
      z.number().int().min(0).max(100)).optional(),
    estimatedPrices: z.partialRecord(z.enum(foodIds()), z.number().int().min(0).max(1_000_000)).optional(),
    packs: z.partialRecord(z.enum(foodIds()), quantity.int().min(1)),
  }),
  stores: z.array(storeSchema).max(10).optional(),
  priceOffers: z.array(offerSchema).max(600).optional(),
  recipeLinks: z.array(recipeLinkSchema).max(30).optional(),
  externalRecipeDrafts: externalRecipeDraftsSchema.optional(),
  recipePreferences: z.record(recipeId, z.strictObject({
    favorite: z.boolean(),
    rating: z.number().int().min(1).max(5).nullable(),
  })).optional(),
  slots: z.array(reviewPartialCooking?buildSlotSchema(true):slotSchema).max(30_000),
  lots: z.array(lotSchema).max(20_000),
}).superRefine((state, context) => {
  function issue(message: string) {
    context.addIssue({ code: 'custom', message })
  }

  const members = new Set(state.members.map((member) => member.id))
  const lots = new Map(state.lots.map((lot) => [lot.id, lot]))
  if (members.size !== state.members.length || !state.members.some((member) => member.active)) {
    issue('メンバーの設定が無効です。')
  }
  if (lots.size !== state.lots.length || state.lots.some((lot) => lot.grams === null && lot.measured)) {
    issue('在庫に重複または無効な数量があります。')
  }

  for (const member of state.members) {
    const templates = member.templates ?? []
    if (new Set(templates.map(({ from, day, meal }) => from + ':' + day + ':' + meal)).size !== templates.length) {
      issue('曜日テンプレートに重複があります。')
    }
  }

  const roster = state.settings.roster ?? []
  for (const [index, entry] of roster.entries()) {
    if ((index > 0 && entry.from <= roster[index - 1]!.from) ||
        new Set(entry.people).size !== entry.people.length || entry.people.some((id) => !members.has(id))) {
      issue('世帯の変更履歴が無効です。')
    }
  }

  const stores = new Set((state.stores ?? []).map(({ id }) => id))
  const offers = state.priceOffers ?? []
  if (stores.size !== (state.stores?.length ?? 0) || new Set(offers.map(({ id }) => id)).size !== offers.length ||
      new Set(offers.map((offer) => [offer.storeId, offer.foodId, offer.packGrams, offer.checkedOn].join(':'))).size !== offers.length ||
      offers.some((offer) => !stores.has(offer.storeId)) ||
      state.lots.some((lot) => lot.purchase && (lot.source !== 'purchase' || (lot.purchase.storeId && !stores.has(lot.purchase.storeId))))) {
    issue('店舗・価格または購入履歴に無効な参照があります。')
  }

  const links = state.recipeLinks ?? []
  if (new Set(links.map(({ id }) => id)).size !== links.length || new Set(links.map(({ url }) => new URL(url).href)).size !== links.length) {
    issue('レシピの参照先に重複があります。')
  }

  const slotIds = new Set<string>()
  const cookIds = new Set<string>()
  for (const slot of state.slots) {
    const key = slot.date + ':' + slot.meal
    if (slotIds.has(key) || Object.keys(slot.people).some((id) => !members.has(id as MemberId))) {
      issue('食事予定に重複または無効なメンバーがあります。')
    }
    slotIds.add(key)
    if (slot.guestsApprovedFor && (!slot.guests || slot.guestsApprovedFor !== slot.recipeId)) {
      issue('来客分の確認が無効です。')
    }
    const components = (slot.componentIds ?? []).map((id) => findRecipe(id)?.category)
    if (components.length && (!slot.recipeId || new Set(components).size !== components.length ||
        components.some((category) => !category || !componentCategories.some((value) => value === category)))) {
      issue('副菜・汁物・主食の組み合わせが無効です。')
    }
    if (slot.fixed && !slot.recipeId) issue('固定する料理がありません。')
    if (!slot.preparation) continue

    const { id, uses, people, eatenBy, expected: expectedPeople } = slot.preparation
    const primary = resolveSlotRecipe(slot)
    const recipe = primary && combineMenu(primary, slot.componentIds)
    if (!recipe || !recipe.meals.includes(slot.meal) || cookIds.has(id)
        || Object.keys(people).some((id) => !members.has(id as MemberId))
        || (expectedPeople && (new Set(expectedPeople).size !== expectedPeople.length ||
          expectedPeople.some((id) => !members.has(id)) || Object.keys(people).some((id) => !expectedPeople.includes(id as MemberId))))
        || eatenBy.some((id) => !people[id]) || new Set(eatenBy).size !== eatenBy.length) {
      issue('調理記録が無効です。')
    }
    cookIds.add(id)
    const expected = recipe ? recipeAmounts(recipe.grams, Object.values(people).reduce((total, amount) => total + amount, slot.guests)) : {}
    const used: Record<string, number> = {}
    for (const use of uses) {
      const lot = lots.get(use.lotId)
      if (!lot || lot.grams === null) {
        issue('調理に使った在庫がありません。')
        continue
      }
      used[lot.foodId] = (used[lot.foodId] ?? 0) + use.grams
    }
    if (new Set(uses.map((use) => use.lotId)).size !== uses.length ||
      foodIds().some((food) => reviewPartialCooking ? (used[food] ?? 0) > (expected[food] ?? 0) : (used[food] ?? 0) !== (expected[food] ?? 0))) {
      issue('調理量と在庫の記録が一致しません。')
    }
  }
})
}

// Persistent local/shared data and backups must still satisfy the full-use invariant.
export const stateSchema=buildStateSchema()
// In-memory, fictional review only. Do not use for local/shared storage or import.
export const reviewStateSchema=buildStateSchema(true)

export type State = z.infer<typeof stateSchema>
export type Slot = z.infer<typeof slotSchema>
export type Attendance = z.infer<typeof attendance>
export type Template = z.infer<typeof templateSchema>
export type Lot = z.infer<typeof lotSchema>
export type Member = z.infer<typeof memberSchema>

export function newMember(id: MemberId, index: number, name = `メンバー${index + 1}`): Member {
  return { id, name, active: true, allergens: [], excludedFoods: [] }
}

export function defaultState(): State {
  return {
    version: 1,
    members: [newMember('m1', 0), newMember('m2', 1)],
    settings: { weekdayMinutes: 20, weekendMinutes: 45, tools: [...tools], packs: {} },
    slots: [],
    lots: [],
  }
}

export function getSlot(state: State, date: string, meal: Meal): Slot {
  return state.slots.find((slot) => slot.date === date && slot.meal === meal)
    ?? { date, meal, people: {}, guests: 0, recipeId: null, fixed: false, preparation: null }
}

export function saveSlot(state: State, slot: Slot): State {
  return {
    ...state,
    slots: [...state.slots.filter((item) => item.date !== slot.date || item.meal !== slot.meal), slot],
  }
}

export function getAttendance(slot: Slot, member: Member): Attendance {
  return slot.people[member.id] ?? getTemplate(member, new Date(slot.date + 'T00:00:00Z').getUTCDay(), slot.meal, slot.date)
    ?? { status: slot.meal === 'dinner' ? 'home' : 'off', servings: 1 }
}

export function getTemplate(member: Member, day: number, meal: Meal, date: string) {
  let current: Template | undefined
  for (const template of member.templates ?? []) {
    if (template.day === day && template.meal === meal && template.from <= date && (!current || template.from > current.from)) {
      current = template
    }
  }
  return current?.plan

}

export function membersOn(state: State, date: string) {
  const roster = state.settings.roster?.filter((entry) => entry.from <= date).at(-1)
  return state.members.filter((member) => roster ? roster.people.includes(member.id) : member.active)
}

export function portions(state: State, slot: Slot) {
  const people: Partial<Record<MemberId, number>> = {}
  let reserve = 0
  let late = false
  if (slot.preparation) {
    Object.assign(people, slot.preparation.people)
  } else {
    for (const member of membersOn(state, slot.date)) {
      const plan = getAttendance(slot, member)
      if (plan.status === 'home' || plan.status === 'late') people[member.id] = plan.servings
      if (plan.status === 'late') late = true
      if (plan.status === 'unsure') reserve += plan.servings
    }
  }
  return {
    people, reserve, late,
    total: Object.values(people).reduce((sum, amount) => sum + amount, slot.guests),
  }
}

export function recipeAmounts(grams: Partial<Record<ReturnType<typeof foodIds>[number], number>>, servings: number) {
  return Object.fromEntries(foodIds().flatMap((food) => {
    const amount = grams[food]
    return amount && servings > 0 ? [[food, amount * servings]] : []
  }))
}

export function toggleAllergen(allergens: Allergen[], allergen: Allergen) {
  return allergens.includes(allergen) ? allergens.filter((item) => item !== allergen) : [...allergens, allergen]
}
