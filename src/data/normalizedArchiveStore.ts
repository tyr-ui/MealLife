// Isolated emulator candidate. Does not modify or delete source snapshots.
import {doc,getDocFromServer,runTransaction,type DocumentReference} from 'firebase/firestore'
import {type CloudSession} from './cloud'
import {readActiveCatalog} from './activePagedCatalog'
import {parseArchiveManifest,type ArchiveSnapshot} from './archiveSnapshot'
import {normalizeArchivePair,type NormalizedArchive} from './normalizedArchive'
import {dataJson} from './sharedState'
import {loadStoredNormalizedPair} from './standaloneNormalizedStore'
import {validateNormalizedPair} from './standaloneNormalizedHistory'
import {validateNormalizedHeader,normalizedGenerationDigest,verifyNormalizedBackup,type NormalizedHeader} from './normalizedSplitBackup'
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
export async function listNormalizedGenerations(session:CloudSession){
 if(session.db.app.options.projectId!=='demo-meallife')throw Error('正規化保存はエミュレーター専用です。')
 const lock=doc(session.db,'households',session.household,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data()
 const index=await readActiveCatalog(session,before)
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 return index.generations
}
async function loadNormalizedCandidate(session:CloudSession,id:string){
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
 return {base,lock,before,sharedRef,personalRef,shared,personal,normalized}
}
async function assertPersisted(ref:DocumentReference,value:NormalizedArchive){
 if(await json(ref)!==dataJson(value.manifest,750000))throw Error('正規化履歴の索引が一致しません。')
 for(const [key,body] of Object.entries(value.parts))if(await json(doc(ref,'parts',key))!==body)throw Error('正規化履歴の本文が一致しません。')
}
export async function saveNormalizedArchive(session:CloudSession,id:string){
 const {db,uid,member}=session
 const {base,lock,before,sharedRef,personalRef,shared,personal,normalized}=await loadNormalizedCandidate(session,id)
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
  await assertPersisted(ref,value)
 }
 await save(doc(base,'normalizedArchives',id),normalized.shared,sharedRef,shared,member==='m1')
 await save(doc(base,'private',uid,'normalizedArchives',id),normalized.personal,personalRef,personal,true)
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 return normalized
}

// This measures logical document envelopes, not Firestore storage or billing.
// A validated normalized copy does NOT imply that the original is deletable.
function usage(snapshot:ArchiveSnapshot|NormalizedArchive){
 const bytes=(s:string)=>new TextEncoder().encode(s).length
 return {documents:1+Object.keys(snapshot.parts).length,
  payloadBytes:bytes(JSON.stringify({json:JSON.stringify(snapshot.manifest)}))+Object.values(snapshot.parts).reduce((n,json)=>n+bytes(JSON.stringify({json})),0)}
}
export async function inspectNormalizedArchive(session:CloudSession,id:string){
 const {base,lock,before,shared,personal,normalized}=await loadNormalizedCandidate(session,id)
 // Compare every persisted normalized document to a fresh, fully validated
 // transformation of the original pair. Do not accept missing parts.
 await assertPersisted(doc(base,'normalizedArchives',id),normalized.shared)
 await assertPersisted(doc(base,'private',session.uid,'normalizedArchives',id),normalized.personal)
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 const scope=(source:ArchiveSnapshot,target:NormalizedArchive)=>{
  const legacy=usage(source),candidate=usage(target)
  return {legacy,candidate,combinedBytes:legacy.payloadBytes+candidate.payloadBytes,hypotheticalReductionBytes:legacy.payloadBytes-candidate.payloadBytes}
 }
 return {id,shared:scope(shared,normalized.shared),personal:scope(personal,normalized.personal),
  verified:true as const,canDeleteSource:false as const,
  blockers:['従来の完全復元と月別索引の再作成が元履歴に依存しています。','正規化形式単独での復元と全月の同等性確認が未完了です。']}
}

// Ordinary generations still require a fresh comparison with the legacy
// source. Only explicitly restored generations may use immutable receipts.
export async function verifiedNormalizedGeneration(session:CloudSession,id:string){
 if(session.db.app.options.projectId!=='demo-meallife'||!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('正規化保存はエミュレーター専用です。')
 const {db,household,uid,member}=session,base=doc(db,'households',household)
 const lock=doc(base,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data(),catalog=await readActiveCatalog(session,before)
 const generation=catalog.generations.find(g=>g.id===id)
 if(!generation)throw Error('確定済みの履歴世代がありません。')
 const allowed=await getDocFromServer(doc(base,'normalizedRestoreGenerations',id))
 if(allowed.exists()){
  if(!/^restore-test-[a-z0-9-]{1,40}$/.test(household)||!same(allowed.data(),{cutoff:generation.cutoff}))throw Error('復元済み世代の基準日が一致しません。')
  const [sharedProof,ownProof,normalized,oldShared,oldOwn]=await Promise.all([
   getDocFromServer(doc(base,'normalizedRestoreProofs',id)),
   getDocFromServer(doc(base,'private',uid,'normalizedRestoreProofs',id)),
   loadStoredNormalizedPair(session,generation),
   getDocFromServer(doc(base,'archiveTrials',id)),
   getDocFromServer(doc(base,'private',uid,'archiveTrials',id))
  ])
  if(oldShared.exists()||oldOwn.exists())throw Error('復元済み世代に予期しない元履歴があります。')
  await validateNormalizedPair(normalized,generation,member)
  const value={id,...normalized},digest=await normalizedGenerationDigest(value)
  if(!same(sharedProof.data(),{digest:digest.shared})||!same(ownProof.data(),{digest:digest.personal}))throw Error('復元時の照合記録が一致しません。')
  if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
  return value
 }
 const candidate=await loadNormalizedCandidate(session,id)
 await assertPersisted(doc(base,'normalizedArchives',id),candidate.normalized.shared)
 await assertPersisted(doc(base,'private',uid,'normalizedArchives',id),candidate.normalized.personal)
 if(!same(candidate.before,before)||!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 return {id,...candidate.normalized}
}
export async function prepareNormalizedBackupHeader(session:CloudSession):Promise<NormalizedHeader>{
 const {db,household,uid,member}=session,base=doc(db,'households',household)
 if(db.app.options.projectId!=='demo-meallife')throw Error('正規化保存はエミュレーター専用です。')
 const lock=doc(base,'migrationControl','lock')
 const before=(await getDocFromServer(lock)).data(),catalog=await readActiveCatalog(session,before),latest=catalog.generations.at(-1)!
 const current=await runTransaction(db,async tx=>{
  const [l,a,b]=await Promise.all([tx.get(lock),tx.get(doc(base,'dailyTrials',latest.id)),tx.get(doc(base,'private',uid,'dailyTrials',latest.id))])
  if(!same(l.data(),before)||!a.exists()||!b.exists())throw Error('現行の保存世代が変更されたか、本人文書がありません。')
  return {shared:a.data(),personal:b.data()}
 },{maxAttempts:3})
 const digests=[]
 for(const g of catalog.generations)digests.push(await normalizedGenerationDigest(await verifiedNormalizedGeneration(session,g.id)))
 const header=validateNormalizedHeader({format:'meallife-normalized-index',version:1,member,exportedAt:new Date().toISOString(),generations:catalog.generations,current,digests},member)
 await verifyNormalizedBackup(header,id=>verifiedNormalizedGeneration(session,id))
 if(!same((await getDocFromServer(lock)).data(),before))throw Error('履歴世代が変更されました。')
 return header
}
