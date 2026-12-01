// Read-only browser integration for the isolated emulator. Production mode
// never accesses these experimental collections.
import { doc,getDocFromServer,runTransaction,type DocumentReference } from 'firebase/firestore'
import type { CloudSession } from './cloud'
import { parseArchiveManifest } from './archiveSnapshot'
import { readArchivePeriod } from './archivePeriod'
import { activeGenerationIndex,mergeGenerationMonth } from './generationHistory'
import { decodeShared,decodePersonal } from './sharedState'

export function archiveBrowserEnabled(){
 return import.meta.env.VITE_MEALLIFE_EMULATORS==='1'&&import.meta.env.VITE_FIREBASE_PROJECT_ID==='demo-meallife'&&['127.0.0.1','localhost'].includes(location.hostname)
}
export async function readBrowserHistory(session:CloudSession,month:string){
 if(!archiveBrowserEnabled()||session.db.app.options.projectId!=='demo-meallife')throw Error('履歴閲覧は試験環境専用です。')
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('年月を指定してください。')
 const {db,household,uid,member}=session
 const lockRef=doc(db,'households',household,'migrationControl','lock')
 const before=(await getDocFromServer(lockRef)).data()
 if(!before)throw Error('試験用の分割履歴が準備されていません。')
 const chain=activeGenerationIndex(before).generations
 const latest=chain.at(-1)!
 async function json(ref:DocumentReference){
  const data=(await getDocFromServer(ref)).data()
  if(typeof data?.json!=='string')throw Error('履歴文書が見つかりません。')
  return data.json
 }
 const periods=await Promise.all(chain.map(async generation=>{
  const sharedRef=doc(db,'households',household,'archiveTrials',generation.id)
  const personalRef=doc(db,'households',household,'private',uid,'archiveTrials',generation.id)
  const [shared,personal]=await Promise.all([json(sharedRef).then(parseArchiveManifest),json(personalRef).then(parseArchiveManifest)])
  if(shared.cutoff!==generation.cutoff)throw Error('履歴世代の基準日が一致しません。')
  return readArchivePeriod(shared,personal,member,month,key=>json(doc(sharedRef,'parts',key)),key=>json(doc(personalRef,'parts',key)))
 }))
 const current=await runTransaction(db,async tx=>{
  const [lock,a,b]=await Promise.all([tx.get(lockRef),tx.get(doc(db,'households',household,'dailyTrials',latest.id)),tx.get(doc(db,'households',household,'private',uid,'dailyTrials',latest.id))])
  if(JSON.stringify(lock.data())!==JSON.stringify(before))throw Error('履歴世代が変更されました。')
  if(!a.exists()||!b.exists())throw Error('本人の試験保存が準備されていません。')
  return {shared:decodeShared(a.data()),personal:decodePersonal(b.data().json)}
 },{maxAttempts:3})
 const after=(await getDocFromServer(lockRef)).data()
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error('履歴世代が変更されました。')
 return mergeGenerationMonth(chain,periods,current,member,month)
}
