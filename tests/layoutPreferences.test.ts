import {describe,expect,it} from 'vitest'
import {normalizeLayout,moveItem} from '../src/features/layoutPreferences'
describe('personal layout',()=>{
 it('repairs unknown, missing and duplicate entries',()=>{
  expect(normalizeLayout({tabs:['stock','bad','stock','home'],home:['reminders']})).toEqual({tabs:['stock','home','plan','shopping','nutrition'],home:['reminders','hero','meals','notifications']})
  expect(normalizeLayout({tabs:7,home:null})).toEqual(normalizeLayout(null))
 })
 it('moves within the available entries',()=>{
  const order=normalizeLayout(null).tabs
  expect(moveItem(order,'plan',-1)).toEqual(['plan','home','shopping','stock','nutrition'])
  expect(moveItem(order,'home',-1)).toEqual(order)
  expect(moveItem(order,'nutrition',1)).toEqual(order)
 })
})
