import {foodIds,foods,type FoodId} from './catalog'
export type PasteRow={source:string;food:FoodId|'';grams:string;omit:boolean}
const aliases:Partial<Record<FoodId,readonly string[]>>={
 pasta:['乾燥パスタ','乾燥スパゲティ'],milk:['牛乳'],maitake:['舞茸'],
 chickenBreast:['鶏むね肉','鶏胸肉','鶏胸肉（皮なし）'],chickenThigh:['鶏もも','鶏モモ肉'],
 groundPork:['豚挽肉','豚挽き肉'],beanSprouts:['もやし'],enoki:['えのき','エノキ'],
 egg:['卵','たまご'],onion:['玉ねぎ','玉葱'],carrot:['人参'],ginger:['生姜'],
 soy:['濃口しょうゆ','濃口醤油'],salt:['塩'],sugar:['上白糖'],starch:['片栗粉'],
 rice:['炊いた白米','炊いたごはん'],firmTofu:['木綿とうふ'],tofu:['絹ごしとうふ'],
}
const key=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
export function foodFor(name:string):FoodId|''{
 const normalized=key(name)
 const found=foodIds().filter(id=>[foods[id].name,...(aliases[id]??[])].some(n=>key(n)===normalized))
 return found.length===1?found[0]!:''
}
const weight=/^(\d+(?:\.\d+)?)\s*(kg|g)$/i
export function validPasteWeight(grams:number){
 return grams>0&&grams<=10000&&Number.isInteger(grams*4)
}
function gramsFor(raw:string){
 const m=raw.match(weight)
 if(!m)return ''
 const grams=Number(m[1])*(m[2]?.toLowerCase()==='kg'?1000:1)
 return validPasteWeight(grams)?String(grams):''
}
export function parseIngredientPaste(raw:string):PasteRow[]{
 if(raw.length>6000)throw Error('材料一覧は6000文字以内にしてください。')
 const lines=raw.split(/\r\n|\n|\r/).map(line=>line.normalize('NFKC').trim()).filter(Boolean)
 if(lines.length>80)throw Error('材料一覧は80行以内にしてください。')
 const rows:PasteRow[]=[]
 for(let i=0;i<lines.length;i++){
  const line=lines[i]!
  const clean=line.replace(/^[・●•]\s*/,'')
  // Match a whole ingredient name and a single explicit mass. No approximate/range/volume conversion.
  const match=clean.match(/^(.+?)[\s:：]*(\d+(?:\.\d+)?\s*(?:kg|g))$/i)
  if(match){
   const name=match[1]!.trim().replace(/[:：]\s*$/,'')
   // Without a separator a fractional/range quantity must not be partly interpreted as a name.
   rows.push({source:line,food:foodFor(name),grams:gramsFor(match[2]!),omit:false})
  }else if(i+1<lines.length&&weight.test(lines[i+1]!)){
   const next=lines[++i]!
   rows.push({source:line+' / '+next,food:foodFor(clean),grams:gramsFor(next),omit:false})
  }else{
   // Unsupported amounts still retain the full source for manual correction.
   const name=clean.split(/[\s:：]+/)[0]??''
   rows.push({source:line,food:foodFor(name),grams:'',omit:false})
  }
 }
 if(rows.length>40)throw Error('確認できる材料は40行までです。')
 return rows
}
export function confirmedPasteRows(rows:PasteRow[]){
 const combined=new Map<FoodId,number>()
 for(const row of rows){
  if(row.omit)continue
  const grams=Number(row.grams)
  if(!row.food||!foodIds().includes(row.food)||!validPasteWeight(grams))throw Error('未確認の材料・正味量があります。修正するか、対象外にする理由を確認してください。')
  combined.set(row.food,(combined.get(row.food)??0)+grams)
 }
 if(!combined.size||combined.size>20||[...combined.values()].some(g=>g>10000))throw Error('登録できるのは合計10000g以下の材料1〜20種類です。')
 return [...combined].map(([food,grams])=>({food,grams:String(grams)}))
}
