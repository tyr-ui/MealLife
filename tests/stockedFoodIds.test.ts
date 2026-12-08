import { expect, it } from 'vitest'
import { foodIds } from '../src/domain/catalog'
import type { Lot } from '../src/domain/state'
import { stockedFoodIds } from '../src/planner/stockFinder'

it('matches the prior available-stock food order and scans lots once',()=>{
 const day='2026-12-09'
 const examples=['egg','tofu','tomato','carrot'] as const
 const sample:Lot[]=Array.from({length:200},(_,i)=>({
  id:String(i),foodId:examples[i%examples.length]??'egg',grams:i%5===0?0:i%7===0?null:80,
  expiry:i%9===0?{date:'2026-12-07',kind:'消費期限'}:i%6===0?{date:day,kind:'消費期限'}:null,
  measured:true,at:'2026-12-07T10:00:00Z',location:'冷蔵',opened:null,source:'manual',
 }))
 let visits=0
 const lots=new Proxy(sample,{get(target,key,receiver){
  if(typeof key==='string'&&/^\d+$/.test(key))visits++
  return Reflect.get(target,key,receiver)
 }})
 const previous=foodIds().filter(food=>lots.some(lot=>lot.foodId===food&&lot.grams!==null&&lot.grams>0&&(!lot.expiry||lot.expiry.date>=day)))
 const previousVisits=visits
 visits=0
 const indexed=stockedFoodIds(lots,day)
 expect(foodIds().filter(food=>indexed.has(food))).toEqual(previous)
 expect(visits).toBe(200)
 expect(previousVisits).toBeGreaterThan(visits)
 const anchor=sample[0]
 if(!anchor)throw Error('Missing fixture')
 const edges:Lot[]=[
  {...anchor,foodId:'egg',grams:0,expiry:null},
  {...anchor,foodId:'tofu',grams:null,expiry:null},
  {...anchor,foodId:'tomato',grams:50,expiry:{date:'2026-12-08',kind:'消費期限'}},
  {...anchor,foodId:'carrot',grams:50,expiry:{date:day,kind:'消費期限'}},
 ]
 expect([...stockedFoodIds(edges,day)]).toEqual(['carrot'])
})
