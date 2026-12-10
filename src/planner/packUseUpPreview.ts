import { foods, type FoodId } from '../domain/catalog'
import { addDays, weekStarting } from '../domain/dates'
import { expiryForecast, shoppingList } from '../domain/inventory'
import type { State, Lot } from '../domain/state'
import { useUpPreview } from './useUpPreview'

export function packSurpluses(items:Readonly<ReturnType<typeof shoppingList>>){
 return items.filter(item=>!item.unknown&&item.grams>item.needed)
}

export const packDeadlineMessage='今日から今週日曜までの使い切り予定日を選んでください。'

export function validPackDeadline(today:string,deadline:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(deadline)&&deadline>=today&&
  deadline<=addDays(weekStarting(today),6)&&addDays(deadline,0)===deadline
}

export function packUseUpPreview(state:State,today:string,foodId:FoodId,deadline:string){
 const week=weekStarting(today)
 if(!validPackDeadline(today,deadline))throw Error(packDeadlineMessage)
 const item=packSurpluses(shoppingList(state,week,today)).find(row=>row.foodId===foodId)
 if(!item)throw Error('数量が分かる購入予定の余りを選んでください。')
 // This lot exists only within the simulation. Never persist it or record a purchase.
 let id='00000000-0000-4000-8000-000000000000'
 for(let n=1;state.lots.some(lot=>lot.id===id);n++)id='00000000-0000-4000-8000-'+String(n).padStart(12,'0')
 const hypothetical:Lot={id,foodId,grams:item.grams,measured:false,location:foods[foodId].location,
  expiry:{kind:'目安',date:deadline},opened:null,source:'manual',at:today+'T00:00:00Z'}
 const model={...state,lots:[...state.lots,hypothetical]}
 // The proposed pack must cover all existing needs through Sunday under this assumption.
 if(shoppingList(model,week,today).some(row=>row.foodId===foodId))throw Error('予定日までの購入分だけでは既存の献立を賄えません。購入日・使い切り予定日を確認してください。')
 const remaining=expiryForecast(model,today).find(row=>row.lot.id===id)?.left
 if(remaining!==item.grams-item.needed)throw Error('他の在庫や翌週の予定も影響するため、この購入分の余りを単独で試算できません。')
 const result=useUpPreview(model,today,id,today,0)
 const next={...state,slots:result.state.slots}
 const after=shoppingList(next,week,today).find(row=>row.foodId===foodId)
 if(after&&after.grams>item.grams)throw Error('購入パック数が増えるため、この提案は適用できません。')
 return {state:next,preview:{foodId,deadline,pack:item.pack,packs:item.packs,purchaseGrams:item.grams,
  before:result.preview.before,after:result.preview.after,proposed:result.preview.proposed,extra:result.preview.extra}}
}
