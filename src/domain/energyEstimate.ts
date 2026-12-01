import {z} from 'zod'
import {totalNutrient} from './composition'
import type {Recipe} from './catalog'
export const energyReference='https://pubmed.ncbi.nlm.nih.gov/2305711/'
const inputSchema=z.strictObject({age:z.number().int().min(19).max(78),heightCm:z.number().min(120).max(220),weightKg:z.number().min(30).max(250),coefficient:z.enum(['male','female']),factor:z.number().min(1.2).max(2.2)})
export function estimateEnergy(input:unknown){
 const p=inputSchema.safeParse(input)
 if(!p.success)return undefined
 const {age,heightCm,weightKg,coefficient,factor}=p.data
 const resting=10*weightKg+6.25*heightCm-5*age+(coefficient==='male'?5:-161)
 if(resting<=0)return undefined
 return {resting:Math.round(resting),maintenance:Math.round(resting*factor/50)*50}
}
export function portionSuggestion(recipe:Recipe,mealKcal:number){
 if(!Number.isFinite(mealKcal)||mealKcal<=0||mealKcal>3000)return undefined
 const energy=totalNutrient([{recipe,servings:1}],'kcal')
 if(!energy.value||energy.missing)return undefined
 const servings=Math.max(0.5,Math.min(3,Math.round(mealKcal/energy.value*4)/4))
 const quantity=(key:'kcal'|'protein'|'fat'|'carb')=>{
  const t=totalNutrient([{recipe,servings}],key)
  return t.missing?null:t.value
 }
 return {servings,kcal:quantity('kcal'),protein:quantity('protein'),fat:quantity('fat'),carb:quantity('carb'),limited:mealKcal<energy.value*0.5||mealKcal>energy.value*3}
}
