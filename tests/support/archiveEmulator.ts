// Emulator-only prototype. Not imported by the application or production build.
import { doc,getDocFromServer,runTransaction,type DocumentReference,type Firestore } from 'firebase/firestore'
import { buildArchiveSnapshots,parseArchiveManifest,restoreArchiveSnapshots,type ArchiveSnapshot } from '../../src/data/archiveSnapshot'
import { cloudReferences,type CloudSession } from '../../src/data/cloud'
import { decodePersonal,decodeShared,joinShared,sharedDocumentSchema,splitSharedState } from '../../src/data/sharedState'
import { readArchivePeriod } from '../../src/data/archivePeriod'
import { dataJson } from '../../src/data/sharedState'

function ensureEmulator(db:Firestore){
 if(!process.env.FIRESTORE_EMULATOR_HOST||db.app.options.projectId!=='demo-meallife')throw Error('エミュレーター専用です。')
}
function references(session:CloudSession,id:string){
 ensureEmulator(session.db)
 if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('試験IDが無効です。')
 return {shared:doc(session.db,'households',session.household,'archiveTrials',id),
  personal:doc(session.db,'households',session.household,'private',session.uid,'archiveTrials',id)}
}
export async function saveArchiveTrial(session:CloudSession,id:string,today:string){
 const refs=references(session,id)
 const source=cloudReferences(session)
 return runTransaction(session.db,async tx=>{
  const [shared,personal,existingShared,existingPersonal]=await Promise.all([tx.get(source.shared),tx.get(source.personal),tx.get(refs.shared),tx.get(refs.personal)])
  if(existingShared.exists()||existingPersonal.exists())throw Error('試験保存は既に存在します。')
  const data=sharedDocumentSchema.parse(shared.data())
  const own=decodePersonal(personal.data()?.json)
  const joined=joinShared(decodeShared(data),own,session.member)
  const split=splitSharedState(joined,session.member)
  if(new Set(own.eaten).size!==own.eaten.length||own.eaten.length!==split.personal.eaten.length||own.eaten.some(value=>!split.personal.eaten.includes(value)))throw Error('孤立した食事確認があります。')
  const result=await buildArchiveSnapshots(joined,today,session.member,{shared:data.revision,personal:personal.data()?.revision??0})
  for(const scope of ['shared','personal'] as const){
   const snapshot=result[scope],ref=refs[scope]
   tx.set(ref,{json:dataJson(snapshot.manifest,750000)})
   for(const [key,json] of Object.entries(snapshot.parts))tx.set(doc(ref,'parts',key),{json})
  }
  return {shared:result.shared.manifest,personal:result.personal.manifest}
 },{maxAttempts:3})
}
async function readSnapshot(ref:DocumentReference):Promise<ArchiveSnapshot>{
 const data=(await getDocFromServer(ref)).data()
 if(typeof data?.json!=='string')throw Error('試験索引がありません。')
 const manifest=parseArchiveManifest(data.json)
 if(new Set(manifest.parts.map(p=>p.key)).size!==manifest.parts.length)throw Error('履歴索引が重複しています。')
 const entries=await Promise.all(manifest.parts.map(async({key})=>{
  const item=(await getDocFromServer(doc(ref,'parts',key))).data()
  if(typeof item?.json!=='string')throw Error('分割文書がありません。')
  return [key,item.json] as const
 }))
 return {manifest,parts:Object.fromEntries(entries)}
}
export async function readArchiveTrial(session:CloudSession,id:string){
 const refs=references(session,id)
 const [shared,personal]=await Promise.all([readSnapshot(refs.shared),readSnapshot(refs.personal)])
 return restoreArchiveSnapshots(shared,personal,session.member)
}

export async function readArchiveTrialMonth(session:CloudSession,id:string,month:string){
 const refs=references(session,id)
 async function manifest(ref:DocumentReference){
  const data=(await getDocFromServer(ref)).data()
  if(typeof data?.json!=='string')throw Error('試験索引がありません。')
  return parseArchiveManifest(data.json)
 }
 async function part(ref:DocumentReference,key:string){
  const data=(await getDocFromServer(doc(ref,'parts',key))).data()
  if(typeof data?.json!=='string')throw Error('分割文書がありません。')
  return data.json
 }
 const [shared,personal]=await Promise.all([manifest(refs.shared),manifest(refs.personal)])
 return readArchivePeriod(shared,personal,session.member,month,key=>part(refs.shared,key),key=>part(refs.personal,key))
}
