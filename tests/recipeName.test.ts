import {expect,it} from 'vitest'
import {findRecipe} from '../src/domain/catalog'
import {recipeNameMatches,parseRecipeQuery,queryMatches} from '../src/domain/recipeQuery'
it('料理名の部分一致・表記揺れ・限定した別名を検索する',()=>{
 const pork=findRecipe('pork-ginger')!
 expect(recipeNameMatches(pork,'生姜焼き')).toBe(true)
 expect(recipeNameMatches(pork,'豚ロース しょうが焼き')).toBe(true)
 expect(recipeNameMatches(pork,'ショウガ焼き')).toBe(true)
 expect(recipeNameMatches(pork,'麻婆豆腐')).toBe(false)
 expect(recipeNameMatches(findRecipe('beef-potato')!,'肉じゃが')).toBe(true)
 expect(recipeNameMatches(pork,'')).toBe(true)
 expect(queryMatches(pork,parseRecipeQuery('10分以内'))).toBe(false)
 expect(queryMatches(pork,parseRecipeQuery('15分以内'))).toBe(true)
})
