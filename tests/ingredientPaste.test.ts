import {expect,it} from 'vitest'
import {parseIngredientPaste,confirmedPasteRows} from '../src/domain/ingredientPaste'
it('重量の明記された材料を照合し、全角・kg・改行形式を処理する',()=>{
 const rows=parseIngredientPaste('鶏むね肉 ２５０ｇ\nキャベツ\n0.2 kg\n卵 50g\n卵 50g')
 expect(confirmedPasteRows(rows)).toEqual([{food:'chickenBreast',grams:'250'},{food:'cabbage',grams:'200'},{food:'egg',grams:'100'}])
})
it('容量、個数、範囲、曖昧な品種と不明な材料を推測しない',()=>{
 const rows=parseIngredientPaste('しょうゆ 大さじ1\n卵 2個\nキャベツ 100〜150g\n豆腐 150g\n謎の調味料 5g\n水 100ml')
 expect(rows[0]?.grams).toBe('')
 expect(rows[1]?.grams).toBe('')
 expect(rows[2]?.food).toBe('')
 expect(rows[3]?.food).toBe('')
 expect(rows[4]?.food).toBe('')
 expect(()=>confirmedPasteRows(rows)).toThrow()
 expect(()=>confirmedPasteRows([{source:'卵',food:'egg',grams:'0.1',omit:false}])).toThrow()
 expect(()=>confirmedPasteRows([{source:'卵',food:'egg',grams:'6000',omit:false},{source:'卵',food:'egg',grams:'6000',omit:false}])).toThrow()
})
it('明示した対象外だけを除き、残りは確認済みの材料を使用する',()=>{
 const rows=parseIngredientPaste('卵 100g\n水 100ml')
 expect(confirmedPasteRows([rows[0]!,{...rows[1]!,omit:true}])).toEqual([{food:'egg',grams:'100'}])
 expect(()=>parseIngredientPaste('a'.repeat(6001))).toThrow()
})
