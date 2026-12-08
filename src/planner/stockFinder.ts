import {allocate,inventoryPool} from '../domain/allocation'
import {collectDemands} from '../domain/plannedDemands'
import {foodIds,meals,type FoodId} from '../domain/catalog'
import {portions,recipeAmounts,type Lot,type Slot,type State} from '../domain/state'
import {availableRecipes,plannedRecipe} from './planner'
import {scoreContext,scoreRecipe,comparisonTolerance} from './score'
import {weekStarting,addDays} from '../domain/dates'
import {ingredientMatches} from '../domain/ingredientAlternatives'
import {timedPurchaseOptions,timedRecipeOffers} from '../domain/timedPrices'

// This is a UI selection aid, not the allocation used to score recipes.
export function stockedFoodIds(lots: readonly Lot[], date: string): ReadonlySet<FoodId> {
 const stocked=new Set<FoodId>()
 for(const lot of lots)if(lot.grams!==null&&lot.grams>0&&(!lot.expiry||lot.expiry.date>=date))stocked.add(lot.foodId)
 return stocked
}

export function stockRecipeCandidates(state:State,slot:Slot,today:string,required:FoodId[]=[],onlyStock=false,preferExpiry=false,allowAlternatives=false,preferTimed=false){
 if(slot.date<today||slot.fixed||slot.preparation||slot.guests||!portions(state,slot).total)return []
 const selection={...slot,componentIds:[]}
 const before=state.slots.filter(s=>s.date>=today&&!s.preparation&&(s.date<slot.date||(s.date===slot.date&&meals.indexOf(s.meal)<meals.indexOf(slot.meal)))).flatMap(prior=>{
  const recipe=plannedRecipe(state,prior)
  return recipe?[{slot:prior,recipe}]:[]
 })
 const pool=inventoryPool(state.lots)
 // Same demand order as shopping: meals first, supplemental plans last within each day.
 for(const {date,amounts,order} of collectDemands(state,before,today,slot.date,today)){
  if(date===slot.date&&order>=meals.indexOf(slot.meal))continue
  for(const food of foodIds())if(amounts[food])allocate(pool,food,amounts[food]!,date)
 }
 const start=weekStarting(slot.date),end=addDays(start,6)
 const planned=state.slots.filter(s=>s.date>=start&&s.date<=end&&(s.date!==slot.date||s.meal!==slot.meal)).flatMap(s=>{const recipe=plannedRecipe(state,s);return recipe?[{slot:s,recipe}]:[]})
 const context=scoreContext(state,selection,planned,today)
 const timed=timedPurchaseOptions(state.priceOffers??[],state.stores??[],today)
 const candidates=availableRecipes(state,selection).flatMap(recipe=>{
  const substitutions=ingredientMatches(recipe,required,allowAlternatives)
  if(!substitutions)return []
  const stats=scoreRecipe(state,selection,recipe,context)
  if(stats.dailyExcess>comparisonTolerance)return []
  const available=pool.map(p=>({...p}))
  const amounts=recipeAmounts(recipe.grams,portions(state,slot).total)
  const urgent=new Map(available.filter(p=>p.lot.expiry&&p.lot.expiry.date>=slot.date&&p.lot.expiry.date<=addDays(slot.date,2)).map(p=>[p.lot.id,p.remaining]))
  const ingredients=foodIds().flatMap(food=>{
   const needed=amounts[food]
   if(!needed)return []
   const {missing}=allocate(available,food,needed,slot.date)
   return [{food,needed,missing,unknown:missing>0&&state.lots.some(l=>l.foodId===food&&l.grams===null&&(!l.expiry||l.expiry.date>=slot.date))}]
  })
  const missing=ingredients.filter(r=>r.missing>0)
  if(onlyStock&&missing.length)return []
  const timedOffers=timedRecipeOffers(timed,missing)
  if(preferTimed&&!timedOffers.length)return []
  const urgentUsed=available.reduce((sum,p)=>sum+(urgent.has(p.lot.id)?urgent.get(p.lot.id)!-p.remaining:0),0)
  return [{recipe,ingredients,missing,substitutions,timedOffers,dailyMissing:stats.dailyMissing,urgentUsed,coverage:ingredients.filter(r=>!r.missing).length/ingredients.length}]
 })
 return candidates.sort((a,b)=>a.dailyMissing-b.dailyMissing||(preferExpiry?b.urgentUsed-a.urgentUsed:0)||a.missing.length-b.missing.length||(preferTimed?b.timedOffers.length-a.timedOffers.length:0)||b.coverage-a.coverage||a.substitutions.length-b.substitutions.length||a.recipe.minutes-b.recipe.minutes||a.recipe.id.localeCompare(b.recipe.id))
}
