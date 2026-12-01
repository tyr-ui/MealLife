import {z} from 'zod'
import {nutrients, type Nutrient} from './composition'
import {foodIds} from './catalog'
export const externalKinds = ['restaurant','convenience','snack','other'] as const
export const externalLabels: Record<typeof externalKinds[number],string> = {restaurant:'外食',convenience:'コンビニ・惣菜',snack:'間食・補食',other:'その他'}
export const externalMealSchema=z.strictObject({
 id:z.uuid(), date:z.iso.date(), title:z.string().trim().min(1).max(100), kind:z.enum(externalKinds),
 stockUse:z.strictObject({foodId:z.enum(foodIds()),grams:z.number().min(10).max(250).multipleOf(0.25)}).optional(),
 accuracy:z.enum(['label','estimate']), amounts:z.partialRecord(z.enum(nutrients as [Nutrient,...Nutrient[]]),z.number().min(0).max(20000)),
}).refine(row=>!row.stockUse||row.kind==='snack','在庫連携は補食記録のみ対応します。')
export const externalMealsSchema=z.array(externalMealSchema).max(365).refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length,'同じ記録IDが重複しています。')
export type ExternalMeal=z.infer<typeof externalMealSchema>
export function externalTotal(rows:ExternalMeal[],key:Nutrient){
 let value=0,known=0,missing=0
 for(const r of rows){const amount=r.amounts[key];if(amount===undefined)missing++;else{value+=amount;known++}}
 return {value:known?value:null,missing}
}
export function combinedTotal(recipe:{value:number|null;missing:number},external:{value:number|null;missing:number}){
 return {value:recipe.value===null&&external.value===null?null:(recipe.value??0)+(external.value??0),missing:recipe.missing+external.missing}
}
