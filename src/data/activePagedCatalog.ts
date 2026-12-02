// Test-only v2 lock: fixed-size tail plus immutable, shared sealed pages.
// Rules compare actual generation lists at conversion and on append; hashes
// detect accidental corruption but are not a substitute for authorization.
import {doc,getDocFromServer,runTransaction} from 'firebase/firestore'
import {z} from 'zod'
import type {CloudSession} from './cloud'
import {activeGenerationIndex,appendGeneration,type Generation,type GenerationIndex} from './generationHistory'
import {convertLegacyCatalog,readPagedCatalog,parseCatalogRoot,parseCatalogPage,appendPagedCatalog,catalogPageSize,type CatalogRoot,type CatalogPage} from './pagedGenerationCatalog'
export type PagedActiveIndex=CatalogRoot&{tail:CatalogPage}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const dailySchema=z.object({mode:z.literal('daily'),trial:z.string(),cutoff:z.iso.date(),index:z.unknown()})
export function catalogPageRef(session:CloudSession,digest:string){
 if(session.db.app.options.projectId!=='demo-meallife'||!/^[a-f0-9]{64}$/.test(digest))throw Error('世代カタログはエミュレーター専用です。')
 return doc(session.db,'households',session.household,'sealedCatalogPages',digest)
}
async function pagedReader(session:CloudSession,value:unknown){
 const {tail,...raw}=z.object({version:z.literal(2),tail:z.unknown()}).loose().parse(value)
 const root=await parseCatalogRoot(raw),page=await parseCatalogPage(tail,root.head)
 const read=async(digest:string)=>{
  if(digest===root.head)return page
  const snapshot=await getDocFromServer(catalogPageRef(session,digest))
  if(!snapshot.exists())throw Error('確定カタログページがありません。')
  return snapshot.data()
 }
 return {root,page,read}
}
export async function readActiveCatalog(session:CloudSession,value:unknown){
 const daily=dailySchema.parse(value)
 if(!daily.index||typeof daily.index!=='object'||!('version' in daily.index)||daily.index.version!==2){
  const index=activeGenerationIndex(value)
  return {index,generations:index.generations}
 }
 const {root,page,read}=await pagedReader(session,daily.index)
 if(root.latest.id!==daily.trial||root.latest.cutoff!==daily.cutoff)throw Error('現行の履歴世代が一致しません。')
 const result=await readPagedCatalog(root,read)
 return {index:{...root,tail:page},generations:result.generations}
}
export async function appendActiveCatalog(session:CloudSession,value:unknown,next:Generation):Promise<{index:GenerationIndex|PagedActiveIndex;seal?:CatalogPage}>{
 const daily=dailySchema.parse(value)
 if(!daily.index||typeof daily.index!=='object'||!('version' in daily.index)||daily.index.version!==2)return {index:appendGeneration(activeGenerationIndex(value),next)}
 const {root,page,read}=await pagedReader(session,daily.index)
 if(root.latest.id!==daily.trial||root.latest.cutoff!==daily.cutoff)throw Error('現行の履歴世代が一致しません。')
 const added=await appendPagedCatalog(root,read,next)
 return {index:{...added.root,tail:added.page},...(page.generations.length===catalogPageSize?{seal:page}:{})}
}
// Only index metadata changes. The legacy sequence is checked by Rules,
// including every sealed page (at most three for a v1 conversion).
export async function activatePagedIndex(session:CloudSession){
 if(session.db.app.options.projectId!=='demo-meallife'||session.member!=='m1')throw Error('世帯管理者の試験環境専用です。')
 const lock=doc(session.db,'households',session.household,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data(),legacy=activeGenerationIndex(before)
 const {root,pages}=await convertLegacyCatalog(legacy)
 const tail=pages.at(-1)!,sealed=pages.slice(0,-1)
 const index={...root,tail}
 await runTransaction(session.db,async tx=>{
  const [current,...existing]=await Promise.all([tx.get(lock),...sealed.map(p=>tx.get(catalogPageRef(session,p.digest)))])
  if(!same(current.data(),before))throw Error('世代索引が変更されました。')
  if(existing.some(s=>s.exists()))throw Error('既存の確定カタログページがあります。')
  for(const p of sealed)tx.set(catalogPageRef(session,p.digest),p)
  tx.set(lock,{mode:'daily',trial:root.latest.id,cutoff:root.latest.cutoff,index})
 },{maxAttempts:3})
 return index
}
