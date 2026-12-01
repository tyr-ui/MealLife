import {expect,it} from 'vitest'
import {findRecipe,allergenFoods,safetyNotes} from '../src/domain/catalog'
import {nutrientAmount} from '../src/domain/composition'
import {parseRecipeQuery} from '../src/domain/recipeQuery'
it('追加食材の公的成分値・欠損・豚肉アレルギー・食材検索を保持する',()=>{
 expect(nutrientAmount('groundPork','protein',100)).toBe(17.7)
 expect(nutrientAmount('beanSprouts','kcal',100)).toBe(15)
 expect(nutrientAmount('enoki','calcium',100)).toBeNull()
 expect(allergenFoods.豚肉).toContain('groundPork')
 expect(safetyNotes(findRecipe('ground-pork-tofu-miso')!).join('')).toContain('75℃')
 expect(parseRecipeQuery('豚ひき肉ともやし').foods).toEqual(expect.arrayContaining(['groundPork','beanSprouts']))
})
