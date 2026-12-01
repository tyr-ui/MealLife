// Isolated emulator prototype: active-window writes, not a production migration.
import { doc,getDocFromServer,runTransaction } from 'firebase/firestore'
import { cloudReferences,updateCloudDocuments,type CloudSession } from '../../src/data/cloud'
import { decodePersonal,decodeShared,joinShared,splitSharedState,encodeShared,sharedDocumentSchema,personalLimit,dataJson } from '../../src/data/sharedState'
import { addDays } from '../../src/domain/dates'
import { stateSchema } from '../../src/domain/state'
import { mergeGenerationMonth,validateGenerations,activeGenerationIndex,type Generation } from '../../src/data/generationHistory'
import type { Update } from '../../src/data/local'
import { parseArchiveManifest,verifyArchiveManifest } from '../../src/data/archiveSnapshot'
import { verifyOwnArchiveTrial,saveArchiveTrial,saveOwnArchiveTrial,readArchiveTrialMonth } from './archiveEmulator'

export function dailyReferences(session:CloudSession,id:string){
 if(!process.env.FIRESTORE_EMULATOR_HOST||session.db.app.options.projectId!=='demo-meallife'||!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw Error('エミュレーター専用です。')
 return {shared:doc(session.db,'households',session.household,'dailyTrials',id),
 personal:doc(session.db,'households',session.household,'private',session.uid,'dailyTrials',id)}
}

// Returns verified seed payloads to the test harness; no real administrator
// reads personal records and no source document is overwritten.
export async function prepareDailySeed(session:CloudSession,id:string,sourceRefs=cloudReferences(session)){
 dailyReferences(session,id)
 await verifyOwnArchiveTrial(session,id,sourceRefs)
 const [publicDoc,privateDoc,legacy]=await Promise.all([
  getDocFromServer(doc(session.db,'households',session.household,'archiveTrials',id)),
  getDocFromServer(doc(session.db,'households',session.household,'private',session.uid,'archiveTrials',id)),
  getDocFromServer(sourceRefs.shared),
 ])
 const sharedManifest=parseArchiveManifest(publicDoc.data()!.json)
 const personalManifest=parseArchiveManifest(privateDoc.data()!.json)
 const source=sharedDocumentSchema.parse(legacy.data())
 if(source.revision!==sharedManifest.sourceRevision||personalManifest.sharedRevision!==source.revision||personalManifest.cutoff!==sharedManifest.cutoff)throw Error('移行候補が一致しません。')
 const [shared,personal]=await Promise.all([verifyArchiveManifest(sharedManifest,'shared'),verifyArchiveManifest(personalManifest,'personal')])
 const active=stateSchema.parse(shared.header.active)
 // Preserve the source member envelopes verbatim, including unconfirmed m2.
 const common={...encodeShared(active,session.member,source),m1:source.m1,m2:source.m2}
 const own=decodePersonal(JSON.stringify(personal.header.active))
 return {shared:{revision:1,...common},personal:{revision:1,json:dataJson(own,personalLimit)},cutoff:sharedManifest.cutoff}
}

export async function readDailyTrial(session:CloudSession,id:string){
 const refs=dailyReferences(session,id)
 await getDocFromServer(refs.shared)
 return runTransaction(session.db,async tx=>{
  const [a,b]=await Promise.all([tx.get(refs.shared),tx.get(refs.personal)])
  const pub=sharedDocumentSchema.parse(a.data())
  const own=b.data()
  if(!own||!Number.isInteger(own.revision)||own.revision<1)throw Error('本人の移行準備が完了していません。')
  return {state:stateSchema.parse(joinShared(decodeShared(pub),decodePersonal(own.json),session.member)),
   revisions:{shared:pub.revision,personal:own.revision as number}}
 },{maxAttempts:3})
}

// Keep the archived prefix immutable. No history removal, rollover, or edits
// to old archived dependencies are supported by this prototype.
export async function updateDailyTrial(session:CloudSession,id:string,expected:{shared:number;personal:number},update:Update){
 const refs=dailyReferences(session,id)
 const lock=(await getDocFromServer(doc(session.db,'households',session.household,'migrationControl','lock'))).data()
 if(lock?.trial!==id||lock.mode!=='daily'||typeof lock.cutoff!=='string')throw Error('新版の試験保存は有効ではありません。')
 const cutoff=lock.cutoff
 await getDocFromServer(refs.personal).then(s=>{if(!s.exists())throw Error('本人の移行準備が完了していません。')})
 return updateCloudDocuments(session,refs,expected,current=>{
  const result=update(current)
  const next=result.state
  if(JSON.stringify(current.slots.filter(s=>s.date<cutoff))!==JSON.stringify(next.slots.filter(s=>s.date<cutoff)))throw Error('分割済み期間は編集できません。')
  if(current.lots.some(l=>!next.lots.some(n=>n.id===l.id&&n.foodId===l.foodId&&(l.grams===null||n.grams!==null))))throw Error('過去履歴が参照する在庫を削除・変更できません。')
  if((current.stores??[]).some(s=>!(next.stores??[]).some(n=>n.id===s.id)))throw Error('過去履歴が参照する店舗を削除できません。')
  const before=current.members.find(m=>m.id===session.member)!
  const after=next.members.find(m=>m.id===session.member)!
  for(const [a,b] of [[before.externalMeals??[],after.externalMeals??[]],[before.activityDays??[],after.activityDays??[]],[before.wellness?.weights??[],after.wellness?.weights??[]]] as const){
   if(JSON.stringify(a.filter(r=>r.date<cutoff))!==JSON.stringify(b.filter(r=>r.date<cutoff)))throw Error('分割済み個人履歴は編集できません。')
  }
  return result
 })
}

// A frozen generation is re-partitioned under a new immutable trial ID.
// Each member reads and prepares only their own private document.
export async function prepareRollover(session:CloudSession,previous:string,next:string,today:string){
 const source=dailyReferences(session,previous)
 dailyReferences(session,next)
 if(previous===next)throw Error('新しい世代IDが必要です。')
 const lock=(await getDocFromServer(doc(session.db,'households',session.household,'migrationControl','lock'))).data()
 if(lock?.mode!=='rollover'||lock.trial!==previous||lock.next!==next||typeof lock.cutoff!=='string')throw Error('繰越の保守停止が必要です。')
 if(addDays(today,-90)<=lock.cutoff)throw Error('繰越の基準日を進めてください。')
 if(session.member==='m1')await saveArchiveTrial(session,next,today,source)
 else await saveOwnArchiveTrial(session,next,today,source)
 return prepareDailySeed(session,next,source)
}

export async function readGenerationMonth(session:CloudSession,generations:Generation[]|undefined,month:string){
 const lockRef=doc(session.db,'households',session.household,'migrationControl','lock')
 const before=(await getDocFromServer(lockRef)).data()
 const index=before?.index!==undefined?activeGenerationIndex(before):undefined
 const chain=generations?validateGenerations(generations):activeGenerationIndex(before).generations
 const latest=chain.at(-1)!
 if(before?.mode!=='daily'||before.trial!==latest.id||before.cutoff!==latest.cutoff)throw Error('現行の履歴世代が一致しません。')
 if(index&&JSON.stringify(chain)!==JSON.stringify(index.generations))throw Error('履歴索引と指定世代が一致しません。')
 const periods=await Promise.all(chain.map(generation=>readArchiveTrialMonth(session,generation.id,month,generation.cutoff)))
 const current=await readDailyTrial(session,latest.id)
 const after=(await getDocFromServer(lockRef)).data()
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error('履歴世代が変更されました。')
 const result=mergeGenerationMonth(chain,periods,splitSharedState(current.state,session.member),session.member,month)
 return {...result,generations:chain.length,partReads:periods.reduce((sum,p)=>sum+p.reads.sharedParts+p.reads.personalParts,0)}
}
export function readIndexedGenerationMonth(session:CloudSession,month:string){
 return readGenerationMonth(session,undefined,month)
}
