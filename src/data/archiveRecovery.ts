import { validateArchiveBackup,type ArchiveBackup } from './archiveBackup'
import { jsonBytes } from './storageCapacity'
import { decodeShared,decodePersonal } from './sharedState'

// Both backups must describe exactly the same shared state. A later private
// revision is fine; a conflicting shared revision or history is not.
export async function prepareRecoveryPair(first:unknown,second:unknown){
 const a=await validateArchiveBackup(first,'m1')
 const b=await validateArchiveBackup(second,'m2')
 const same=(x:unknown,y:unknown)=>JSON.stringify(x)===JSON.stringify(y)
 if(!same(a.index,b.index)||!same(a.current.shared,b.current.shared)||
    a.generations.some((g,i)=>!same(g.shared,b.generations[i]!.shared)))throw Error('2人の共有バックアップが一致しません。同じ共有状態で保存し直してください。')
 const shared=decodeShared(a.current.shared)
 if(!shared.members.every(m=>m.sharingReady))throw Error('両者の参加確認が必要です。')
 // Return the two private scopes separately. This is an offline pair
 // validation helper for the synthetic recovery test, not a server endpoint.
 return {owner:a,partner:b}
}
export function backupUsage(backup:ArchiveBackup){
 let documents=3 // current shared, current personal, generation control
 let payloadBytes=jsonBytes(backup.current.shared)+jsonBytes(backup.current.personal)+jsonBytes(backup.index)
 for(const generation of backup.generations){
  for(const snapshot of [generation.shared,generation.personal]){
   documents+=1+Object.keys(snapshot.parts).length
   payloadBytes+=jsonBytes({json:JSON.stringify(snapshot.manifest)})
   for(const json of Object.values(snapshot.parts))payloadBytes+=jsonBytes({json})
  }
 }
 return {documents,payloadBytes,sharedRevision:backup.current.shared.revision,personalRecords:decodePersonal(backup.current.personal.json).eaten.length}
}
