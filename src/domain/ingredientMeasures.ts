import type {FoodId} from './catalog'
export const measureUnits=['大さじ','小さじ','個','本','袋','パック','ml'] as const
export type MeasureUnit=typeof measureUnits[number]
// Japan Sport Council, HPSC, 調理の基本項目01: すり切り計量の目安.
export const spoonReference='https://www.jpnsport.go.jp/hpsc/study/nutrition/recipe/cooking/01.html'
const teaspoonGrams:Partial<Record<FoodId,number>>={
 soy:6,mirin:6,miso:6,salt:6,sugar:3,starch:3,vinegar:5,oil:4,canola:4,sesameOil:4,
}
export function parseMeasureAmount(raw:string){
 const s=raw.normalize('NFKC').replace(/⁄/g,'/').trim()
 const fraction=s.match(/^(\d{1,3})\s*\/\s*(\d{1,3})$/)
 const amount=fraction?Number(fraction[1])/Number(fraction[2]):/^\d{1,4}(?:\.\d{1,4})?$/.test(s)?Number(s):NaN
 return Number.isFinite(amount)&&amount>0&&amount<=10000?amount:undefined
}
export function suggestedMeasure(source:string):{unit:MeasureUnit;amount:string}|undefined{
 const s=source.normalize('NFKC').replace(/⁄/g,'/').trim()
 const prefix=s.match(/(?:^|\s)(大さじ|小さじ)\s*(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)$/)
 const suffix=s.match(/(?:^|\s)(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)\s*(大さじ|小さじ|個|本|袋|パック|ml)$/i)
 if(prefix&&parseMeasureAmount(prefix[2]!)!==undefined)return {unit:prefix[1] as MeasureUnit,amount:prefix[2]!}
 if(suffix&&parseMeasureAmount(suffix[1]!)!==undefined)return {unit:suffix[2]!.toLowerCase() as MeasureUnit,amount:suffix[1]!}
 return undefined
}
export function spoonGrams(food:FoodId,unit:MeasureUnit){
 const base=teaspoonGrams[food]
 return base&&unit==='小さじ'?base:base&&unit==='大さじ'?base*3:undefined
}
export function convertMeasure(amount:string,gramsPerUnit:string){
 const n=parseMeasureAmount(amount),weight=parseMeasureAmount(gramsPerUnit)
 if(n===undefined||weight===undefined)return undefined
 const exact=n*weight
 if(!Number.isFinite(exact)||exact<0.25||exact>10000)return undefined
 const grams=Math.round(exact*4)/4
 return {grams,rounded:Math.abs(exact-grams)>1e-9}
}
