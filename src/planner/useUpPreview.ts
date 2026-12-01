import { allocate, inventoryPool } from '../domain/allocation'
import { foodIds, meals, type FoodId } from '../domain/catalog'
import { addDays } from '../domain/dates'
import { expiryForecast, plannedDemands } from '../domain/inventory'
import { getSlot, portions, saveSlot, type State } from '../domain/state'
import { availableRecipes, plannedRecipe } from './planner'
import { comparisonTolerance, scoreContext, scoreRecipe } from './score'

function shortages(state:State,today:string,end:string){
 const pool=inventoryPool(state.lots)
 const missing:Partial<Record<FoodId,number>>={}
 for(const {date,amounts} of plannedDemands(state,today,end)){
  for(const id of foodIds())if(amounts[id])missing[id]=(missing[id]??0)+allocate(pool,id,amounts[id]!,date).missing
 }
 return missing
}

export function useUpPreview(state:State,today:string,lotId:string,firstSlotDate=today,maxAdditionalTarget=Infinity){
 const target=expiryForecast(state,today).find(row=>row.lot.id===lotId)
 if(!target||target.passed||target.left===null||target.left<=0)throw Error('期限と残量が分かる食材を選んでください。')
 const foodId=target.lot.foodId
 const end=addDays(today,6)
 const deadline=target.lot.expiry!.date
 const before=target.left
 const initialShortages=shortages(state,today,end)
 const remaining=(next:State)=>expiryForecast(next,today).find(row=>row.lot.id===lotId)?.left??before
 let next=state
 let left=before
 const proposed:{date:string;meal:typeof meals[number];recipeId:string;name:string;used:number}[]=[]
 for(let day=firstSlotDate;day<=deadline&&left>0&&proposed.length<3;day=addDays(day,1)){
  for(const meal of meals){
   if(left<=0||proposed.length>=3)break
   const slot=getSlot(next,day,meal)
   if(slot.fixed||slot.preparation||slot.recipeId||slot.guests||!portions(next,slot).total)continue
   const planned=next.slots.flatMap(other=>{
    const recipe=plannedRecipe(next,other)
    return recipe?[{slot:other,recipe}]:[]
   })
   const context=scoreContext(next,slot,planned,today)
   const options=availableRecipes(next,slot).filter(recipe=>(recipe.grams[foodId]??0)>0).flatMap(recipe=>{
    const stats=scoreRecipe(next,slot,recipe,context)
    if(stats.dailyExcess>comparisonTolerance||stats.dailyMissing>0)return []
    const candidate=saveSlot(next,{...slot,recipeId:recipe.id,componentIds:[]})
    const after=remaining(candidate)
    const gain=left-after
    if(gain<=0)return []
    const missing=shortages(candidate,today,end)
    if((missing[foodId]??0)-(initialShortages[foodId]??0)>maxAdditionalTarget)return []
    const additional=foodIds().reduce((sum,id)=>sum+Math.max(0,(missing[id]??0)-(initialShortages[id]??0)),0)
    return [{recipe,candidate,after,gain,additional,points:stats.nutrition+stats.preference+stats.time+stats.stock}]
   }).sort((a,b)=>b.gain-a.gain||a.additional-b.additional||b.points-a.points||a.recipe.id.localeCompare(b.recipe.id))
   const best=options[0]
   if(!best)continue
   next=best.candidate
   left=best.after
   proposed.push({date:day,meal,recipeId:best.recipe.id,name:best.recipe.name,used:best.gain})
  }
 }
 const finalShortages=shortages(next,today,end)
 const extra=foodIds().flatMap(foodId=>{
  const grams=(finalShortages[foodId]??0)-(initialShortages[foodId]??0)
  return grams>0?[{foodId,grams}]:[]
 })
 const preview={lotId,foodId,deadline,before,after:left,proposed,extra}
 return {state:next,preview}
}
