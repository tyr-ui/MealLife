import {z} from 'zod'
import {tools,meals,findRecipe,type Recipe,type FoodId} from './catalog'
import {externalRecipeDraftSchema} from './externalRecipeDrafts'
export const externalPlanId=z.string().regex(/^external-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
export const externalPlanSchema=z.strictObject({
 id:externalPlanId,draft:externalRecipeDraftSchema,minutes:z.number().int().min(1).max(240),
 tools:z.array(z.enum(tools)).max(tools.length),meal:z.enum(meals),
}).refine(p=>new Set(p.tools).size===p.tools.length&&p.draft.ingredients.every(r=>Number.isInteger(r.grams/p.draft.sourceServings)),'1人前の正味量を整数gにしてください。')
export type ExternalPlan=z.infer<typeof externalPlanSchema>
export function resolveSlotRecipe(slot:{recipeId:string|null;externalPlan?:ExternalPlan}):Recipe|undefined{
 const p=slot.externalPlan
 if(!p||p.id!==slot.recipeId)return findRecipe(slot.recipeId)
 const grams=Object.fromEntries(p.draft.ingredients.map(r=>[r.food,r.grams/p.draft.sourceServings])) as Partial<Record<FoodId,number>>
 return {id:p.id,name:p.draft.title,grams,minutes:p.minutes,tools:p.tools,meals:[p.meal],description:'外部レシピ：登録時点の材料・分量。元のレシピを確認して調理してください。',steps:[]}
}
