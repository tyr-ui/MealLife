import {isRecipeUrl} from './recipeLinks'
export type ImportedRecipe={title:string;url:string;servings:string;ingredients:string}
function record(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v)}
function text(v:unknown,max:number){return typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():''}
function servings(value:unknown):string{
 const list=Array.isArray(value)?value:[value]
 if(!list.length||list.length>10)return ''
 const parsed=list.map(v=>{
  if(typeof v==='number')return Number.isInteger(v)&&v>=1&&v<=20?String(v):''
  if(typeof v!=='string')return ''
  const m=v.normalize('NFKC').trim().match(/^(\d{1,2})(?:\s*(?:人分|人|servings?))?$/i)
  return m&&Number(m[1])>=1&&Number(m[1])<=20?String(Number(m[1])):''
 })
 return parsed[0]&&parsed.every(v=>v===parsed[0])?parsed[0]:''
}
export function parseStructuredRecipe(raw:string):ImportedRecipe{
 if(!raw.trim()||raw.length>250000)throw Error('JSONデータは25万文字以内で入力してください。')
 let value:unknown
 try{value=JSON.parse(raw)}catch{throw Error('JSON形式のレシピデータを指定してください。HTMLやURLだけでは読み取れません。')}
 const pending:unknown[]=[value],found:Record<string,unknown>[]=[]
 let visited=0
 while(pending.length){
  if(++visited>1000)throw Error('データの構造が複雑すぎます。')
  const node=pending.pop()
  if(Array.isArray(node)){if(node.length+pending.length>1000)throw Error('データの構造が複雑すぎます。');for(const item of node)pending.push(item);continue}
  if(!record(node))continue
  const types=Array.isArray(node['@type'])?node['@type']:[node['@type']]
  if(types.some(t=>t==='Recipe'||t==='https://schema.org/Recipe'||t==='http://schema.org/Recipe'))found.push(node)
  if(node['@graph']!==undefined)pending.push(node['@graph'])
 }
 if(found.length!==1)throw Error(found.length?'複数のレシピが含まれます。1件ずつ指定してください。':'Recipe型のレシピが見つかりません。')
 const r=found[0]!
 const title=text(r.name,80)
 if(!title)throw Error('料理名を確認してください（80文字以内）。')
 if(!Array.isArray(r.recipeIngredient)||r.recipeIngredient.length<1||r.recipeIngredient.length>40)throw Error('材料は1〜40件の文字列で指定してください。')
 const ingredients=r.recipeIngredient.map(v=>{
  const s=text(v,300)
  if(!s||/[\r\n]/.test(s))throw Error('材料に未対応の形式があります。材料一覧を貼り付ける方式を利用してください。')
  return s
 }).join('\n')
 if(ingredients.length>6000)throw Error('材料一覧が6000文字を超えています。')
 const page=record(r.mainEntityOfPage)?r.mainEntityOfPage['@id']:r.mainEntityOfPage
 const urlCandidate=text(r.url,2048)||text(page,2048)
 return {title,url:isRecipeUrl(urlCandidate)?urlCandidate:'',servings:servings(r.recipeYield),ingredients}
}
