import {availableOffers,type Offer,type Store} from './pricing'
import type {FoodId} from './catalog'
export type Shortage={food:FoodId;missing:number;unknown:boolean}
/** Confirmed, currently valid, time-limited offers for actually needed food. No inference from a price's expiry alone. */
export function timedPurchaseOptions(offers:Offer[],stores:Store[],today:string){
 const ids=new Map(stores.filter(s=>s.channel==='store'||s.deliveryConfirmed).map(s=>[s.id,s]))
 const current=availableOffers(offers,today).filter(o=>o.confirmed&&o.until!==null&&ids.has(o.storeId))
 return current.map(offer=>{
  const previous=offers.filter(o=>o.storeId===offer.storeId&&o.foodId===offer.foodId&&o.packGrams===offer.packGrams&&o.confirmed&&o.available&&o.checkedOn<offer.checkedOn&&!o.until)
    .sort((a,b)=>b.checkedOn.localeCompare(a.checkedOn))[0]
  return {offer,store:ids.get(offer.storeId)!,previous}
 })
}
export function timedRecipeOffers(options:ReturnType<typeof timedPurchaseOptions>,missing:Shortage[]){
 return missing.filter(r=>r.missing>0&&!r.unknown).flatMap(row=>{
  const choices=options.filter(o=>o.offer.foodId===row.food).map(o=>{
   const packs=Math.ceil(row.missing/o.offer.packGrams)
   return {...o,packs,subtotal:packs*o.offer.price,excess:packs*o.offer.packGrams-row.missing,
    difference:o.previous?(o.previous.price-o.offer.price)*packs:null}
  }).sort((a,b)=>a.subtotal-b.subtotal||a.excess-b.excess||a.offer.until!.localeCompare(b.offer.until!)||a.offer.id.localeCompare(b.offer.id))
  return choices.length?[choices[0]!]:[]
 })
}
