import type {FoodId,Recipe} from './catalog'
const groups: readonly (readonly FoodId[])[]=[
 ['chickenBreast','chickenThigh'],['tofu','firmTofu'],['komatsuna','spinach'],['rice','brownRice']
]
export function ingredientMatches(recipe:Recipe,required:FoodId[],allowAlternatives=false){
 const wanted=[...new Set(required)]
 const exact=wanted.filter(food=>!!recipe.grams[food])
 const used=new Set(exact)
 const substitutions:{requested:FoodId;actual:FoodId}[]=[]
 for(const food of wanted){
  if(used.has(food)&&exact.includes(food))continue
  if(!allowAlternatives)return undefined
  const group=groups.find(g=>g.includes(food))
  const actual=group?.find(other=>other!==food&&!used.has(other)&&!!recipe.grams[other])
  if(!actual)return undefined
  used.add(actual);substitutions.push({requested:food,actual})
 }
 return substitutions
}
