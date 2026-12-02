// Immutable, content-addressed pages. v1 remains the authority until cutover.
import {z} from 'zod'
import {generationEntrySchema,validateGenerationSequence,parseGenerationIndex,type Generation,type GenerationIndex} from './generationHistory'
export const catalogPageSize=32
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const integer=z.number().int().min(1).max(2147483647)
const pageBody=z.strictObject({version:z.literal(2),number:integer,previous:digest.nullable(),generations:z.array(generationEntrySchema).min(1).max(catalogPageSize)})
const pageSchema=pageBody.extend({digest})
const rootBody=z.strictObject({version:z.literal(2),revision:integer,pageCount:integer,head:digest,latest:generationEntrySchema})
const rootSchema=rootBody.extend({digest})
export type CatalogPage=z.infer<typeof pageSchema>
export type CatalogRoot=z.infer<typeof rootSchema>
type ReadPage=(id:string)=>Promise<unknown>
const hash=async(value:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('')
async function makePage(value:z.infer<typeof pageBody>){
 const body=pageBody.parse(value)
 return {...body,digest:await hash(body)}
}
async function makeRoot(revision:number,page:CatalogPage){
 const body=rootBody.parse({version:2,revision,pageCount:page.number,head:page.digest,latest:page.generations.at(-1)})
 return {...body,digest:await hash(body)}
}
export async function parseCatalogRoot(value:unknown){
 const {digest:expected,...body}=rootSchema.parse(value)
 if(expected!==await hash(body)||body.pageCount!==Math.ceil(body.revision/catalogPageSize))throw Error('世代カタログのルートが一致しません。')
 return {...body,digest:expected}
}
export async function parseCatalogPage(value:unknown,id:string){
 const {digest:expected,...body}=pageSchema.parse(value)
 if(expected!==id||expected!==await hash(body))throw Error('世代カタログページが破損しています。')
 validateGenerationSequence(body.generations)
 return {...body,digest:expected}
}
export async function buildPagedCatalog(input:Generation[]){
 const rows=validateGenerationSequence(input)
 const pages:CatalogPage[]=[]
 for(let i=0;i<rows.length;i+=catalogPageSize){
  pages.push(await makePage({version:2,number:pages.length+1,previous:pages.at(-1)?.digest??null,generations:rows.slice(i,i+catalogPageSize)}))
 }
 return {root:await makeRoot(rows.length,pages.at(-1)!),pages}
}
export const convertLegacyCatalog=(index:GenerationIndex)=>buildPagedCatalog(parseGenerationIndex(index).generations)
export async function readPagedCatalog(value:unknown,read:ReadPage){
 const root=await parseCatalogRoot(value),pages:CatalogPage[]=[]
 let id:string|null=root.head
 for(let number=root.pageCount;number>=1;number--){
  if(!id)throw Error('世代カタログページが不足しています。')
  const page=await parseCatalogPage(await read(id),id)
  const expected=number===root.pageCount?root.revision-(number-1)*catalogPageSize:catalogPageSize
  if(page.number!==number||page.generations.length!==expected||(number===1)!==(page.previous===null))throw Error('世代カタログのページ順または件数が一致しません。')
  pages.push(page);id=page.previous
 }
 if(id!==null)throw Error('世代カタログの先頭が一致しません。')
 pages.reverse()
 const generations=validateGenerationSequence(pages.flatMap(p=>p.generations))
 const latest=generations.at(-1)!
 if(generations.length!==root.revision||latest.id!==root.latest.id||latest.cutoff!==root.latest.cutoff)throw Error('世代カタログの現行世代が一致しません。')
 return {root,pages,generations}
}
// Read the verified chain to reject reuse of an older generation ID. Only
// the new tail page needs writing; prior pages and root are not mutated.
export async function appendPagedCatalog(value:unknown,read:ReadPage,next:Generation){
 const {root,pages,generations}=await readPagedCatalog(value,read)
 const checked=generationEntrySchema.parse(next)
 if(checked.cutoff<=root.latest.cutoff||generations.some(g=>g.id===checked.id))throw Error('新しい世代の順序またはIDが無効です。')
 const tail=pages.at(-1)!
 const page=await makePage(tail.generations.length===catalogPageSize?
  {version:2,number:tail.number+1,previous:tail.digest,generations:[checked]}:
  {version:2,number:tail.number,previous:tail.previous,generations:[...tail.generations,checked]})
 return {root:await makeRoot(root.revision+1,page),page}
}
