import {foodIds,foods,type FoodId,type Recipe} from './catalog'
import {totalNutrient} from './composition'
export type RecipeQuery={foods:FoodId[];maxMinutes:number|null;minProtein:number|null;highProtein:boolean;onlyStock:boolean;preferExpiry:boolean;preferTimed:boolean;unknown:string}
const aliases:Partial<Record<FoodId,string[]>>={
 pasta:['乾燥パスタ','パスタ','スパゲッティ'],milk:['普通牛乳','牛乳'],maitake:['まいたけ','舞茸'],
 chickenBreast:['鶏むね肉','鶏胸肉','鶏むね','鶏胸'],chickenThigh:['鶏もも肉','鶏モモ肉','鶏もも'],groundPork:['豚ひき肉','豚挽肉','豚挽き肉'],beanSprouts:['緑豆もやし','もやし'],enoki:['えのきたけ','えのき','エノキ'],pork:['豚ロース','豚肉'],beef:['牛もも肉','牛肉'],egg:['鶏卵','卵','たまご'],tofu:['絹ごし豆腐','絹豆腐'],firmTofu:['木綿豆腐'],rice:['白米','ごはん'],spinach:['冷凍ほうれん草','ほうれん草'],pepper:['ピーマン'],onion:['たまねぎ','玉ねぎ','玉葱'],carrot:['にんじん','人参'],tuna:['ツナ'],mackerel:['さば水煮缶','さば缶'],salmon:['生鮭','鮭'],shimeji:['ぶなしめじ','しめじ']
}
export function parseRecipeQuery(raw:string):RecipeQuery{
 let rest=raw.normalize('NFKC').trim().slice(0,120)
 const result:RecipeQuery={foods:[],maxMinutes:null,minProtein:null,highProtein:false,onlyStock:false,preferExpiry:false,preferTimed:false,unknown:''}
 // Refuse negated, disjunctive, or avoidance expressions rather than silently reverse intent.
 if(/なし|抜き|除外|苦手|アレルギー|使わ|入れな|避け|以外|または|もしくは|どちらか|不要|以上の時間|未満/.test(rest.replace(/買い足しなし/g,'')))return {...result,unknown:rest}
 rest=rest.replace(/(\d{1,3})\s*分以内/g,(whole,n:string)=>{const value=Number(n);if(value<1||value>240)return whole;result.maxMinutes=result.maxMinutes===null?value:Math.min(result.maxMinutes,value);return ' '})
 rest=rest.replace(/(?:たんぱく質|タンパク質|蛋白質)\s*(\d{1,3}(?:\.\d)?)\s*g以上/gi,(whole,n:string)=>{const value=Number(n);if(value<=0||value>200)return whole;result.minProtein=result.minProtein===null?value:Math.max(result.minProtein,value);return ' '})
 const flags:[RegExp,'highProtein'|'onlyStock'|'preferExpiry'|'preferTimed'][]=[
 [/高(?:たんぱく|タンパク|蛋白)(?:質)?/g,'highProtein'],
 [/買い足しなし|在庫だけ|冷蔵庫の食材だけ/g,'onlyStock'],
 [/期限が近い食材|残り物を優先|使い切り/g,'preferExpiry'],
 [/特売|期間限定価格/g,'preferTimed']]
 for(const [pattern,key] of flags)rest=rest.replace(pattern,()=>{result[key]=true;return ' '})
 const names=foodIds().flatMap(food=>[foods[food].name,...(aliases[food]??[])].map(name=>({food,name}))).sort((a,b)=>b.name.length-a.name.length)
 for(const {food,name} of names)if(rest.includes(name)){result.foods.push(food);rest=rest.split(name).join(' ')}
 result.foods=[...new Set(result.foods)]
 result.unknown=rest.replace(/(?:を使って|を使う|で作れる|で作る|が食べたい|が欲しい|にしたい|を探す|の料理|料理|レシピ|ください|お願い|と|で|を|、|・|\s)+/g,'').trim()
 if(result.onlyStock&&result.preferTimed)result.unknown+='（在庫のみと買い足し価格は同時指定できません）'
 return result
}
export function queryMatches(recipe:Recipe,query:RecipeQuery){
 if(query.unknown)return false
 if(query.maxMinutes!==null&&recipe.minutes>query.maxMinutes)return false
 if(query.minProtein!==null){const p=totalNutrient([{recipe,servings:1}],'protein');if(p.missing||p.value===null||p.value<query.minProtein)return false}
 return true
}
export function proteinRank(recipe:Recipe){
 const p=totalNutrient([{recipe,servings:1}],'protein')
 return p.missing||p.value===null?-1:p.value
}

/** Literal recipe-name search, not an ingredient or allergy inference. */
const nameAliases:Record<string,readonly string[]>={
 'pork-ginger':['生姜焼き','しょうが焼き'],
 'chicken-teriyaki':['鶏の照り焼き','鶏肉の照り焼き'],
 'beef-potato':['肉じゃが'],
 'egg-omelet':['卵焼き','玉子焼き','たまご焼き'],
 'tofu-steak':['豆腐ステーキ'],
 'chicken-egg-oyako':['親子煮','親子とじ'],
}
function nameKey(s:string){return s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60)).replace(/[\s・]/g,'')}
export function recipeNameMatches(recipe:Recipe,raw:string){
 const words=raw.normalize('NFKC').trim().split(/\s+/).map(nameKey).filter(Boolean)
 const haystack=[recipe.name,...(nameAliases[recipe.id]??[])].map(nameKey).join(' ')
 return words.every(word=>haystack.includes(word))
}

/** Search labels and known aliases in the food picker; selection still requires an exact catalog ID. */
export function foodNameMatches(id:FoodId,raw:string){
 const key=nameKey(raw)
 if(!key)return true
 const readings=id==='tofu'||id==='firmTofu'?['とうふ']:[]
 return [foods[id].name,...(aliases[id]??[]),...readings].some(value=>nameKey(value).includes(key))
}
