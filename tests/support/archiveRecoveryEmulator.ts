// Synthetic recovery test only. Never ask real members to hand private
// backups to a project administrator. No production credentials are used.
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { prepareRecoveryPair } from '../../src/data/archiveRecovery'
import { jsonBytes } from '../../src/data/storageCapacity'
import type { ArchiveSnapshot } from '../../src/data/archiveSnapshot'

export async function recoverFreshTestHousehold(env:RulesTestEnvironment,household:string,ownerUid:string,partnerUid:string,a:unknown,b:unknown){
 if(!process.env.FIRESTORE_EMULATOR_HOST||env.projectId!=='demo-meallife'||!/^restore-test-[a-z0-9-]{1,40}$/.test(household)||!/^sample-[a-z0-9-]+$/.test(ownerUid)||!/^sample-[a-z0-9-]+$/.test(partnerUid)||ownerUid===partnerUid)throw Error('架空データの復元試験専用です。')
 const {owner,partner}=await prepareRecoveryPair(a,b)
 const base='households/'+household
 const docs=new Map<string,Record<string,unknown>>()
 const put=(path:string,data:Record<string,unknown>)=>{
  if(docs.has(path))throw Error('復元先文書が重複しています。')
  docs.set(path,data)
 }
 const archive=(path:string,snapshot:ArchiveSnapshot)=>{
  put(path,{json:JSON.stringify(snapshot.manifest)})
  for(const [key,json] of Object.entries(snapshot.parts))put(path+'/parts/'+key,{json})
 }
 put(base,{ownerUid,partnerUid})
 for(let i=0;i<owner.generations.length;i++){
  const x=owner.generations[i]!,y=partner.generations[i]!
  archive(base+'/archiveTrials/'+x.id,x.shared)
  archive(base+'/private/'+ownerUid+'/archiveTrials/'+x.id,x.personal)
  archive(base+'/private/'+partnerUid+'/archiveTrials/'+x.id,y.personal)
 }
 const latest=owner.index.generations.at(-1)!
 put(base+'/dailyTrials/'+latest.id,owner.current.shared)
 put(base+'/private/'+ownerUid+'/dailyTrials/'+latest.id,owner.current.personal)
 put(base+'/private/'+partnerUid+'/dailyTrials/'+latest.id,partner.current.personal)
 put(base+'/migrationControl/lock',{trial:latest.id,cutoff:latest.cutoff,mode:'daily',index:owner.index})
 const estimatedBytes=[...docs].reduce((sum,[path,data])=>sum+jsonBytes(path)+jsonBytes(data),0)
 if(docs.size>200||estimatedBytes>4_000_000)throw Error('単一トランザクションの復元試験上限を超えています。')
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore()
  await db.runTransaction(async tx=>{
   const refs=[...docs.keys()].map(path=>db.doc(path))
   const prior=await Promise.all(refs.map(ref=>tx.get(ref)))
   if(prior.some(s=>s.exists))throw Error('復元先に既存データがあります。')
   for(const ref of refs)tx.set(ref,docs.get(ref.path)!)
  })
 })
 return {documents:docs.size,estimatedBytes,latest:latest.id}
}
