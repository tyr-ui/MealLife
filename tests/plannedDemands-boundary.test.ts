import { it } from 'vitest'
import assert from 'node:assert/strict'
import { collectDemands } from '../src/domain/plannedDemands'

import { defaultState, newMember, type State, type Slot } from '../src/domain/state'
import type { Recipe } from '../src/domain/catalog'

const baseState: State = {...defaultState(), members: [newMember('m1',0)]}
const makeSlot = (date: string, meal: Slot['meal'], preparation: Slot['preparation'] = null): Slot => ({date, meal, preparation, guests: 0, people: {m1:{status:'home',servings:1}}, recipeId: null, fixed: false})
const makeRecipe = (grams: Recipe['grams']): Recipe => ({id:'r1', name:'架空レシピ', minutes:10, tools:[], meals:['breakfast','lunch','dinner'], grams, description:'架空', steps:[]})

it('collectDemands: start/today未満・end超過・preparation済みを除外する', () => {
  const entries = [
    { slot: makeSlot('2026-05-01', 'dinner'), recipe: makeRecipe({ soy: 10 }) },
    { slot: makeSlot('2026-05-02', 'dinner'), recipe: makeRecipe({ soy: 20 }) },
    { slot: makeSlot('2026-05-03', 'dinner', { id: '11111111-2222-4333-8444-555555555555', at: '2026-05-03T00:00:00Z', uses: [], untrackedGrams: {soy: 30}, people: {m1:1}, eatenBy: [] }), recipe: makeRecipe({ soy: 30 }) },
    { slot: makeSlot('2026-05-04', 'dinner'), recipe: makeRecipe({ soy: 40 }) },
    { slot: makeSlot('2026-05-06', 'dinner'), recipe: makeRecipe({ soy: 50 }) },
  ]
  const result = collectDemands(baseState, entries, '2026-05-02', '2026-05-05', '2026-05-03')
  assert.equal(result.length, 1)
  assert.equal(result[0]!.date, '2026-05-04')
  assert.deepEqual(result[0]!.amounts, { soy: 40 })
})

it('collectDemands: 日付昇順かつ同日は食事順で並べる', () => {
  const entries = [
    { slot: makeSlot('2026-05-05', 'dinner'), recipe: makeRecipe({ soy: 30 }) },
    { slot: makeSlot('2026-05-04', 'dinner'), recipe: makeRecipe({ soy: 20 }) },
    { slot: makeSlot('2026-05-04', 'breakfast'), recipe: makeRecipe({ soy: 10 }) },
  ]
  const result = collectDemands(baseState, entries, '2026-05-04', '2026-05-05', '2026-05-04')
  assert.deepEqual(
    result.map((d) => [d.date, d.amounts.soy]),
    [
      ['2026-05-04', 10],
      ['2026-05-04', 20],
      ['2026-05-05', 30],
    ],
  )
})

it('collectDemands: 間食プランが同日の食事の後に合流する', () => {
  const stateWithSnack: State = {...baseState, members: [{...newMember('m1',0), snackPlans:[{date:'2026-05-04',foodId:'banana',grams:15}]}]}
  const entries = [{ slot: makeSlot('2026-05-04', 'dinner'), recipe: makeRecipe({ soy: 25 }) }]
  const result = collectDemands(stateWithSnack, entries, '2026-05-04', '2026-05-04', '2026-05-04')
  assert.equal(result.length, 2)
  assert.equal(result[0]!.amounts.soy, 25)
  assert.equal(result[1]!.amounts.banana, 15)
  assert.ok(result[1]!.order > result[0]!.order)
})
