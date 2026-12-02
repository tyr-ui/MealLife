import {describe,it,expect} from 'vitest'
import {buildArchiveSnapshots} from '../src/data/archiveSnapshot'
import {appendGeneration} from '../src/data/generationHistory'
import {decodeShared,encodeShared} from '../src/data/sharedState'
import {defaultState,getSlot,saveSlot} from '../src/domain/state'
import {encodeArchiveBackup,readArchiveBackup,validateArchiveBackup,type ArchiveBackup} from '../src/data/archiveBackup'

async function fixture():Promise<ArchiveBackup>{
 const first=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-01','dinner'),recipeId:'natto-rice'})
 first.members[0]!.activityDays=[{date:'2026-05-01',kind:'training',extraKcal:100}]
 first.members[1]!.externalMeals=[{id:'00000000-0000-4000-8000-000000000001',date:'2026-05-01',kind:'restaurant',title:'相手だけの記録',accuracy:'estimate',amounts:{kcal:300}}]
 const a=await buildArchiveSnapshots(first,'2026-12-01','m1',{shared:1,personal:1})
 const next=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-12-01','dinner'),recipeId:'natto-rice'})
 next.members[0]!.activityDays=[{date:'2026-12-01',kind:'usual',extraKcal:0}]
 const b=await buildArchiveSnapshots(next,'2027-04-01','m1',{shared:2,personal:2})
 const current=saveSlot(defaultState(),{...getSlot(defaultState(),'2027-04-01','dinner'),recipeId:'natto-rice'})
 return {format:'meallife-archive-backup',version:1,member:'m1',exportedAt:'2027-04-01T00:00:00Z',
 index:appendGeneration(appendGeneration(undefined,{id:'first',cutoff:a.shared.manifest.cutoff}),{id:'second',cutoff:b.shared.manifest.cutoff}),
 generations:[{id:'first',...a},{id:'second',...b}],
 current:{shared:{revision:3,...encodeShared(current,'m1')},personal:{revision:1,json:'{"eaten":[]}'}}}
}
describe('complete archive backup',()=>{
 it('round trips two immutable generations and live documents without the other private history',async()=>{
  const input=await fixture()
  const encoded=await encodeArchiveBackup(input)
  expect(encoded).not.toContain('相手だけの記録')
  const restored=await readArchiveBackup(new Blob([encoded]),'m1')
  expect(restored).toEqual(input)
  expect(decodeShared(restored.current.shared).slots[0]?.date).toBe('2027-04-01')
  await expect(readArchiveBackup(new Blob([encoded]),'m2')).rejects.toThrow('本人')
 })
 it('rejects missing generations, damaged chunks, invalid live meal references and altered envelope',async()=>{
  const input=await fixture()
  await expect(validateArchiveBackup({...input,generations:input.generations.slice(1)})).rejects.toThrow('世代数')
  const damaged=structuredClone(input)
  const parts=damaged.generations[0]!.shared.parts
  delete parts[Object.keys(parts)[0]!]
  await expect(validateArchiveBackup(damaged)).rejects.toThrow()
  await expect(validateArchiveBackup({...input,current:{...input.current,personal:{revision:1,json:'{"eaten":["00000000-0000-4000-8000-000000000999"]}'}}})).rejects.toThrow('食事確認')
  const envelope=JSON.parse(await encodeArchiveBackup(input))
  envelope.payload=envelope.payload.replace('first','changed')
  await expect(readArchiveBackup(new Blob([JSON.stringify(envelope)]))).rejects.toThrow('照合値')
 })
})

import {splitHeaderFromBackup,encodeSplitHeader,encodeSplitGeneration,openSplitBackup,splitIndexName,splitGenerationName} from '../src/data/archiveSplitBackup'
it('世代別ファイルを独立して読み込み、索引と本人・内容を照合する',async()=>{
 const input=await fixture(),header=splitHeaderFromBackup(input)
 const index=new File([await encodeSplitHeader(header)],splitIndexName)
 const parts=await Promise.all(input.generations.map(async g=>new File([await encodeSplitGeneration(header,g)],splitGenerationName(g.id))))
 const source=await openSplitBackup([parts[1]!,index,parts[0]!],'m1')
 expect(source.header.current).toEqual(input.current)
 expect(await source.loadGeneration('first')).toEqual(input.generations[0])
 await expect(openSplitBackup([index,...parts],'m2')).rejects.toThrow('本人')
 await expect(openSplitBackup([index,parts[0]!],'m1')).rejects.toThrow('不足')
 await expect(openSplitBackup([index,parts[0]!,parts[0]!])).rejects.toThrow('重複')
 const swapped=new File([await parts[1]!.text()],splitGenerationName('first'))
 const wrong=await openSplitBackup([index,swapped,parts[1]!])
 await expect(wrong.loadGeneration('first')).rejects.toThrow()
 const changed={...header,digests:header.digests.map(d=>({...d,personal:'0'.repeat(64)}))}
 const mismatched=await openSplitBackup([new File([await encodeSplitHeader(changed)],splitIndexName),...parts])
 await expect(mismatched.loadGeneration('first')).rejects.toThrow('照合値')
})
