import { describe, expect, it } from 'vitest'
import { adultReference } from '../src/domain/referenceTargets'
import { evaluateWeek, improvesWeek } from '../src/planner/weekly'
import { stockGrams } from '../src/domain/units'
import { targetDeviation, targetsSchema } from '../src/domain/targets'
import { findRecipe, foodIds, recipes, safetyNotes, type FoodId } from "../src/domain/catalog"
import { addDays, weekStarting } from '../src/domain/dates'
import { cookingStockPreview, finishCooking, recordPurchase, shoppingList, shoppingListText, undoCooking } from '../src/domain/inventory'
import { nutrientAmount, nutritionWeek, totalNutrient } from '../src/domain/nutrition'
import { defaultState, getAttendance, getSlot, portions, saveSlot, stateSchema, type Lot, type State } from '../src/domain/state'
import { availableRecipes, constraints, fillWeek, plannedRecipe, propose, proposeMenu } from '../src/planner/planner'

const monday = '2026-11-23'
const timestamp = '2026-11-23T10:00:00.000Z'
const uuid = (index: number) => 'ed73930f-9120-4fe5-9ef2-' + String(index).padStart(12, '0')

function dinner(state = defaultState()) {
  return saveSlot(state, { ...getSlot(state, monday, 'dinner'), recipeId: 'natto-rice' })
}

function stock(state: State, foodId: Lot['foodId'], grams: Lot['grams'], index: number, expiry?: string): State {
  return {
    ...state, lots: [...state.lots, {
      id: uuid(index), foodId, grams, expiry: expiry ? { date: expiry, kind: '消費期限' } : null,
      measured: grams !== null, at: timestamp, location: '冷蔵', opened: null, source: 'manual',
    }],
  }
}

describe('食事予定と制約', () => {
  it('外食、旅行、未確定、遅い帰宅、来客、弁当の分量を区別する', () => {
    const state = defaultState()
    const slot = getSlot(state, monday, 'dinner')
    expect(portions(state, { ...slot, people: { m1: { status: 'out', servings: 1 } } }).total).toBe(1)
    expect(portions(state, { ...slot, people: { m1: { status: 'out', servings: 1 }, m2: { status: 'out', servings: 1 } } }).total).toBe(0)
    expect(portions(state, { ...slot, guests: 2, people: {
      m1: { status: 'unsure', servings: 1.5 }, m2: { status: 'late', servings: 0.75 },
    } })).toMatchObject({ total: 2.75, reserve: 1.5, late: true })
    expect(portions(state, { ...getSlot(state, monday, 'bento'), people: {
      m1: { status: 'travel', servings: 1 }, m2: { status: 'home', servings: 1 },
    } }).total).toBe(1)
    expect(weekStarting('2026-11-29')).toBe(monday)
  })

  it('固定された料理を保持し、除外と器具・時間制約を緩和しない', () => {
    const state = dinner()
    const slot = getSlot(state, monday, 'dinner')
    const member = state.members[0]!
    const fixed = saveSlot({ ...state, members: [{ ...member, allergens: ['大豆'] }, state.members[1]!] }, { ...slot, fixed: true })
    const result = fillWeek(fixed, monday, monday)
    expect(result.state).toEqual(fillWeek(fixed, monday, monday).state)
    const kept = getSlot(result.state, monday, 'dinner')
    expect(kept.recipeId).toBe('natto-rice')
    expect(plannedRecipe(result.state, kept)).toBeUndefined()
    expect(availableRecipes({ ...fixed, settings: { ...fixed.settings, weekdayMinutes: 1, tools: [] } }, kept)).toEqual([])
  })
})

describe('在庫の取引', () => {
  it('期限切れと不明を割り当てず、日をまたいで同じ在庫を二重利用しない', () => {
    let state = dinner()
    state = saveSlot(state, { ...getSlot(state, '2026-11-24', 'dinner'), recipeId: 'natto-rice' })
    state = stock(stock(stock(state, 'rice', 100, 1, monday), 'rice', 500, 2, '2026-11-22'), 'rice', null, 3)
    expect(shoppingList(state, monday, monday).find((item) => item.foodId === 'rice'))
      .toMatchObject({ needed: 500, pack: 150, packs: 4, grams: 600, unknown: true })
  })

  it('購入後に献立を変更しても在庫を保持し、同じ購入を重複登録しない', () => {
    const original = dinner()
    expect(shoppingList(defaultState(), monday, monday)).toEqual([])
    const state = recordPurchase(original, monday, monday, 'rice', 300, uuid(1), timestamp)
    expect(recordPurchase(state, monday, monday, 'rice', 300, uuid(2), timestamp)).toBe(state)
    const slot = getSlot(state, monday, 'dinner')
    const changed = saveSlot(state, { ...slot, recipeId: 'tomato-tofu' })
    expect(changed.lots).toEqual(state.lots)
    expect(shoppingList(changed, monday, monday).some((item) => item.foodId === 'rice')).toBe(false)
  })

  it('不足が解消した別端末の購入後は、古い概算購入を成功にしない', () => {
    const original = dinner()
    const item = shoppingList(original, monday, monday).find(row => row.foodId === 'rice')!
    const bought = recordPurchase(original, monday, monday, 'rice', item.grams, uuid(1), timestamp, item.needed)
    expect(shoppingList(bought, monday, monday).some(row => row.foodId === 'rice')).toBe(false)
    expect(() => recordPurchase(bought, monday, monday, 'rice', item.grams, uuid(2), timestamp, item.needed))
      .toThrow('不足量が変わりました')
    expect(recordPurchase(bought, monday, monday, 'rice', item.grams, uuid(1), timestamp, item.needed)).toBe(bought)
    expect(recordPurchase(bought, monday, monday, 'rice', item.grams, uuid(2), timestamp)).toBe(bought)
    expect(bought.lots).toHaveLength(1)
  })

  it('少量の調味料を1 gに切り上げず、購入だけをパック単位に丸める', () => {
    const original = defaultState()
    const slot = getSlot(original, monday, 'dinner')
    const state = saveSlot(original, {
      ...slot, recipeId: 'tomato-tofu', people: { m1: { status: 'home', servings: 0.75 }, m2: { status: 'off', servings: 1 } },
    })
    const items = shoppingList(state, monday, monday)
    expect(items.find((item) => item.foodId === 'salt')).toMatchObject({ needed: 0.75, grams: 100 })
    const purchased = items.reduce((next, item, index) =>
      recordPurchase(next, monday, monday, item.foodId, item.grams, uuid(index + 1), timestamp), state)
    const cooked = finishCooking(purchased, getSlot(purchased, monday, 'dinner'), 'tomato-tofu', 0.75, monday, uuid(9), timestamp)
    expect(cooked.lots.find((lot) => lot.foodId === 'salt')?.grams).toBe(99.25)
  })

  it('調理は在庫不足時に記録せず、再実行で減算せず、取消で元の量へ戻す', () => {
    const original = dinner()
    const slot = getSlot(original, monday, 'dinner')
    expect(() => finishCooking(original, slot, 'natto-rice', 2, monday, uuid(1), timestamp)).toThrow('在庫不足')
    const purchased = shoppingList(original, monday, monday).reduce((state, item, index) =>
      recordPurchase(state, monday, monday, item.foodId, item.grams, uuid(index + 1), timestamp), original)
    const cooked = finishCooking(purchased, getSlot(purchased, monday, 'dinner'), 'natto-rice', 2, monday, uuid(9), timestamp)
    const cookedSlot = getSlot(cooked, monday, 'dinner')
    expect(cooked.lots.find((lot) => lot.foodId === 'rice')?.grams).toBe(0)
    expect(finishCooking(cooked, cookedSlot, 'natto-rice', 2, monday, uuid(10), timestamp)).toBe(cooked)
    expect(undoCooking(cooked, cookedSlot, uuid(9)).lots).toEqual(purchased.lots)
    expect(() => undoCooking(cooked, { ...cookedSlot, preparation: { ...cookedSlot.preparation!, eatenBy: ['m1'] } }, uuid(9)))
      .toThrow('食事記録を取り消して')
  })
})

describe('栄養', () => {
  it('炊飯済みの米と可食部の量で計算し、微量・欠損を0にしない', () => {
    expect(nutrientAmount('rice', 'kcal', 150)).toBe(234)
    expect(nutrientAmount('tuna', 'protein', 70)).toBeCloseTo(11.2)
    expect(nutrientAmount('rice', 'vitaminC', 150)).toBe(0)
    expect(nutrientAmount('rice', 'zinc', 150)).toBeCloseTo(0.9)
    expect(nutrientAmount('yogurt', 'iron', 100)).toBeNull()
    const recipe = findRecipe('natto-rice')!
    expect(totalNutrient([{ recipe, servings: 1.5 }], 'kcal').value)
      .toBeCloseTo(totalNutrient([{ recipe, servings: 1 }], 'kcal').value! * 1.5)
  })

  it('予定と記録を分離し、外食を未記録として扱う', () => {
    const initial = dinner()
    const slot = getSlot(initial, monday, 'dinner')
    const state = saveSlot(initial, { ...slot, people: { m2: { status: 'out', servings: 1 } } })
    expect(nutritionWeek(state, monday, monday, state.members[1]!))
      .toMatchObject({ actual: [], planned: [], due: 1, unrecorded: 1 })
    expect(nutritionWeek(state, monday, monday, state.members[0]!))
      .toMatchObject({ actual: [], planned: [{ servings: 1 }], due: 1, unrecorded: 1 })
    const purchased = shoppingList(state, monday, monday).reduce((next, item, index) =>
      recordPurchase(next, monday, monday, item.foodId, item.grams, uuid(index + 1), timestamp), state)
    const cooked = finishCooking(purchased, getSlot(purchased, monday, 'dinner'), 'natto-rice', 1, monday, uuid(9), timestamp)
    expect(nutritionWeek(cooked, monday, monday, state.members[1]!))
      .toMatchObject({ actual: [], planned: [], due: 1, unrecorded: 1 })
  })
})

describe('初期版の回帰テスト', () => {
  it('2週先の買い物リストは直前の週が空でも、表示週より前の不足を明示する', () => {
    const following = '2026-11-30'
    const target = '2026-12-07'
    const original = dinner()
    const planned = saveSlot(original, { ...getSlot(original, target, 'dinner'), recipeId: 'natto-rice' })
    expect(shoppingList(planned, following, monday)).toEqual([])
    const items = shoppingList(planned, target, monday)
    expect(items.find(item => item.foodId === 'rice')).toMatchObject({ needed: 600, previous: 300, packs: 4 })
    expect(shoppingListText(items, target, monday)).toContain('不足 600 g、表示週より前の不足 300 g を含む')
  })
  it('週をまたぐ在庫割当と同じパック数の古い見積を区別する', () => {
    const following = '2026-11-30'
    const original = dinner()
    const twoWeeks = saveSlot(original, { ...getSlot(original, following, 'dinner'), recipeId: 'natto-rice' })
    const quoted = stock(twoWeeks, 'rice', 100, 1)
    const next = shoppingList(quoted, following, monday).find((item) => item.foodId === 'rice')!
    expect(next).toMatchObject({ needed: 500, previous: 200, grams: 600 })
    const changed = stock(quoted, 'rice', 25, 2)
    expect(() => recordPurchase(changed, following, monday, 'rice', next.grams, uuid(3), timestamp, next.needed)).toThrow('不足量が変わりました')
    const bought = recordPurchase(quoted, following, monday, 'rice', next.grams, uuid(3), timestamp, next.needed)
    expect(shoppingList(bought, following, monday).find((item) => item.foodId === 'rice')).toBeUndefined()
    expect(shoppingList(bought, monday, monday).find((item) => item.foodId === 'rice')).toBeUndefined()
  })

  it('人数が同じでも参加者が変わった古い調理操作を拒否する', () => {
    const original = dinner()
    const slot = { ...getSlot(original, monday, 'dinner'), people: { m1: { status: 'out' as const, servings: 1 } } }
    expect(() => finishCooking(original, slot, 'natto-rice', 1, monday, uuid(9), timestamp, { m1: 1 })).toThrow('献立や分量が変わりました')
  })

  it('来客が確認された料理だけを仕入れと調理に含める', () => {
    const state = dinner()
    const slot = { ...getSlot(state, monday, 'dinner'), guests: 1 }
    expect(plannedRecipe(state, slot)).toBeUndefined()
    expect(() => finishCooking(state, slot, 'natto-rice', 3, monday, uuid(9), timestamp)).toThrow('献立や分量')
    expect(plannedRecipe(state, { ...slot, guestsApprovedFor: 'natto-rice' })?.id).toBe('natto-rice')
  })

  it('在庫補正後の調理取消を止め、過去の対象人数は世帯変更で書き換えない', () => {
    const original = dinner()
    const purchased = shoppingList(original, monday, monday).reduce((next, item, index) =>
      recordPurchase(next, monday, monday, item.foodId, item.grams, uuid(index + 1), timestamp), original)
    const cooked = finishCooking(purchased, getSlot(purchased, monday, 'dinner'), 'natto-rice', 2, monday, uuid(9), timestamp)
    const changed = {
      ...cooked,
      members: cooked.members.map((member) => member.id === 'm2' ? { ...member, active: false } : member),
      settings: { ...cooked.settings, roster: [
        { from: '0001-01-01', people: ['m1', 'm2'] as const },
        { from: '2026-11-25', people: ['m1'] as const },
      ].map((entry) => ({ ...entry, people: [...entry.people] })) },
      lots: cooked.lots.map((lot) => lot.foodId === 'rice' ? { ...lot, grams: 300, countId: uuid(10) } : lot),
    }
    expect(() => undoCooking(changed, getSlot(changed, monday, 'dinner'), uuid(9))).toThrow('在庫量が補正')
    expect(nutritionWeek(changed, monday, '2026-11-25', changed.members[1]!).due).toBe(2)
  })
})

describe('家庭料理カタログと組み合わせ', () => {
  it('料理ID、食材ID、分量、手順、加熱説明を検証する', () => {
    const indexed = new Set<string>()
    for (const recipe of recipes) {
      expect(indexed.has(recipe.id)).toBe(false)
      indexed.add(recipe.id)
      expect(recipe.steps.every((step) => step.length > 0)).toBe(true)
      expect(recipe.steps.length).toBeGreaterThan(0)
      expect(recipe.minutes).toBeGreaterThan(0)
      for (const [ingredient, amount] of Object.entries(recipe.grams)) {
        expect(foodIds().includes(ingredient as FoodId)).toBe(true)
        expect(Number.isInteger(amount) && amount > 0).toBe(true)
        expect(nutrientAmount(ingredient as FoodId, 'kcal', 100)).not.toBeNull()
      }
    }
    expect(indexed.size).toBe(106)
    expect(foodIds().length).toBe(55)
    expect(safetyNotes(findRecipe('pork-ginger')!).join(' ')).toContain('75℃で1分間')
    expect(safetyNotes(findRecipe('egg-omelet')!).join(' ')).toContain('白身と黄身')
    expect(nutrientAmount('chickenBreast', 'protein', 100)).toBeCloseTo(23.3)
  })

  it('全料理の分量を購入・調理に反映し、副菜のアレルギーを検査する', () => {
    const original = dinner()
    const slot = { ...getSlot(original, monday, 'dinner'), recipeId: 'salmon-shio', componentIds: ['plain-rice'] }
    const plan = saveSlot(original, slot)
    const combined = plannedRecipe(plan, slot)!
    expect(combined.grams).toMatchObject({ salmon: 120, rice: 150 })
    const purchased = shoppingList(plan, monday, monday).reduce((next, item, index) =>
      recordPurchase(next, monday, monday, item.foodId, item.grams, uuid(index + 1), timestamp), plan)
    expect(() => finishCooking(purchased, slot, 'salmon-shio', 2, monday, uuid(9), timestamp)).toThrow('分量が変わりました')
    const cooked = finishCooking(purchased, slot, 'salmon-shio', 2, monday, uuid(9), timestamp, undefined, ['plain-rice'])
    expect(stateSchema.safeParse(cooked).success).toBe(true)
    expect(cooked.lots.find(({ foodId }) => foodId === 'rice')?.grams).toBe(0)
    const excluded = { ...plan, members: [{ ...plan.members[0]!, allergens: ['ごま' as const] }, plan.members[1]!] }
    expect(plannedRecipe(excluded, { ...slot, componentIds: ['nori-rice'] })).toBeUndefined()
  })
})

describe('週間献立の実用設定', () => {
  it('曜日テンプレートは適用日と食事区分が一致し、日付個別の予定を優先する', () => {
    const state = defaultState()
    const member = { ...state.members[0]!, templates: [
      { from: monday, day: 1, meal: 'dinner' as const, plan: { status: 'out' as const, servings: 1 } },
    ] }
    expect(getAttendance(getSlot(state, '2026-11-16', 'dinner'), member).status).toBe('home')
    expect(getAttendance(getSlot(state, monday, 'dinner'), member).status).toBe('out')
    expect(getAttendance({ ...getSlot(state, monday, 'dinner'), people: { m1: { status: 'late', servings: 1.5 } } }, member))
      .toEqual({ status: 'late', servings: 1.5 })
  })

  it('単位換算を根拠付きで行い、換算根拠がない単位を拒否する', () => {
    expect(stockGrams('oil', 100, 'ml')).toMatchObject({ grams: 91, measurement: { source: 'mext' } })
    expect(stockGrams('egg', 3, '個', 50)).toMatchObject({ grams: 150 })
    expect(() => stockGrams('egg', 3, '個')).toThrow('1単位当たり')
    expect(() => stockGrams('oil', 0.01, 'ml')).toThrow('小さすぎます')
  })

  it('登録した栄養の上限と目標範囲を区別する', () => {
    expect(targetDeviation({ kind: 'max', max: 5 }, 12, 2)).toBeCloseTo(0.2)
    expect(targetDeviation({ kind: 'range', min: 10, max: 20 }, 15)).toBe(0)
    expect(targetsSchema.safeParse({ salt: { kind: 'range', min: 7, max: 6 } }).success).toBe(false)
  })

  it('使い切り候補を優先し、除外設定が在庫や好みより先に適用される', () => {
    const state = defaultState()
    state.lots = stock(stock(state, 'salmon', 240, 1, monday), 'canola', 12, 2, monday).lots
    state.lots = stock(state, 'salt', 4, 3, monday).lots
    const slot = getSlot(state, monday, 'dinner')
    expect(propose(state, slot)?.id).toBe('salmon-shio')
    state.members[0]!.allergens = ['魚']
    expect(propose(state, slot)?.id).not.toBe('salmon-shio')
  })
})

describe('組み合わせ生成と週間評価', () => {
  it('祝休日の空き枠を組み合わせ、既存料理と厳格な制約を守る', () => {
    const sunday = '2026-11-29'
    const state = defaultState()
    state.settings.weekendMinutes = 60
    state.members[0]!.allergens = ['魚', '卵']
    state.recipePreferences = { 'pork-ginger': { favorite: true, rating: 5 } }
    const saturday = '2026-11-28'
    const original = saveSlot(state, { ...getSlot(state, saturday, 'dinner'), recipeId: 'natto-rice', fixed: true })
    const result = fillWeek(original, monday, saturday)
    const slot = getSlot(result.state, sunday, 'dinner')
    const primary = findRecipe(slot.recipeId)!
    expect(primary.id).toBe('pork-ginger')
    expect(slot.componentIds?.map((id) => findRecipe(id)?.category).sort()).toEqual(['side', 'soup', 'staple'])
    expect(constraints(result.state, slot, primary)).toEqual([])
    expect(getSlot(result.state, saturday, 'dinner')).toMatchObject({ recipeId: 'natto-rice', fixed: true })
    expect(fillWeek(original, monday, saturday).state).toEqual(result.state)
  })

  it('週合計が上限内でも、同じ日の上限超過を検出する', () => {
    const state = defaultState()
    state.members[0]!.nutritionTargets = { salt: { kind: 'max', max: 1.1 } }
    const slots = [
      { ...getSlot(state, monday, 'dinner'), recipeId: 'salmon-shio' },
      { ...getSlot(state, monday, 'lunch'), recipeId: 'salmon-shio', people: { m1: { status: 'home' as const, servings: 1 } } },
    ]
    state.slots = slots
    const entries = slots.map((slot) => ({ slot, recipe: plannedRecipe(state, slot)! }))
    const result = evaluateWeek(state, entries, monday, monday)
    expect(result.dailyExcess).toBeGreaterThan(0)
    const alerts = nutritionWeek(state, monday, monday, state.members[0]!).dailyLimitAlerts
    expect(alerts).toMatchObject([{ date: monday, nutrient: 'salt', limit: 1.1 }])
    expect(improvesWeek({ ...result, cost: 0, unknownMeasurements: 1 }, { ...result, cost: null })).toBe(false)
  })

  it('同じ日の予定を足した上で、個別には上限内の料理でも超過する組み合わせを提案しない', () => {
    const state = defaultState()
    const salmon = findRecipe('salmon-shio')!
    const servingSalt = totalNutrient([{ recipe: salmon, servings: 1 }], 'salt').value!
    const cap = servingSalt * 1.5
    state.members[0]!.nutritionTargets = { salt: { kind: 'max', max: cap } }
    state.settings.plannerWeights = { nutrition: 0, price: 0, stock: 0, time: 0, variety: 0, preference: 100 }
    state.recipePreferences = { [salmon.id]: { favorite: true, rating: 5 } }
    const lunch = {
      ...getSlot(state, monday, 'lunch'), recipeId: salmon.id,
      people: { m1: { status: 'home' as const, servings: 1 } },
    }
    const slot = getSlot(state, monday, 'dinner')
    expect(propose(state, slot)?.id).toBe(salmon.id)
    const planned = saveSlot(state, lunch)
    const alternative = propose(planned, slot)
    expect(alternative).toBeDefined()
    expect(alternative?.id).not.toBe(salmon.id)
    const filled = fillWeek(planned, monday, monday).state
    expect(getSlot(filled, monday, 'dinner').recipeId).toBe(alternative?.id)
    expect(nutritionWeek(filled, monday, monday, state.members[0]!).dailyLimitAlerts).toEqual([])
  })

  it('週間の超過と費用が減っても、他の日の上限を新たに超える変更を拒否する', () => {
    const state = defaultState()
    const recipe = findRecipe('salmon-shio')!
    const servingSalt = totalNutrient([{ recipe, servings: 1 }], 'salt').value!
    state.members[0]!.nutritionTargets = { salt: { kind: 'max', max: servingSalt / 2 } }
    const tuesday = addDays(monday, 1)
    const entry = (date: string, meal: 'lunch' | 'dinner') => ({ recipe, slot: {
      ...getSlot(state, date, meal), recipeId: recipe.id,
      people: { m1: { status: 'home' as const, servings: 1 } },
    } })
    const current = evaluateWeek(state, [entry(monday, 'lunch'), entry(monday, 'dinner')], monday, monday)
    const candidate = evaluateWeek(state, [entry(tuesday, 'dinner')], monday, monday)
    expect(candidate.dailyExcess).toBeLessThan(current.dailyExcess)
    expect(improvesWeek({ ...candidate, points: current.points + 1, cost: 0 }, { ...current, cost: 1000 })).toBe(false)
  })
})

it('成人の参考値を2025年版の年齢・性別区分から取得する', () => {
  expect(adultReference('18〜29歳', '男性')).toEqual({ protein: 65, fiber: 20, calcium: 800 })
  expect(adultReference('65〜74歳', '男性')).toEqual({ protein: 60, fiber: 21, calcium: 750 })
  expect(adultReference('75歳以上', '女性')).toEqual({ protein: 50, fiber: 17, calcium: 600 })
  expect(adultReference('', '女性')).toBeUndefined()
})

import {externalTotal,combinedTotal,externalMealsSchema,type ExternalMeal} from '../src/domain/externalMeals'
import {splitSharedState,joinShared,decodeShared,encodeShared} from '../src/data/sharedState'
it('外食の未入力を0と扱わず、個人記録を共有文書から除外する',()=>{
 const meal:ExternalMeal={id:uuid(91),date:monday,title:'架空外食',kind:'restaurant',accuracy:'label',amounts:{kcal:600,protein:20,salt:0}};
 const missing:ExternalMeal={...meal,id:uuid(92),amounts:{kcal:100}};
 expect(externalTotal([meal,missing],'protein')).toEqual({value:20,missing:1});expect(externalTotal([meal],'salt')).toEqual({value:0,missing:0});expect(externalTotal([missing],'fat')).toEqual({value:null,missing:1});expect(combinedTotal({value:null,missing:0},externalTotal([meal],'kcal'))).toEqual({value:600,missing:0});expect(externalMealsSchema.safeParse([meal,meal]).success).toBe(false);
 const state=defaultState();state.members[0]!.externalMeals=[meal];state.members[1]!.externalMeals=[missing];const split=splitSharedState(state,'m1');expect(split.personal.externalMeals).toEqual([meal]);expect(JSON.stringify(split.shared)).not.toContain('架空外食');const encoded={revision:1,...encodeShared(split.shared,'m1')};const publicState=decodeShared(encoded);expect(joinShared(publicState,split.personal,'m1').members[0]!.externalMeals).toEqual([meal]);expect(joinShared(publicState,{eaten:[]},'m2').members[0]!.externalMeals).toBeUndefined();
});

import {scoreContext,scoreRecipe} from '../src/planner/score'
it('本人の外食を日別上限・提案・週間評価に反映し、他日や未来の記録を混入しない',()=>{
 const state=defaultState(), recipe=findRecipe('salmon-shio')!,slot=getSlot(state,monday,'dinner');
 const salt=totalNutrient([{recipe,servings:1}],'salt').value!;
 const cap=salt*1.5;
 state.members[0]!.nutritionTargets={salt:{kind:'max',max:cap}};
 state.settings.plannerWeights={nutrition:0,price:0,stock:0,time:0,variety:0,preference:100};
 state.recipePreferences={[recipe.id]:{favorite:true,rating:5}};
 expect(propose(state,slot)?.id).toBe(recipe.id);
 const meal:ExternalMeal={id:uuid(93),date:monday,title:'架空の昼食',kind:'restaurant',accuracy:'label',amounts:{salt}};
 state.members[0]!.externalMeals=[meal];
 expect(scoreRecipe(state,slot,recipe,scoreContext(state,slot,[],monday)).dailyExcess).toBeGreaterThan(0);
 expect(propose(state,slot)?.id).not.toBe(recipe.id);
 const selected={...slot,recipeId:recipe.id},planned=saveSlot(state,selected);
 expect(nutritionWeek(planned,monday,monday,planned.members[0]!).dailyLimitAlerts).toMatchObject([{date:monday,nutrient:'salt',limit:cap}]);
 expect(evaluateWeek(planned,[{slot:selected,recipe}],monday,monday).dailyExcess).toBeGreaterThan(0);
 expect(nutritionWeek(planned,monday,monday,planned.members[1]!).dailyLimitAlerts).toEqual([]);
 state.members[0]!.externalMeals=[{...meal,date:addDays(monday,1)}];
 expect(propose(state,slot,false,monday)?.id).toBe(recipe.id);
 state.members[0]!.externalMeals=[{...meal,amounts:{}}];
 expect(evaluateWeek(state,[{slot:selected,recipe}],monday,monday).unknownMeasurements).toBe(1);
});
it('外食のエネルギーが判明した場合だけ当日の目標に対する候補評価を変える',()=>{
 const state=defaultState(), recipe=findRecipe('natto-rice')!,slot=getSlot(state,monday,'dinner');
 const kcal=totalNutrient([{recipe,servings:1}],'kcal').value!;
 state.members[0]!.nutritionTargets={kcal:{kind:'min',min:kcal*2}};
 const stats=()=>scoreRecipe(state,slot,recipe,scoreContext(state,slot,[],monday)).nutrition;
 expect(stats()).toBeGreaterThan(0.5);
 const meal:ExternalMeal={id:uuid(94),date:monday,title:'架空間食',kind:'snack',accuracy:'estimate',amounts:{kcal:kcal*2}};
 state.members[0]!.externalMeals=[meal];expect(stats()).toBeCloseTo(0.5);
 state.members[0]!.externalMeals=[{...meal,amounts:{}}];expect(stats()).toBeCloseTo(0.5);
});

import {activityTarget,periodTarget,activityDaysSchema} from '../src/domain/activity'
it('活動日だけ本人が指定した追加目標を反映し、上限のみ・他栄養素・他人は変えない',()=>{
 const state=defaultState(),member=state.members[0]!,tomorrow=addDays(monday,1);
 member.nutritionTargets={kcal:{kind:'range',min:2000,max:2200},protein:{kind:'min',min:80},salt:{kind:'max',max:6}};
 member.activityDays=[{date:monday,kind:'training',extraKcal:300}];
 expect(activityTarget(member,'kcal',monday)).toEqual({kind:'range',min:2300,max:2500});
 expect(activityTarget(member,'kcal',tomorrow)).toEqual(member.nutritionTargets.kcal);
 expect(periodTarget(member,'kcal',[monday,tomorrow])).toEqual({kind:'range',min:2150,max:2350});
 expect(activityTarget(member,'protein',monday)).toEqual(member.nutritionTargets.protein);
 expect(activityTarget(state.members[1]!,'kcal',monday)).toBeUndefined();
 expect(activityTarget({...member,nutritionTargets:{kcal:{kind:'max',max:2200}}},'kcal',monday)).toEqual({kind:'max',max:2200});
 expect(activityDaysSchema.safeParse([...member.activityDays,...member.activityDays]).success).toBe(false);
 expect(activityDaysSchema.safeParse([{date:monday,kind:'training',extraKcal:-1}]).success).toBe(false);
 const split=splitSharedState(state,'m1');
 expect(JSON.stringify(split.shared)).not.toContain('activityDays');
 expect(joinShared(decodeShared({revision:1,...encodeShared(split.shared,'m1')}),split.personal,'m1').members[0]!.activityDays).toEqual(member.activityDays);
});
it('活動日のエネルギー範囲が候補の上限評価と日別警告に反映される',()=>{
 const state=defaultState(),member=state.members[0]!,recipe=findRecipe('natto-rice')!,slot=getSlot(state,monday,'dinner');
 const kcal=totalNutrient([{recipe,servings:1}],'kcal').value!;
 member.nutritionTargets={kcal:{kind:'range',min:kcal/4,max:kcal/2}};
 const stats=()=>scoreRecipe(state,slot,recipe,scoreContext(state,slot,[],monday));
 expect(stats().dailyExcess).toBeGreaterThan(0);
 member.activityDays=[{date:monday,kind:'training',extraKcal:Math.ceil(kcal/2)}];
 expect(stats().dailyExcess).toBe(0);
 const selected={...slot,recipeId:recipe.id},planned=saveSlot(state,selected);
 expect(nutritionWeek(planned,monday,monday,member).dailyLimitAlerts).toEqual([]);
 expect(evaluateWeek(planned,[{slot:selected,recipe}],monday,monday).dailyExcess).toBe(0);
});

import {wellnessSchema,putWeight,weightSummary} from '../src/domain/wellness'
it('PFCの目標を既存の栄養目標と同様に検証し、脂質上限を候補評価に反映する',()=>{
 expect(targetsSchema.safeParse({fat:{kind:'max',max:70},carb:{kind:'range',min:200,max:350}}).success).toBe(true);
 expect(targetsSchema.safeParse({fat:{kind:'range',min:80,max:50}}).success).toBe(false);
 const state=defaultState(),slot=getSlot(state,monday,'dinner'),recipe=findRecipe('natto-rice')!;
 const amount=totalNutrient([{recipe,servings:1}],'fat').value!;
 expect(amount).toBeGreaterThan(0);
 state.members[0]!.nutritionTargets={fat:{kind:'max',max:amount/2}};
 expect(scoreRecipe(state,slot,recipe,scoreContext(state,slot,[],monday)).dailyExcess).toBeGreaterThan(0);
});
it('体重記録は日別に置換し、十分な記録がある場合だけ7日平均を比較する',()=>{
 let profile=wellnessSchema.parse({goal:'muscle',targetKg:60,weights:[]});
 for(const [offset,kg] of [[-13,55],[-10,55],[-7,55],[-6,56],[-3,56],[0,56]] as const)profile=putWeight(profile,{date:addDays(monday,offset),kg});
 expect(weightSummary(profile.weights,monday)).toMatchObject({current:56,previous:55,change:1});
 expect(weightSummary(profile.weights.slice(-2),monday).change).toBeNull();
 profile=putWeight(profile,{date:monday,kg:56.5});
 expect(profile.weights).toHaveLength(6);
 expect(weightSummary(profile.weights,monday).latest?.kg).toBe(56.5);
 expect(wellnessSchema.safeParse({...profile,weights:[...profile.weights,profile.weights[0]]}).success).toBe(false);
 const state=defaultState();state.members[0]!.wellness=profile;
 const split=splitSharedState(state,'m1');expect(JSON.stringify(split.shared)).not.toContain('wellness');
 const pub=decodeShared({revision:1,...encodeShared(split.shared,'m1')});
 expect(joinShared(pub,split.personal,'m1').members[0]!.wellness).toEqual(profile);
 expect(joinShared(pub,{eaten:[]},'m2').members[0]!.wellness).toBeUndefined();
});

import {estimateEnergy,portionSuggestion} from '../src/domain/energyEstimate'
it('成人の安静時・維持エネルギーは参考値で、入力範囲外を拒否する',()=>{
 const input={age:30,heightCm:170,weightKg:60,coefficient:'male',factor:1.5}
 expect(estimateEnergy(input)).toEqual({resting:1518,maintenance:2300})
 expect(estimateEnergy({...input,coefficient:'female'})?.resting).toBe(1352)
 expect(estimateEnergy({...input,age:17})).toBeUndefined()
 expect(estimateEnergy({...input,factor:3})).toBeUndefined()
});
it('料理全体の分量を0.25人前単位で試算し、範囲外を明示する',()=>{
 const recipe=findRecipe('natto-rice')!,kcal=totalNutrient([{recipe,servings:1}],'kcal').value!;
 expect(portionSuggestion(recipe,kcal*1.5)).toMatchObject({servings:1.5,limited:false})
 expect(portionSuggestion(recipe,kcal*0.25)).toMatchObject({servings:0.5,limited:true})
 expect(portionSuggestion(recipe,0)).toBeUndefined()
 expect(portionSuggestion(recipe,kcal*1.5)?.protein).toBeCloseTo(totalNutrient([{recipe,servings:1.5}],'protein').value!)
});

it('追加の日常料理を検索・組み合わせ・食材量・栄養計算に利用できる',()=>{
 const state=defaultState(),slot=getSlot(state,monday,'dinner');
 const main=findRecipe('chicken-breast-vinegar')!;
 const selected={...slot,recipeId:main.id,componentIds:['cabbage-vinegar-side','plain-rice']};
 const menu=plannedRecipe({...state,settings:{...state.settings,weekdayMinutes:60}},selected)!;
 expect(menu.grams).toMatchObject({chickenBreast:130,cabbage:85,rice:150});
 expect(totalNutrient([{recipe:menu,servings:2}],'kcal').value).toBeGreaterThan(0);
 const excluded={...state,members:[{...state.members[0]!,allergens:['鶏肉' as const]},state.members[1]!]};
 expect(availableRecipes(excluded,slot).some(r=>r.id===main.id)).toBe(false);
 expect(findRecipe('tuna-egg-toast-style')?.meals).toContain('breakfast');
 expect(findRecipe('chicken-rice-bowl')?.category).toBeUndefined();
});

import {stockRecipeCandidates} from '../src/planner/stockFinder'
import {addSnackPlans} from '../src/domain/snackPlans'
it('在庫候補は前の献立・期限切れ・量不明・除外食材を考慮する',()=>{
 let state=defaultState()
 const slot=getSlot(state,monday,'dinner')
 state=stock(stock(stock(stock(state,'rice',300,211,monday),'natto',80,212,monday),'tomato',200,213,monday),'soy',8,214,monday)
 const find=(s:State,onlyStock=false)=>stockRecipeCandidates(s,slot,monday,['natto'],onlyStock).find(r=>r.recipe.id==='natto-rice')
 expect(find(state,true)?.missing).toEqual([])
 state=saveSlot(state,{...getSlot(state,monday,'lunch'),recipeId:'natto-rice',people:{m1:{status:'home',servings:1},m2:{status:'off',servings:1}}})
 state=stock(stock(state,'rice',999,215,'2026-11-22'),'rice',null,216)
 expect(find(state,true)).toBeUndefined()
 expect(find(state)?.missing.find(r=>r.food==='rice')).toMatchObject({missing:150,unknown:true})
 expect(stockRecipeCandidates({...state,members:[{...state.members[0]!,allergens:['大豆']},state.members[1]!]},slot,monday,['natto'])).toEqual([])
 expect(stockRecipeCandidates(state,{...slot,fixed:true},monday)).toEqual([])
 expect(stockRecipeCandidates(state,{...slot,guests:1},monday)).toEqual([])
});

it('在庫料理検索は前日までの補食予定を予約し、同日の後順位予定は二重に差し引かない',()=>{
 const tomorrow=addDays(monday,1)
 let state=stock(stock(stock(stock(defaultState(),'rice',300,217,tomorrow),'natto',80,218,tomorrow),'tomato',200,219,tomorrow),'soy',8,220,tomorrow)
 const slot=getSlot(state,tomorrow,'dinner')
 const find=(s:State,onlyStock=false)=>stockRecipeCandidates(s,slot,monday,['natto'],onlyStock).find(r=>r.recipe.id==='natto-rice')
 expect(find(state,true)?.missing).toEqual([])
 const sameDay=addSnackPlans(state,'m1','rice',100,[tomorrow],monday)
 expect(find(sameDay,true)?.missing).toEqual([])
 state=addSnackPlans(state,'m1','rice',100,[monday],monday)
 const original=JSON.stringify(state)
 expect(find(state,true)).toBeUndefined()
 expect(find(state)?.missing.find(r=>r.food==='rice')).toMatchObject({missing:100,unknown:false})
 expect(JSON.stringify(state)).toBe(original)
 const excluded={...state,members:state.members.map(m=>m.id==='m1'?{...m,excludedFoods:['rice' as const]}:m)}
 expect(stockRecipeCandidates(excluded,slot,monday,['natto'])).toEqual([])
})

import {expiryForecast} from '../src/domain/inventory'
it('期限予測は期限前の予定割当だけを数え、実在庫を更新しない',()=>{
 let state=dinner()
 state=stock(stock(stock(stock(stock(state,'rice',400,301,monday),'rice',999,302,addDays(monday,-1)),'natto',null,303,monday),'tomato',200,304,addDays(monday,6)),'rice',100,305,addDays(monday,7))
 state=saveSlot(state,{...getSlot(state,addDays(monday,1),'dinner'),recipeId:'natto-rice'})
 const before=JSON.stringify(state)
 const rows=expiryForecast(state,monday)
 expect(rows.find(r=>r.lot.id===uuid(301))).toMatchObject({left:100,assigned:300,passed:false})
 expect(rows.find(r=>r.lot.id===uuid(302))).toMatchObject({left:999,assigned:0,passed:true})
 expect(rows.find(r=>r.lot.id===uuid(303))).toMatchObject({left:null,assigned:null})
 expect(rows.find(r=>r.lot.id===uuid(304))).toMatchObject({left:0,assigned:200})
 expect(rows.some(r=>r.lot.id===uuid(305))).toBe(false)
 expect(JSON.stringify(state)).toBe(before)
});
it('期限優先は使用可能な期限間近のロットのみ数え、除外条件を維持する',()=>{
 const state=stock(stock(defaultState(),'rice',300,311,monday),'rice',500,312,addDays(monday,-1))
 const slot=getSlot(state,monday,'dinner')
 const rows=stockRecipeCandidates(state,slot,monday,[],false,true)
 expect(rows.find(r=>r.recipe.id==='natto-rice')?.urgentUsed).toBe(300)
 expect(rows.find(r=>r.recipe.id==='salmon-shio')?.urgentUsed).toBe(0)
 expect(stockRecipeCandidates({...state,members:[{...state.members[0]!,allergens:['大豆']},state.members[1]!]},slot,monday,[],false,true).some(r=>r.recipe.id==='natto-rice')).toBe(false)
});

import {ingredientMatches} from '../src/domain/ingredientAlternatives'
it('代替候補は明示した時だけ別食材を検索し、同じ食材を重複充足しない',()=>{
 const recipe=findRecipe('chicken-teriyaki')!
 expect(ingredientMatches(recipe,['chickenBreast'])).toBeUndefined()
 expect(ingredientMatches(recipe,['chickenBreast'],true)).toEqual([{requested:'chickenBreast',actual:'chickenThigh'}])
 expect(ingredientMatches(recipe,['chickenBreast','chickenThigh'],true)).toBeUndefined()
 expect(ingredientMatches(recipe,['chickenThigh'],true)).toEqual([])
 expect(ingredientMatches(recipe,['pork'],true)).toBeUndefined()
 const state=stock(defaultState(),'chickenThigh',300,401,monday),slot=getSlot(state,monday,'dinner')
 expect(stockRecipeCandidates(state,slot,monday,['chickenBreast']).some(r=>r.recipe.id===recipe.id)).toBe(false)
 const candidate=stockRecipeCandidates(state,slot,monday,['chickenBreast'],false,false,true).find(r=>r.recipe.id===recipe.id)
 expect(candidate?.substitutions).toEqual([{requested:'chickenBreast',actual:'chickenThigh'}])
 expect(candidate?.ingredients.find(r=>r.food==='chickenThigh')).toMatchObject({needed:260,missing:0})
 const excluded={...state,members:[{...state.members[0]!,excludedFoods:['chickenThigh' as const]},state.members[1]!]}
 expect(stockRecipeCandidates(excluded,slot,monday,['chickenBreast'],false,false,true).some(r=>r.recipe.id===recipe.id)).toBe(false)
 const allergic={...state,members:[{...state.members[0]!,allergens:['鶏肉' as const]},state.members[1]!]}
 expect(stockRecipeCandidates(allergic,slot,monday,['chickenBreast'],false,false,true)).toEqual([])
});

import {timedPurchaseOptions,timedRecipeOffers} from '../src/domain/timedPrices'
import type {Offer,Store} from '../src/domain/pricing'
it('期限付き価格は現在有効な確認済み価格だけを使い、以前の同量価格と差を比較する',()=>{
 const store:Store={id:uuid(501),name:'架空店',channel:'store',minimum:0,deliveryFee:0,freeDeliveryAt:null,serviceFee:0,extraMembership:0,transport:0,minutes:10,deliveryConfirmed:false,coupon:null,pointsUsed:0,earnRate:0}
 const old:Offer={id:uuid(502),storeId:store.id,foodId:'chickenBreast',packGrams:100,price:120,confirmed:true,available:true,checkedOn:addDays(monday,-2),until:null,source:null}
 const active:Offer={...old,id:uuid(503),price:80,checkedOn:monday,until:addDays(monday,1)}
 const expired:Offer={...old,id:uuid(504),foodId:'rice',until:addDays(monday,-1)}
 const future:Offer={...active,id:uuid(505),foodId:'natto',checkedOn:addDays(monday,1)}
 const unconfirmed:Offer={...active,id:uuid(506),foodId:'egg',confirmed:false}
 const offers=[old,active,expired,future,unconfirmed]
 const current=timedPurchaseOptions(offers,[store],monday)
 expect(current.map(x=>x.offer.id)).toEqual([active.id])
 expect(timedRecipeOffers(current,[{food:'chickenBreast',missing:260,unknown:false}])[0]).toMatchObject({packs:3,subtotal:240,excess:40,difference:120})
 expect(timedRecipeOffers(current,[{food:'chickenBreast',missing:260,unknown:true}])).toEqual([])
 expect(timedPurchaseOptions(offers,[{...store,channel:'delivery'}],monday)).toEqual([])
 expect(timedPurchaseOptions([old,active,{...active,id:uuid(507),available:false}],[store],monday)).toEqual([])
 const state={...defaultState(),stores:[store],priceOffers:offers}
 const slot=getSlot(state,monday,'dinner')
 expect(stockRecipeCandidates(state,slot,monday,[],false,false,false,true).length).toBeGreaterThan(0)
 expect(stockRecipeCandidates(state,slot,monday,[],false,false,false,true).every(r=>r.recipe.grams.chickenBreast&&r.timedOffers.length)).toBe(true)
 expect(stockRecipeCandidates(stock(state,'chickenBreast',1000,508,monday),slot,monday,[],false,false,false,true)).toEqual([])
});

import {externalRecipeDraftSchema,draftAmounts,draftNutrition} from '../src/domain/externalRecipeDrafts'
it('外部レシピの材料は元の人数で正規化し、本人が確認した重量だけを試算する',()=>{
 const draft=externalRecipeDraftSchema.parse({id:uuid(601),title:'参照料理',url:'https://example.com/recipe',sourceServings:3,ingredients:[{food:'rice',grams:450},{food:'egg',grams:150}]})
 expect(draftAmounts(draft,2)).toEqual([{food:'rice',grams:300},{food:'egg',grams:100}])
 const kcal=totalNutrient([{recipe:{...findRecipe('natto-rice')!,grams:{rice:150,egg:50}},servings:1}],'kcal')
 expect(draftNutrition(draft).find(r=>r.key==='kcal')).toMatchObject(kcal)
 expect(externalRecipeDraftSchema.safeParse({...draft,url:'javascript:alert(1)'}).success).toBe(false)
 expect(externalRecipeDraftSchema.safeParse({...draft,sourceServings:0}).success).toBe(false)
 expect(externalRecipeDraftSchema.safeParse({...draft,ingredients:[...draft.ingredients,draft.ingredients[0]]}).success).toBe(false)
 expect(externalRecipeDraftSchema.safeParse({...draft,ingredients:[{food:'unknown',grams:100}]}).success).toBe(false)
 const state={...defaultState(),externalRecipeDrafts:[draft]}
 expect(stateSchema.safeParse(state).success).toBe(true)
 expect(stateSchema.safeParse({...state,externalRecipeDrafts:[draft,draft]}).success).toBe(false)
 const split=splitSharedState(state,'m1')
 expect(joinShared(decodeShared({revision:1,...encodeShared(split.shared,'m1')}),{eaten:[]},'m2').externalRecipeDrafts).toEqual([draft])
 expect(split.personal).not.toHaveProperty('externalRecipeDrafts')
 expect(shoppingList(state,monday,monday)).toEqual([])
});

import {externalPlanSchema,resolveSlotRecipe} from '../src/domain/externalPlan'
it('外部レシピを献立に適用し、材料メモの編集・削除後も調理量を保持する',()=>{
 const draft=externalRecipeDraftSchema.parse({id:uuid(701),title:'参照料理',url:'https://example.com/recipe',sourceServings:2,ingredients:[{food:'rice',grams:300},{food:'egg',grams:100}]})
 const snapshot=externalPlanSchema.parse({id:'external-'+uuid(702),draft,minutes:15,tools:['コンロ'],meal:'dinner'})
 const original={...defaultState(),externalRecipeDrafts:[draft]}
 const slot={...getSlot(original,monday,'dinner'),recipeId:snapshot.id,externalPlan:snapshot}
 let state=saveSlot(original,slot)
 expect(stateSchema.safeParse(state).success).toBe(true)
 expect(plannedRecipe(state,slot)?.grams).toEqual({rice:150,egg:50})
 expect(shoppingList(state,monday,monday).find(r=>r.foodId==='rice')?.needed).toBe(300)
 expect(plannedRecipe({...state,members:[{...state.members[0]!,allergens:['卵']},state.members[1]!]},slot)).toBeUndefined()
 expect(stateSchema.safeParse(saveSlot(state,{...slot,externalPlan:undefined})).success).toBe(false)
 expect(externalPlanSchema.safeParse({...snapshot,draft:{...draft,sourceServings:3}}).success).toBe(false)
 state=stock(stock(state,'rice',300,703,monday),'egg',100,704,monday)
 const cooked=finishCooking(state,slot,snapshot.id,2,monday,uuid(705),timestamp)
 expect(stateSchema.safeParse(cooked).success).toBe(true)
 const edited={...cooked,externalRecipeDrafts:[]}
 expect(stateSchema.safeParse(edited).success).toBe(true)
 expect(resolveSlotRecipe(getSlot(edited,monday,'dinner'))?.grams).toEqual({rice:150,egg:50})
 expect(undoCooking(edited,getSlot(edited,monday,'dinner'),uuid(705)).lots).toEqual(state.lots)
 const split=splitSharedState(edited,'m1')
 expect(decodeShared({revision:1,...encodeShared(split.shared,'m1')}).slots[0]?.externalPlan).toEqual(snapshot)
});

import {parseRecipeQuery,queryMatches} from '../src/domain/recipeQuery'
it('文章条件は認識済みの条件のみ適用し、否定や不明な語句を無視しない',()=>{
 const q=parseRecipeQuery('鶏むね肉と卵 １５分以内 高たんぱく')
 expect(q.foods).toEqual(expect.arrayContaining(['chickenBreast','egg']))
 expect(q).toMatchObject({maxMinutes:15,highProtein:true,unknown:''})
 expect(parseRecipeQuery('卵なし').unknown).not.toBe('')
 expect(parseRecipeQuery('鶏むね肉 または 卵').unknown).not.toBe('')
 expect(parseRecipeQuery('麻婆豆腐').unknown).not.toBe('')
 expect(parseRecipeQuery('買い足しなし').onlyStock).toBe(true)
 expect(parseRecipeQuery('買い足しなし 特売').unknown).not.toBe('')
 expect(queryMatches(findRecipe('natto-rice')!,parseRecipeQuery('5分以内'))).toBe(false)
 expect(queryMatches(findRecipe('natto-rice')!,parseRecipeQuery('たんぱく質200g以上'))).toBe(false)
});

import {recipeSearchLinks} from '../src/domain/recipeSearch'
it('外部検索は固定HTTPS検索先に入力語だけをエンコードし、空欄や長すぎる入力を拒否する',()=>{
 expect(recipeSearchLinks('  ')).toEqual([])
 expect(recipeSearchLinks('あ'.repeat(121))).toEqual([])
 const links=recipeSearchLinks(' 豚肉　キャベツ & 時短 ')
 expect(links).toHaveLength(6)
 for(const link of links){const url=new URL(link.url);expect(url.origin).toBe('https://www.google.com');expect(url.pathname).toBe('/search');expect(url.searchParams.get('q')).toBe('豚肉 キャベツ & 時短 レシピ'+(link.domain?' site:'+link.domain:''));expect([...url.searchParams.keys()]).toEqual(['q'])}
});


it('コピー用買い物リストは売り場別で不足量・表示週より前の不足・数量不明を明示する', () => {
  const entries = [
    {foodId:'rice' as const, needed:200,previous:50,pack:150,packs:2,grams:300,unknown:false},
    {foodId:'natto' as const, needed:40,previous:0,pack:45,packs:1,grams:45,unknown:true},
  ]
  const before = JSON.stringify(entries)
  const text = shoppingListText(entries,'2026-11-23','2026-11-23')
  expect(text).toContain('2026-11-23〜2026-11-29')
  expect(text).toContain('150 g × 2（不足 200 g、表示週より前の不足 50 g を含む）')
  expect(text).toContain('45 g × 1（不足 40 g） ※数量不明の在庫あり・購入前に確認')
  expect(text).toContain('【')
  expect(JSON.stringify(entries)).toBe(before)
})


it('1食の組み合わせ提案は週間提案と同じ制約を使い、元の予定・在庫を変更しない',()=>{
 const state=defaultState(),today='2026-11-29';
 state.settings.weekendMinutes=60;
 state.members[0]!.allergens=['魚','卵'];
 state.recipePreferences={'pork-ginger':{favorite:true,rating:5}};
 const slot={...getSlot(state,today,'dinner'),recipeId:'salmon-shio',componentIds:['plain-rice']};
 const before=JSON.stringify({state,slot});
 const next=proposeMenu(state,slot,today)!;
 expect(next.recipeId).toBe('pork-ginger');
 expect(next.componentIds?.map(id=>findRecipe(id)?.category).sort()).toEqual(['side','soup','staple']);
 expect(constraints(state,next,findRecipe(next.recipeId)!)).toEqual([]);
 expect(proposeMenu(state,slot,today)).toEqual(next);
 expect(proposeMenu(state,{...slot,fixed:true},today)).toBeUndefined();
 expect(proposeMenu(state,slot,'2026-11-30')).toBeUndefined();
 expect(proposeMenu(state,{...slot,people:{m1:{status:'out',servings:1},m2:{status:'out',servings:1}}},today)).toBeUndefined();
 expect(JSON.stringify({state,slot})).toBe(before);
});

it('買い物リストから実際の購入量・金額を登録し不足量を残す',()=>{
 const original=dinner();
 const item=shoppingList(original,monday,monday).find(x=>x.foodId==='rice')!;
 const bought=recordPurchase(original,monday,monday,'rice',item.grams,uuid(1),timestamp,item.needed,{grams:100,spent:120});
 expect(bought.lots.find(l=>l.id===uuid(1))).toMatchObject({grams:100,purchase:{grams:100,spent:120,storeId:null}});
 expect(shoppingList(bought,monday,monday).find(x=>x.foodId==='rice')?.needed).toBe(item.needed-100);
 expect(recordPurchase(bought,monday,monday,'rice',item.grams,uuid(1),timestamp,item.needed,{grams:100,spent:120})).toBe(bought);
 expect(()=>recordPurchase(bought,monday,monday,'rice',item.grams,uuid(2),timestamp,item.needed,{grams:100,spent:120})).toThrow('不足量が変わりました');
 for(const actual of [{grams:0,spent:null},{grams:0.1,spent:null},{grams:100,spent:-1},{grams:100,spent:1.5}])expect(()=>recordPurchase(original,monday,monday,'rice',item.grams,uuid(2),timestamp,item.needed,actual)).toThrow();
 expect(original.lots).toHaveLength(0);
});

it('別の料理の提案は比較可能な未提示候補を優先し、一巡後は既存評価へ戻る',()=>{
 const state=defaultState()
 state.settings.weekdayMinutes=60
 const slot=getSlot(state,monday,'dinner')
 const first=propose(state,slot,false,monday)!
 expect(first).toBeDefined()
 const second=propose(state,{...slot,recipeId:first.id},true,monday,[first.id])!
 expect(second).toBeDefined()
 expect(second.id).not.toBe(first.id)
 const third=propose(state,{...slot,recipeId:second.id},true,monday,[first.id,second.id])!
 expect(third).toBeDefined()
 expect([first.id,second.id]).not.toContain(third.id)
 expect(constraints(state,slot,third)).toEqual([])
 const all=recipes.map(recipe=>recipe.id)
 expect(propose(state,{...slot,recipeId:second.id},true,monday,all)).toEqual(propose(state,{...slot,recipeId:second.id},true,monday))
 state.members[0]!.allergens=['魚','卵']
 const restricted=propose(state,slot,false,monday,[first.id,second.id,third.id])
 expect(restricted).toBeDefined()
 expect(constraints(state,slot,restricted!)).toEqual([])
 expect(propose({...state,settings:{...state.settings,weekdayMinutes:1,tools:[]}},slot,false,monday,all)).toBeUndefined()
})

 it('明示確認した部分使用は既存の記録形式で保存し、実減算分だけ戻す',()=>{
  const original=dinner();const item=shoppingList(original,monday,monday).find(row=>row.foodId==='rice')!;
  const stocked=recordPurchase(original,monday,monday,'rice',item.grams,uuid(1),timestamp);
  const slot=getSlot(stocked,monday,'dinner'),preview=cookingStockPreview(stocked,slot,monday)!;
  expect(preview.shortages.length).toBeGreaterThan(0);expect(preview.deductions.length).toBeGreaterThan(0);
  expect(()=>finishCooking(stocked,slot,'natto-rice',2,monday,uuid(2),timestamp)).toThrow('在庫不足');
  expect(()=>finishCooking(original,getSlot(original,monday,'dinner'),'natto-rice',2,monday,uuid(2),timestamp,undefined,[],15,preview.token)).toThrow('在庫の使用量が変わりました');
  const cooked=finishCooking(stocked,slot,'natto-rice',2,monday,uuid(2),timestamp,undefined,[],15,preview.token),prepared=getSlot(cooked,monday,'dinner');
  expect(prepared.preparation?.uses).toHaveLength(1);expect(prepared.preparation?.actualMinutes).toBe(15);
  expect(stateSchema.safeParse(cooked).success).toBe(true);
  expect(stateSchema.safeParse(saveSlot(cooked,{...prepared,preparation:{...prepared.preparation!,untrackedGrams:undefined}})).success).toBe(false);
  const excessive=saveSlot(cooked,{...prepared,preparation:{...prepared.preparation!,uses:prepared.preparation!.uses.map(use=>({...use,grams:use.grams+10000}))}});
  expect(stateSchema.safeParse(excessive).success).toBe(false);
  expect(cooked.lots[0]?.grams).toBe(0);
  expect(finishCooking(cooked,prepared,'natto-rice',2,monday,uuid(3),timestamp,undefined,[],15,preview.token)).toBe(cooked);
  expect(undoCooking(cooked,prepared,uuid(2)).lots).toEqual(stocked.lots);
 });

 it('在庫ゼロは明示確認後にデモだけで記録でき、取消しても在庫を作らない',()=>{
  const original=dinner(),slot=getSlot(original,monday,'dinner'),preview=cookingStockPreview(original,slot,monday)!;
  expect(preview.deductions).toEqual([]);expect(preview.shortages.length).toBeGreaterThan(0);
  expect(()=>finishCooking(original,slot,'natto-rice',2,monday,uuid(1),timestamp)).toThrow('在庫不足');
  const done=finishCooking(original,slot,'natto-rice',2,monday,uuid(1),timestamp,undefined,[],12,preview.token);
  const cooked=getSlot(done,monday,'dinner');
  expect(cooked.preparation?.uses).toEqual([]);expect(done.lots).toEqual(original.lots);
  expect(stateSchema.safeParse(done).success).toBe(true);
  expect(stateSchema.safeParse(saveSlot(done,{...cooked,preparation:{...cooked.preparation!,untrackedGrams:undefined}})).success).toBe(false);
  const undone=undoCooking(done,cooked,uuid(1));
  expect(undone.lots).toEqual(original.lots);expect(getSlot(undone,monday,'dinner').preparation).toBeNull();
 });
 it('使用した在庫がない・数量補正済みなら取消は失敗し記録を維持する',()=>{
  const original=dinner(),item=shoppingList(original,monday,monday).find(row=>row.foodId==='rice')!;
  const stocked=recordPurchase(original,monday,monday,'rice',item.grams,uuid(1),timestamp);
  const slot=getSlot(stocked,monday,'dinner'),preview=cookingStockPreview(stocked,slot,monday)!;
  const cooked=finishCooking(stocked,slot,'natto-rice',2,monday,uuid(2),timestamp,undefined,[],15,preview.token);
  const prepared=getSlot(cooked,monday,'dinner');
  expect(()=>undoCooking({...cooked,lots:[]},prepared,uuid(2))).toThrow('在庫が確認できません');
  expect(()=>undoCooking({...cooked,lots:cooked.lots.map(lot=>({...lot,countId:uuid(8)}))},prepared,uuid(2))).toThrow('在庫量が補正');
  expect(prepared.preparation).not.toBeNull();
 });
