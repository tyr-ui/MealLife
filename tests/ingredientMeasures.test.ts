import {expect,it} from 'vitest'
import {parseMeasureAmount,suggestedMeasure,spoonGrams,convertMeasure} from '../src/domain/ingredientMeasures'
it('標準計量スプーンの食材別目安を使い、個数や容量は推測しない',()=>{
 expect(spoonGrams('soy','大さじ')).toBe(18)
 expect(spoonGrams('sugar','小さじ')).toBe(3)
 expect(spoonGrams('starch','大さじ')).toBe(9)
 expect(spoonGrams('egg','個')).toBeUndefined()
 expect(spoonGrams('oil','ml')).toBeUndefined()
 expect(convertMeasure('1/2','18')).toEqual({grams:9,rounded:false})
 expect(convertMeasure('2','50')).toEqual({grams:100,rounded:false})
 expect(convertMeasure('1/3','10')).toEqual({grams:3.25,rounded:true})
 expect(convertMeasure('1','0.1')).toBeUndefined()
 expect(convertMeasure('2','6000')).toBeUndefined()
})
it('全角や分数を認識するが、範囲・適量・不正値は採用しない',()=>{
 expect(suggestedMeasure('こいくちしょうゆ 大さじ１／２')).toEqual({unit:'大さじ',amount:'1/2'})
 expect(suggestedMeasure('卵 2個')).toEqual({unit:'個',amount:'2'})
 expect(suggestedMeasure('卵 / 2個')).toEqual({unit:'個',amount:'2'})
 expect(suggestedMeasure('卵 1〜2個')).toBeUndefined()
 expect(suggestedMeasure('塩 適量')).toBeUndefined()
 expect(parseMeasureAmount('1/0')).toBeUndefined()
 expect(parseMeasureAmount('1e3')).toBeUndefined()
 expect(parseMeasureAmount('0')).toBeUndefined()
})
