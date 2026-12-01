import { combineMenu, type FoodId } from './catalog'
import { addDays, weekStarting } from './dates'
import { resolveSlotRecipe } from './externalPlan'
import type { State } from './state'

const jstDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'})

export function usageSummary(state:State,start:string,end:string){
 const lots=new Map(state.lots.map(lot=>[lot.id,lot]))
 const purchases=state.lots.filter(lot=>{
  const date=jstDate.format(new Date(lot.at))
  return lot.source==='purchase'&&date>=start&&date<=end
 })
 const knownPurchases=purchases.filter(lot=>lot.purchase?.spent!=null)
 const purchaseYen=knownPurchases.reduce((sum,lot)=>sum+lot.purchase!.spent!,0)
 // Exclude ambiguous allocations when cumulative cooking use exceeds recorded purchase quantity.
 const allUsage=new Map<string,number>()
 for(const slot of state.slots)for(const use of slot.preparation?.uses??[]){
  allUsage.set(use.lotId,(allUsage.get(use.lotId)??0)+use.grams)
 }
 const cooked=state.slots.filter(slot=>slot.preparation&&slot.date>=start&&slot.date<=end)
 const dishes=new Map<string,{id:string;name:string;count:number}>()
 const foods=new Map<FoodId,number>()
 let timed=0,actualMinutes=0,catalogMinutes=0,knownCost=0,costCount=0,costServings=0,ratingCount=0,ratingSum=0
 for(const slot of cooked){
  const prep=slot.preparation!
  const primary=resolveSlotRecipe(slot)
  const menu=primary&&combineMenu(primary,slot.componentIds)
  const servings=Object.values(prep.people).reduce((sum,n)=>sum+n,slot.guests)
  if(primary){
   const group=dishes.get(primary.id)??{id:primary.id,name:primary.name,count:0}
   group.count++
   dishes.set(primary.id,group)
   const rating=state.recipePreferences?.[primary.id]?.rating
   if(rating!=null){ratingSum+=rating;ratingCount++}
  }
  if(menu&&prep.actualMinutes!==undefined){
   timed++;actualMinutes+=prep.actualMinutes;catalogMinutes+=menu.minutes
  }
  let cost=0
  let complete=prep.uses.length>0&&servings>0
  for(const use of prep.uses){
   const lot=lots.get(use.lotId)
   if(lot)foods.set(lot.foodId,(foods.get(lot.foodId)??0)+use.grams)
   const purchase=lot?.purchase
   if(!lot||lot.source!=='purchase'||!purchase||purchase.spent===null||purchase.grams<=0||
      (allUsage.get(use.lotId)??0)>purchase.grams||lot.countId!==use.countId){
    complete=false
   }else cost+=purchase.spent*use.grams/purchase.grams
  }
  if(complete){knownCost+=cost;costCount++;costServings+=servings}
 }
 return {
  start,end,purchaseCount:purchases.length,knownPurchaseCount:knownPurchases.length,
  purchaseYen:knownPurchases.length?purchaseYen:null,
  cooked:cooked.length,timed,actualMinutes:timed?actualMinutes:null,catalogMinutes:timed?catalogMinutes:null,
  costCount,costServings,costPerServing:costServings?knownCost/costServings:null,
  ratingCount,meanRating:ratingCount?ratingSum/ratingCount:null,
  distinct:dishes.size,
  dishes:[...dishes.values()].sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id)),
  foods:[...foods].map(([foodId,grams])=>({foodId,grams})).sort((a,b)=>b.grams-a.grams||a.foodId.localeCompare(b.foodId)),
 }
}

export function usagePeriods(today:string){
 const week=weekStarting(today)
 const month=today.slice(0,7)+'-01'
 const previousMonthEnd=addDays(month,-1)
 return {
  week:{start:week,end:today},
  month:{start:month,end:today},
  previousMonth:{start:previousMonthEnd.slice(0,7)+'-01',end:previousMonthEnd},
  completedWeeks:Array.from({length:8},(_,i)=>({start:addDays(week,-7*(i+1)),end:addDays(week,-7*i-1)})),
 }
}
