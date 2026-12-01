import {z} from 'zod'
import {foodIds,type FoodId,type Recipe} from './catalog'
import {isRecipeUrl} from './recipeLinks'
import {totalNutrient} from './composition'
export const externalRecipeDraftSchema=z.strictObject({
 id:z.uuid(),title:z.string().trim().min(1).max(80),
 url:z.string().trim().max(2048).refine(isRecipeUrl),
 sourceServings:z.number().int().min(1).max(20),
 ingredients:z.array(z.strictObject({food:z.enum(foodIds()),grams:z.number().finite().min(0.25).max(10000).multipleOf(0.25)})).min(1).max(20),
}).refine(d=>new Set(d.ingredients.map(r=>r.food)).size===d.ingredients.length,'同じ食材が重複しています。')
export const externalRecipeDraftsSchema=z.array(externalRecipeDraftSchema).max(50).refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length,'登録IDが重複しています。')
export type ExternalRecipeDraft=z.infer<typeof externalRecipeDraftSchema>
export function draftAmounts(draft:ExternalRecipeDraft,servings:number){
 if(!Number.isFinite(servings)||servings<=0||servings>20)throw Error('人数を確認してください。')
 return draft.ingredients.map(r=>({food:r.food,grams:r.grams*servings/draft.sourceServings}))
}
export function draftNutrition(draft:ExternalRecipeDraft){
 const grams=Object.fromEntries(draftAmounts(draft,1).map(r=>[r.food,r.grams])) as Partial<Record<FoodId,number>>
 const recipe:Recipe={id:draft.id,name:draft.title,grams,minutes:0,tools:[],meals:[],description:'参照レシピの材料試算（献立には未登録）',steps:[]}
 return (['kcal','protein','fat','carb'] as const).map(key=>({key,...totalNutrient([{recipe,servings:1}],key)}))
}
