import { describe, expect, it } from 'vitest'
import { defaultState, getSlot, saveSlot, type Lot } from '../src/domain/state'
import { homeReminders } from '../src/domain/homeReminders'
import { addSnackPlans } from '../src/domain/snackPlans'
import { recordStockSnack } from '../src/domain/snackConsumption'

const today='2026-12-01'
function lot(n:number, grams:number|null, expiry:string|null):Lot {
 return {id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,foodId:'yogurt',grams,measured:grams!==null,location:'冷蔵',expiry:expiry?{kind:'賞味期限',date:expiry}:null,opened:null,source:'manual',at:'2026-12-01T00:00:00.000Z'}
}

describe('home reminders',()=>{
 it('separates expired and near expiry, includes unknown quantities and excludes empty lots',()=>{
  const state={...defaultState(),lots:[lot(1,100,'2026-11-30'),lot(2,null,today),lot(3,100,'2026-12-04'),lot(4,0,today),lot(5,100,'2026-12-05'),lot(6,100,null)]}
  const result=homeReminders(state,today)
  expect(result.expired.map(l=>l.id)).toEqual([state.lots[0]!.id])
  expect(result.expiring.map(l=>l.id)).toEqual([state.lots[1]!.id,state.lots[2]!.id])
 })
 it('counts only today’s outstanding demand and excludes expired stock',()=>{
  const initial={...defaultState(),lots:[lot(1,50,today),lot(2,300,'2026-11-30'),lot(3,null,null)]}
  const first=addSnackPlans(initial,'m1','yogurt',100,[today,'2026-12-02'],today)
  const planned=addSnackPlans(first,'m2','yogurt',100,[today],today)
  expect(homeReminders(planned,today).shortages).toEqual([{foodId:'yogurt',grams:150,unknown:true}])
  expect(planned.lots).toEqual(initial.lots)
  const consumed=recordStockSnack(planned,'m1','yogurt',50,today,'11111111-1111-4111-8111-111111111111')
  expect(homeReminders(consumed,today).shortages).toEqual([{foodId:'yogurt',grams:150,unknown:true}])
 })
 it('shows confirmed unprepared meals and near final outstanding snack dates only',()=>{
  const state=defaultState()
  expect(homeReminders(state,today).mealsToCheck).toContain('dinner')
  const withMeal=saveSlot(state,{...getSlot(state,today,'dinner'),recipeId:'natto-rice'})
  expect(homeReminders(withMeal,today).mealsToPrepare).toContain('dinner')
  const a=addSnackPlans(withMeal,'m1','yogurt',100,[today,'2026-12-08'],today)
  const b=addSnackPlans(a,'m2','yogurt',100,['2026-12-09'],today)
  expect(homeReminders(b,today).ending).toEqual([{memberId:'m1',foodId:'yogurt',date:'2026-12-08'}])
 })
})
