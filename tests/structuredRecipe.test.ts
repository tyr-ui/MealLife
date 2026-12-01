import {expect,it} from 'vitest'
import {parseStructuredRecipe} from '../src/domain/structuredRecipe'
import {parseIngredientPaste,confirmedPasteRows} from '../src/domain/ingredientPaste'
const base={'@type':'Recipe',name:'架空の卵料理',url:'https://example.com/recipe',recipeYield:'２人分',recipeIngredient:['卵 100g','キャベツ 200g'],recipeInstructions:'保存しない手順',image:'https://example.com/image.jpg'}
it('JSON-LDから必要な項目のみ抽出し、既存の材料確認につなげる',()=>{
 const r=parseStructuredRecipe(JSON.stringify({'@graph':[{'@type':'WebPage'},base]}))
 expect(r).toEqual({title:base.name,url:base.url,servings:'2',ingredients:'卵 100g\nキャベツ 200g'})
 expect(confirmedPasteRows(parseIngredientPaste(r.ingredients))).toEqual([{food:'egg',grams:'100'},{food:'cabbage',grams:'200'}])
})
it('不明な人数・危険なURLを採用せず、曖昧な材料と複数レシピを拒否する',()=>{
 const r=parseStructuredRecipe(JSON.stringify({...base,url:'javascript:alert(1)',recipeYield:'2〜3人分'}))
 expect(r.url).toBe('')
 expect(r.servings).toBe('')
 expect(parseStructuredRecipe(JSON.stringify({...base,recipeYield:['2','2人分']})).servings).toBe('2')
 expect(parseStructuredRecipe(JSON.stringify({...base,recipeYield:['2','4']})).servings).toBe('')
 expect(()=>parseStructuredRecipe(JSON.stringify([base,base]))).toThrow()
 expect(()=>parseStructuredRecipe(JSON.stringify({...base,recipeIngredient:[{name:'卵',value:1}]}))).toThrow()
 expect(()=>parseStructuredRecipe('https://example.com')).toThrow()
 expect(()=>parseStructuredRecipe('a'.repeat(250001))).toThrow()
})
