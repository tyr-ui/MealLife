// Test-only copy of an existing v1 catalog into immutable v2 pages.
import {doc,getDocFromServer,runTransaction} from 'firebase/firestore'
import type {CloudSession} from './cloud'
import {activeGenerationIndex} from './generationHistory'
import {convertLegacyCatalog,readPagedCatalog,parseCatalogRoot} from './pagedGenerationCatalog'
import {dataJson} from './sharedState'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
function refs(session:CloudSession){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('世代カタログはエミュレーター専用です。')
 const base=doc(session.db,'households',session.household)
 return {lock:doc(base,'migrationControl','lock'),root:(id:string)=>doc(base,'pagedCatalogs',id),page:(id:string,digest:string)=>doc(base,'pagedCatalogs',id,'pages',digest)}
}
export async function publishPagedCatalog(session:CloudSession){
 const r=refs(session)
 if(session.member!=='m1')throw Error('世帯管理者が世代カタログを作成してください。')
 const before=(await getDocFromServer(r.lock)).data(),index=activeGenerationIndex(before)
 const {root,pages}=await convertLegacyCatalog(index),id=root.latest.id
 const rootJson=dataJson(root,750000)
 await runTransaction(session.db,async tx=>{
  const [lock,old,...existing]=await Promise.all([tx.get(r.lock),tx.get(r.root(id)),...pages.map(p=>tx.get(r.page(id,p.digest)))])
  if(!same(lock.data(),before))throw Error('現行世代が変更されました。')
  if(old.exists()){
   if(old.data().json!==rootJson||existing.some((s,i)=>s.data()?.json!==dataJson(pages[i]!,750000)))throw Error('既存の世代カタログが一致しません。')
   return
  }
  if(existing.some(s=>s.exists()))throw Error('未確定の世代カタログが存在します。')
  tx.set(r.root(id),{json:rootJson})
  for(const p of pages)tx.set(r.page(id,p.digest),{json:dataJson(p,750000)})
 },{maxAttempts:3})
 return root
}
export async function verifyPublishedPagedCatalog(session:CloudSession){
 const r=refs(session),before=(await getDocFromServer(r.lock)).data(),index=activeGenerationIndex(before),id=index.generations.at(-1)!.id
 const rootDoc=(await getDocFromServer(r.root(id))).data()
 if(typeof rootDoc?.json!=='string')throw Error('世代カタログがありません。')
 const root=await parseCatalogRoot(JSON.parse(rootDoc.json))
 const read=await readPagedCatalog(root,async digest=>{
  const data=(await getDocFromServer(r.page(id,digest))).data()
  if(typeof data?.json!=='string')throw Error('世代カタログページがありません。')
  return JSON.parse(data.json)
 })
 if(!same(read.generations,index.generations)||!same((await getDocFromServer(r.lock)).data(),before))throw Error('従来の世代索引と一致しません。')
 return read
}
