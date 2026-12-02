// Isolated emulator candidate. Does not modify or delete source snapshots.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import {type CloudSession} from './cloud'
import {readActiveCatalog} from './activePagedCatalog'
import {parseArchiveManifest,type ArchiveSnapshot} from './archiveSnapshot'
import {normalizeArchivePair,type NormalizedArchive} from './normalizedArchive'
import {dataJson} from './sharedState'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
async function json(ref:DocumentReference){
 const value=(await getDocFromServer(ref)).data()?.json
 if(typeof value!=='string')throw Error('元の履歴文書がありません。')
 return value
}
async function snapshot(ref:DocumentReference):Promise<ArchiveSnapshot>{
 const manifest=parseArchiveManifest(await json(ref)),parts:Record<string,string>={}
 for(const {key} of manifest.parts){
  if(Object.hasOwn(parts,key))throw Error('元の履歴索引が重複しています。')
  parts[key]=await json(doc(ref,'parts',key))
 }
 return {manifest,parts}
}
export async function saveNormalizedArchive(session:CloudSession,id:string){
 if(session.db.app.options.projectId!=='demo-meallife'||!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('正規化保存はエミュレーター専用です。')
 const {db,household,uid,member}=session,base=doc(db,'households',household)
 const lock=doc(base,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data(),index=await readActiveCatalog(session,before)
 const generation=index.generations.find(g=>g.id===id)
 if(!generation)throw Error('確定済みの履歴世代がありません。')
 const sharedRef=doc(base,'archiveTrials',id),personalRef=doc(base,'private',uid,'archiveTrials',id)
 const [shared,personal]=await Promise.all([snapshot(sharedRef),snapshot(personalRef)])
 if(shared.manifest.cutoff!==generation.cutoff)throw Error('元の履歴基準日が一致しません。')
 const normalized=await normalizeArchivePair(shared,personal,member)
 async function save(ref:DocumentReference,value:NormalizedArchive,source:DocumentReference,original:ArchiveSnapshot,write:boolean){
  const manifest=dataJson(value.manifest,750000),parts=Object.entries(value.parts)
  if(new TextEncoder().encode(JSON.stringify({json:manifest})).length+parts.reduce((n,[key,value])=>n+key.length+new TextEncoder().encode(JSON.stringify({json:value})).length,0)>4_000_000)throw Error('正規化履歴の一括保存容量を超えています。')
  if(write)await runTransaction(db,async tx=>{
   const [current,old,target]=await Promise.all([tx.get(lock),tx.get(source),tx.get(ref)])
   if(!same(current.data(),before)||old.data()?.json!==JSON.stringify(original.manifest))throw Error('元の履歴が変更されました。')
   if(target.exists()){
    if(target.data().json!==manifest)throw Error('既存の正規化履歴が一致しません。')
    return
   }
   tx.set(ref,{json:manifest})
   for(const [key,value] of parts)tx.set(doc(ref,'parts',key),{json:value})
  },{maxAttempts:3})
  // Check persisted data, including on retries and the partner's shared read.
  if(await json(ref)!==manifest)throw Error('共有の正規化履歴が一致しません。')
  for(const [key,value] of parts)if(await json(doc(ref,'parts',key))!==value)throw Error('正規化履歴の本文が一致しません。')
 }
 await save(doc(base,'normalizedArchives',id),normalized.shared,sharedRef,shared,member==='m1')
 await save(doc(base,'private',uid,'normalizedArchives',id),normalized.personal,personalRef,personal,true)
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 return normalized
}
