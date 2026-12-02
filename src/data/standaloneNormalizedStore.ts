// Emulator-only rehearsal. No old manifests, old parts, or month routes.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import type {CloudSession} from './cloud'
import {readActiveCatalog} from './activePagedCatalog'
import type {Generation} from './generationHistory'
import {parseStandaloneNormalizedManifest,type NormalizedArchive} from './normalizedArchive'
import {readStandaloneNormalizedMonth} from './standaloneNormalizedHistory'
import {sharedDocumentSchema} from './sharedState'
import {compareNormalizedMonth,comparableMonth} from './normalizedHistory'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
async function json(ref:DocumentReference){
 const value=(await getDocFromServer(ref)).data()?.json
 if(typeof value!=='string')throw Error('正規化履歴文書がありません。')
 return value
}
export async function loadStoredNormalizedPair(session:CloudSession,generation:Generation,onRead:()=>void=()=>{}){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('独立履歴の確認はエミュレーター専用です。')
 const {db,household,uid}=session,base=doc(db,'households',household)
 async function load(scope:'shared'|'personal',ref:DocumentReference):Promise<NormalizedArchive>{
   onRead()
   const manifest=parseStandaloneNormalizedManifest(await json(ref),scope,generation.cutoff)
   const parts:Record<string,string>={}
   for(const {key} of manifest.parts){
    onRead()
    parts[key]=await json(doc(ref,'parts',key))
   }
   return {manifest,parts}
  }
 const [shared,personal]=await Promise.all([load('shared',doc(base,'normalizedArchives',generation.id)),load('personal',doc(base,'private',uid,'normalizedArchives',generation.id))])
 return {shared,personal}
}
export async function readStandaloneStoredMonth(session:CloudSession,month:string,verifiedLoad?:(generation:Generation)=>Promise<{shared:NormalizedArchive;personal:NormalizedArchive}>){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('独立履歴の確認はエミュレーター専用です。')
 const {db,household,uid,member}=session,base=doc(db,'households',household)
 const lock=doc(base,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data(),catalog=await readActiveCatalog(session,before),latest=catalog.generations.at(-1)!
 const current=await runTransaction(db,async tx=>{
  const [l,a,b]=await Promise.all([tx.get(lock),tx.get(doc(base,'dailyTrials',latest.id)),tx.get(doc(base,'private',uid,'dailyTrials',latest.id))])
  if(!same(l.data(),before)||!a.exists()||!b.exists())throw Error('現行の保存世代が変更されたか、本人文書がありません。')
  return {shared:sharedDocumentSchema.parse(a.data()),personal:b.data()}
 },{maxAttempts:3})
 let normalizedReads=0
 const history=await readStandaloneNormalizedMonth(catalog.generations,current,member,month,async generation=>{
  return verifiedLoad?verifiedLoad(generation):loadStoredNormalizedPair(session,generation,()=>{normalizedReads++})
 })
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 // Counters describe the ordinary independent reader only. A verified
 // loader may additionally consult original snapshots or recovery receipts.
 return {history,normalizedReads,sourceReads:0}
}
export async function verifyStandaloneStoredMonth(session:CloudSession,month:string){
 const independent=await readStandaloneStoredMonth(session,month)
 const comparison=await compareNormalizedMonth(session,month)
 if(!same(comparableMonth(independent.history),comparableMonth(comparison.history)))throw Error('独立履歴が従来方式と一致しません。')
 return independent
}
