import { allergenFoods, foods, type FoodId } from './catalog'
import { allocate, inventoryPool } from './allocation'
import { nutrientAmount, nutrients } from './composition'
import { externalMealSchema } from './externalMeals'
import { easyFoods } from './personalMealOptions'
import type { Member, MemberId, State } from './state'

export function canUseSnack(member: Member, foodId: FoodId) {
  return easyFoods.some(id => id === foodId) && !member.excludedFoods.includes(foodId) &&
    !member.allergens.some(a => (allergenFoods[a] as readonly FoodId[]).includes(foodId))
}

export function snackAvailable(state: State, foodId: FoodId, date: string) {
  return inventoryPool(state.lots).filter(({ lot }) => lot.foodId === foodId && (!lot.expiry || lot.expiry.date >= date))
    .reduce((sum, item) => sum + item.remaining, 0)
}

export function recordStockSnack(state: State, memberId: MemberId, foodId: FoodId, grams: number, date: string, id: string): State {
  const member = state.members.find(m => m.id === memberId)
  if (!member || !member.active) throw Error('本人の記録先を確認してください。')
  const records = member.externalMeals ?? []
  const existing = records.find(r => r.id === id)
  if (existing) {
    if (existing.date === date && existing.stockUse?.foodId === foodId && existing.stockUse.grams === grams) return state
    throw Error('同じ記録IDが使用済みです。')
  }
  if (records.length >= 365) throw Error('個人の食事記録が365件に達しました。')
  if (!canUseSnack(member, foodId)) throw Error('食事制約または対応食材を確認してください。')
  if (!Number.isFinite(grams) || grams < 10 || grams > 250 || !Number.isInteger(grams * 4)) throw Error('可食部の実食量を10〜250g、0.25g単位で入力してください。')
  const amounts = Object.fromEntries(nutrients.flatMap(key => {
    const value = nutrientAmount(foodId, key, grams)
    return value === null ? [] : [[key, Math.round(value * 100) / 100]]
  }))
  const record = externalMealSchema.parse({
    id, date, title: foods[foodId].name + '（在庫から）', kind: 'snack', accuracy: 'estimate',
    amounts, stockUse: { foodId, grams },
  })
  const pool = inventoryPool(state.lots)
  const allocation = allocate(pool, foodId, grams, date)
  if (allocation.missing > 0) throw Error('期限内または期限未登録の数量既知の在庫が不足しています。冷蔵庫を確認してください。')
  const used = new Map(allocation.uses.map(item => [item.lotId, item.grams]))
  const lots = state.lots.map(lot => used.has(lot.id) && lot.grams !== null
    ? { ...lot, grams: lot.grams - used.get(lot.id)! } : lot)
  return { ...state, lots, members: state.members.map(m => m.id === memberId
    ? { ...m, externalMeals: [...records, record] } : m) }
}
