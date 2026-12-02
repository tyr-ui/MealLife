// Fresh-household recovery candidate. Never use production credentials.
import { doc,getDocFromServer,runTransaction,type DocumentReference } from 'firebase/firestore'
import { z } from 'zod'
import { type CloudSession,cloudReferences } from './cloud'
import { readArchiveBackup,validateArchiveCurrent } from './archiveBackup'
import { openNormalizedBackup } from './normalizedSplitBackup'
import type { NormalizedArchive } from './normalizedArchive'
import { openSplitBackup } from './archiveSplitBackup'
import { type ArchiveSnapshot } from './archiveSnapshot'
import { readActiveCatalog } from './activePagedCatalog'
import { dataJson,decodeShared,sharedDocumentSchema } from './sharedState'
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const schema=z.strictObject({mode:z.literal('restoreConsent'),trial:z.string(),cutoff:z.iso.date(),index:z.unknown(),format:z.literal('normalized').optional()})
const plan=(value:unknown)=>schema.parse(value)
async function recoveryCatalog(session:CloudSession,lock:ReturnType<typeof plan>){
 return readActiveCatalog(session,{mode:'daily',trial:lock.trial,cutoff:lock.cutoff,index:lock.index})
}
function references(session:CloudSession){
 if(session.db.app.options.projectId!=='demo-meallife'||!/^restore-test-[a-z0-9-]{1,40}$/.test(session.household))throw Error('空の試験用世帯専用です。')
 const base=doc(session.db,'households',session.household)
 return {base,lock:doc(base,'migrationControl','lock'),legacy:cloudReferences(session)}
}
async function compareSnapshot(ref:DocumentReference,snapshot:ArchiveSnapshot|NormalizedArchive){
 if((await getDocFromServer(ref)).data()?.json!==dataJson(snapshot.manifest,750000))throw Error('復元先の履歴索引が一致しません。')
 for(const {key} of snapshot.manifest.parts){
  if((await getDocFromServer(doc(ref,'parts',key))).data()?.json!==snapshot.parts[key])throw Error('復元先の分割履歴が一致しません。')
 }
}
async function seedArchive(session:CloudSession,ref:DocumentReference,snapshot:ArchiveSnapshot|NormalizedArchive,lock:ReturnType<typeof plan>,write:boolean,proof?:{ref:DocumentReference;digest:string}){
 const r=references(session),json=dataJson(snapshot.manifest,750000)
 const entries=Object.entries(snapshot.parts)
 const bytes=new TextEncoder()
 if(entries.length>100||bytes.encode(JSON.stringify({json})).length+entries.reduce((n,[key,value])=>n+bytes.encode(key).length+bytes.encode(JSON.stringify({json:value})).length,0)>4_000_000)throw Error('復元候補の文書数または容量上限を超えています。')
 if(write){
  await runTransaction(session.db,async tx=>{
   const [state,old,legacy,receipt]=await Promise.all([tx.get(r.lock),tx.get(ref),tx.get(r.legacy.shared),proof?tx.get(proof.ref):Promise.resolve(undefined)])
   if(!same(plan(state.data()),lock)||legacy.exists())throw Error('復元先が変更されたか空ではありません。')
   if(old.exists()){
    if(old.data().json!==json||proof&&!same(receipt?.data(),{digest:proof.digest}))throw Error('復元先の履歴索引が一致しません。')
    return
   }
   if(proof){
    if(receipt?.exists())throw Error('復元先の照合記録が既に存在します。')
    tx.set(proof.ref,{digest:proof.digest})
   }
   tx.set(ref,{json})
   for(const [key,value] of entries)tx.set(doc(ref,'parts',key),{json:value})
  },{maxAttempts:3})
 }
 await compareSnapshot(ref,snapshot)
 if(proof&&!same((await getDocFromServer(proof.ref)).data(),{digest:proof.digest}))throw Error('復元先の照合記録が一致しません。')
}
export async function prepareMemberRecovery(session:CloudSession,file:Blob|readonly File[]){
 const r=references(session)
 const source=Array.isArray(file)?await openSplitBackup(file,session.member):undefined
 const single=source?undefined:await readArchiveBackup(file as Blob,session.member)
 const backup=source?.header??single!
 const lock=plan((await getDocFromServer(r.lock)).data())
 if(lock.format==='normalized')throw Error('正規化形式の復元先です。')
 const catalog=await recoveryCatalog(session,lock)
 if((backup.index.version===3)!==(catalog.index.version===2)||!same(backup.index.generations,catalog.generations))throw Error('復元世代の索引が一致しません。')
 if((await getDocFromServer(r.legacy.shared)).exists()||(await getDocFromServer(r.legacy.personal)).exists())throw Error('復元先は空の試験用世帯に限ります。')
 if(!decodeShared(backup.current.shared).members.every(m=>m.sharingReady))throw Error('両者の参加確認が必要です。')
 // Validate all split files before writing any candidates, then load one at a time.
 if(source)for(const {id} of backup.index.generations)await source.loadGeneration(id)
 for(const {id} of backup.index.generations){
  const generation=source?await source.loadGeneration(id):single!.generations.find(g=>g.id===id)!
  await seedArchive(session,doc(r.base,'archiveTrials',generation.id),generation.shared,lock,session.member==='m1')
  await seedArchive(session,doc(r.base,'private',session.uid,'archiveTrials',generation.id),generation.personal,lock,true)
 }
 return seedRecoveryCurrent(session,lock,backup.current)
}

async function seedRecoveryCurrent(session:CloudSession,lock:ReturnType<typeof plan>,input:unknown){
 const r=references(session),current=validateArchiveCurrent(input,session.member)
 const shared=doc(r.base,'dailyTrials',lock.trial),personal=doc(r.base,'private',session.uid,'dailyTrials',lock.trial)
 const approval=doc(r.base,'recoveryApprovals',lock.trial,'members',session.uid)
 const marker={trial:lock.trial,sharedRevision:current.shared.revision,personalRevision:current.personal.revision}
 return runTransaction(session.db,async tx=>{
  const [state,a,b,approved,legacy,legacyOwn]=await Promise.all([tx.get(r.lock),tx.get(shared),tx.get(personal),tx.get(approval),tx.get(r.legacy.shared),tx.get(r.legacy.personal)])
  if(!same(plan(state.data()),lock)||legacy.exists()||legacyOwn.exists())throw Error('復元先が変更されたか空ではありません。')
  const sameShared=a.exists()&&same(sharedDocumentSchema.parse(a.data()),current.shared)
  const own=b.data()
  if(approved.exists()){
   const saved=approved.data()
   if(saved.trial!==marker.trial||saved.sharedRevision!==marker.sharedRevision||saved.personalRevision!==marker.personalRevision||!sameShared||own?.revision!==current.personal.revision||own?.json!==current.personal.json)throw Error('保存済みの復元承認と一致しません。')
   return {approved:true as const,alreadyApproved:true}
  }
  if(b.exists())throw Error('本人の復元先に既存データがあります。')
  if(session.member==='m1'){
   if(a.exists())throw Error('共有の復元先に既存データがあります。')
   tx.set(shared,current.shared)
  }else if(!sameShared)throw Error('共有の現行バックアップが一致しません。')
  tx.set(personal,current.personal)
  tx.set(approval,marker)
  return {approved:true as const,alreadyApproved:false}
 },{maxAttempts:3})
}
export async function prepareNormalizedMemberRecovery(session:CloudSession,files:readonly File[]){
 const r=references(session),source=await openNormalizedBackup(files,session.member),header=source.header
 const lock=plan((await getDocFromServer(r.lock)).data())
 if(lock.format!=='normalized')throw Error('正規化形式専用の復元先ではありません。')
 const catalog=await recoveryCatalog(session,lock)
 if(!same(header.generations,catalog.generations))throw Error('復元世代の索引が一致しません。')
 if((await getDocFromServer(r.legacy.shared)).exists()||(await getDocFromServer(r.legacy.personal)).exists())throw Error('復元先は空の試験用世帯に限ります。')
 if(!decodeShared(header.current.shared).members.every(m=>m.sharingReady))throw Error('両者の参加確認が必要です。')
 // Verify all files and cross-generation references before writing anything.
 await source.verify()
 for(const g of header.generations){
  const allowed=(await getDocFromServer(doc(r.base,'normalizedRestoreGenerations',g.id))).data()
  if(!same(allowed,{cutoff:g.cutoff}))throw Error('復元先の許可世代が一致しません。')
 }
 const digests=new Map(header.digests.map(d=>[d.id,d]))
 for(const g of header.generations){
  const generation=await source.loadGeneration(g.id),digest=digests.get(g.id)!
  await seedArchive(session,doc(r.base,'normalizedArchives',g.id),generation.shared,lock,session.member==='m1',
   {ref:doc(r.base,'normalizedRestoreProofs',g.id),digest:digest.shared})
  await seedArchive(session,doc(r.base,'private',session.uid,'normalizedArchives',g.id),generation.personal,lock,true,
   {ref:doc(r.base,'private',session.uid,'normalizedRestoreProofs',g.id),digest:digest.personal})
 }
 return seedRecoveryCurrent(session,lock,header.current)
}

export async function activateMemberRecovery(session:CloudSession){
 const r=references(session)
 if(session.member!=='m1')throw Error('世帯管理者が復元を確定してください。')
 const before=plan((await getDocFromServer(r.lock)).data())
 await recoveryCatalog(session,before)
 return runTransaction(session.db,async tx=>{
  const lock=plan((await tx.get(r.lock)).data())
  if(!same(lock,before))throw Error('復元先の索引が変更されました。')
  tx.set(r.lock,{mode:'daily',trial:lock.trial,cutoff:lock.cutoff,index:lock.index})
 },{maxAttempts:3})
}
