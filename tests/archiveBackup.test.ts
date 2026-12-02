import {describe,it,expect} from 'vitest'
import {buildArchiveSnapshots} from '../src/data/archiveSnapshot'
import {appendGeneration,mergeGenerationMonth} from '../src/data/generationHistory'
import {decodeShared,decodePersonal,encodeShared} from '../src/data/sharedState'
import {defaultState,getSlot,saveSlot} from '../src/domain/state'
import {encodeArchiveBackup,readArchiveBackup,validateArchiveBackup,type ArchiveBackup} from '../src/data/archiveBackup'
import {normalizeArchivePair} from '../src/data/normalizedArchive'
import {auditArchiveEquivalence,auditArchiveFiles} from '../src/data/archiveEquivalence'
import {readStandaloneNormalizedMonth} from '../src/data/standaloneNormalizedHistory'
import {readArchivePeriod} from '../src/data/archivePeriod'
import {comparableMonth} from '../src/data/normalizedHistory'
import {validateNormalizedHeader,normalizedGenerationDigest,encodeNormalizedHeader,encodeNormalizedGeneration,openNormalizedBackup,normalizedIndexName,normalizedGenerationName} from '../src/data/normalizedSplitBackup'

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

import {splitHeaderFromBackup,validateSplitHeader,encodeSplitHeader,encodeSplitGeneration,openSplitBackup,splitIndexName,splitGenerationName} from '../src/data/archiveSplitBackup'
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

it('ページ型の分割バックアップでは121世代の実スナップショットを順次検証できる',async()=>{
 const base=await fixture()
 const generations=Array.from({length:121},(_,i)=>({id:'paged-'+i,cutoff:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10)}))
 const snapshots=[]
 for(const g of generations){
  const date=new Date(Date.parse(g.cutoff+'T00:00:00Z')+90*86400000).toISOString().slice(0,10)
  const state=defaultState()
  const saved=await buildArchiveSnapshots(state,date,'m1',{shared:1,personal:1})
  snapshots.push({id:g.id,...saved})
 }
 const header=validateSplitHeader({format:'meallife-archive-index',version:3,member:'m1',exportedAt:base.exportedAt,index:{version:3,revision:121,generations},current:base.current,digests:snapshots.map(g=>({id:g.id,shared:g.shared.manifest.digest,personal:g.personal.manifest.digest}))})
 const index=new File([await encodeSplitHeader(header)],splitIndexName)
 const files=[]
 for(const g of snapshots)files.push(new File([await encodeSplitGeneration(header,g)],splitGenerationName(g.id)))
 const loaded=await openSplitBackup([index,...files],'m1')
 expect(loaded.header.index.generations).toEqual(generations)
 for(const g of generations)expect((await loaded.loadGeneration(g.id)).id).toBe(g.id)
 await expect(openSplitBackup([index,...files.slice(1)],'m1')).rejects.toThrow('不足')
 expect(()=>validateSplitHeader({...header,version:2})).toThrow()
 expect(()=>validateSplitHeader({...header,index:{...header.index,revision:120}})).toThrow('世代数')
},60_000)

it('正規化した世代本文と最新文書だけで全記録月を再構築し、旧方式と比較する',async()=>{
 const backup=await fixture()
 const normalized=new Map<string,Awaited<ReturnType<typeof normalizeArchivePair>>>()
 for(const generation of backup.generations)normalized.set(generation.id,await normalizeArchivePair(generation.shared,generation.personal,backup.member))
 const live={shared:decodeShared(backup.current.shared),personal:decodePersonal(backup.current.personal.json)}
 for(const month of ['2026-05','2026-12','2027-04','2027-05']){
  const independent=await readStandaloneNormalizedMonth(backup.index.generations,backup.current,'m1',month,async g=>normalized.get(g.id)!)
  const periods=await Promise.all(backup.generations.map(g=>readArchivePeriod(g.shared.manifest,g.personal.manifest,'m1',month,async key=>g.shared.parts[key]!,async key=>g.personal.parts[key]!)))
  expect(comparableMonth(independent)).toEqual(comparableMonth(mergeGenerationMonth(backup.index.generations,periods,live,'m1',month)))
 }
 const pair=structuredClone(normalized.get('first')!)
 const key=Object.keys(pair.shared.parts)[0]!
 delete pair.shared.parts[key]
 await expect(readStandaloneNormalizedMonth(backup.index.generations,backup.current,'m1','2026-05',async g=>g.id==='first'?pair:normalized.get(g.id)!)).rejects.toThrow('不足')
})

it('独立バックアップをファイルから検証し、旧履歴なしで月別履歴を復元する',async()=>{
 const original=await fixture()
 const normalized=await Promise.all(original.generations.map(async g=>({id:g.id,...await normalizeArchivePair(g.shared,g.personal,'m1')})))
 const header=validateNormalizedHeader({format:'meallife-normalized-index',version:1,member:'m1',exportedAt:original.exportedAt,generations:original.index.generations,current:original.current,digests:await Promise.all(normalized.map(normalizedGenerationDigest))})
 const index=new File([await encodeNormalizedHeader(header)],normalizedIndexName)
 const parts=await Promise.all(normalized.map(async g=>new File([await encodeNormalizedGeneration(header,g)],normalizedGenerationName(g.id))))
 const source=await openNormalizedBackup([parts[1]!,index,parts[0]!],'m1')
 expect(await source.verify()).toEqual({verified:true,generations:2,recordMonths:['2026-05','2026-12']})
 const live={shared:decodeShared(original.current.shared),personal:decodePersonal(original.current.personal.json)}
 for(const month of ['2026-05','2026-12','2027-04','2027-05']){
  const periods=await Promise.all(original.generations.map(g=>readArchivePeriod(g.shared.manifest,g.personal.manifest,'m1',month,async k=>g.shared.parts[k]!,async k=>g.personal.parts[k]!)))
  expect(comparableMonth(await source.readMonth(month))).toEqual(comparableMonth(mergeGenerationMonth(original.index.generations,periods,live,'m1',month)))
 }
 expect(await parts[0]!.text()).not.toContain('相手だけの記録')
 await expect(openNormalizedBackup([index,...parts],'m2')).rejects.toThrow('本人')
 await expect(openNormalizedBackup([index,parts[0]!])).rejects.toThrow('不足')
 await expect(openNormalizedBackup([index,parts[0]!,parts[0]!])).rejects.toThrow('重複')
 const swapped=new File([await parts[1]!.text()],normalizedGenerationName('first'))
 await expect((await openNormalizedBackup([index,swapped,parts[1]!])).verify()).rejects.toThrow('世代')
 const changed={...header,digests:header.digests.map(d=>({...d,personal:'0'.repeat(64)}))}
 await expect((await openNormalizedBackup([new File([await encodeNormalizedHeader(changed)],normalizedIndexName),...parts])).verify()).rejects.toThrow('照合値')
})

it('全記録月の独立比較は最新月も自動抽出し、異なる最新文書と本人違いを拒否する',async()=>{
 const old=await fixture()
 const normalized=await Promise.all(old.generations.map(async g=>({id:g.id,...await normalizeArchivePair(g.shared,g.personal,old.member)})))
 const header=validateNormalizedHeader({format:'meallife-normalized-index',version:1,member:old.member,exportedAt:old.exportedAt,generations:old.index.generations,current:old.current,digests:await Promise.all(normalized.map(normalizedGenerationDigest))})
 const legacyHeader=splitHeaderFromBackup(old)
 const legacyFiles=[new File([await encodeSplitHeader(legacyHeader)],splitIndexName),...await Promise.all(old.generations.map(async g=>new File([await encodeSplitGeneration(legacyHeader,g)],splitGenerationName(g.id))))]
 const normalizedFiles=[new File([await encodeNormalizedHeader(header)],normalizedIndexName),...await Promise.all(normalized.map(async g=>new File([await encodeNormalizedGeneration(header,g)],normalizedGenerationName(g.id))))]
 const progress:number[]=[]
 expect(await auditArchiveFiles(legacyFiles,normalizedFiles,'m1',(done,total)=>{expect(total).toBe(3);progress.push(done)})).toEqual({matched:true,generations:2,recordMonths:['2026-05','2026-12','2027-04'],member:'m1',canDeleteSource:false})
 expect(progress).toEqual([1,2,3])
 await expect(auditArchiveFiles(legacyFiles,normalizedFiles,'m2')).rejects.toThrow('本人')
 await expect(auditArchiveFiles(legacyFiles,normalizedFiles.slice(0,2),'m1')).rejects.toThrow('不足')
 const source={header:legacyHeader,loadGeneration:async(id:string)=>old.generations.find(g=>g.id===id)!}
 const candidate={header:{...header,current:{...header.current,shared:{...header.current.shared,revision:4}}},loadGeneration:async(id:string)=>normalized.find(g=>g.id===id)!}
 await expect(auditArchiveEquivalence(source,candidate)).rejects.toThrow('同じ本人・全世代・最新文書')
 // Even a structurally valid, self-checksummed replacement must not be
 // accepted when it differs from the original snapshot.
 const altered=structuredClone(normalized)
 altered[0]!.shared.manifest.sourceDigest='0'.repeat(64)
 const changed={...header,digests:await Promise.all(altered.map(normalizedGenerationDigest))}
 await expect(auditArchiveEquivalence(source,{header:changed,loadGeneration:async id=>altered.find(g=>g.id===id)!})).rejects.toThrow('元履歴と一致')
},60_000)
