import {it,expect} from 'vitest'
import {buildPagedCatalog,readPagedCatalog,appendPagedCatalog,convertLegacyCatalog,catalogPageSize} from '../src/data/pagedGenerationCatalog'
import {parseGenerationIndex,mergeGenerationMonth} from '../src/data/generationHistory'
import {defaultState} from '../src/domain/state'
import {splitSharedState} from '../src/data/sharedState'
const generations=Array.from({length:1000},(_,i)=>({id:'generation-'+i,cutoff:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10)}))
it('旧形式は120世代のまま、ページ形式では1000世代を順序と件数を保って読める',async()=>{
 const legacy=parseGenerationIndex({version:1,revision:120,generations:generations.slice(0,120)})
 const converted=await convertLegacyCatalog(legacy)
 expect(converted.root.revision).toBe(120)
 expect(()=>parseGenerationIndex({version:1,revision:121,generations:generations.slice(0,121)})).toThrow()
 const {root,pages}=await buildPagedCatalog(generations)
 expect(root.pageCount).toBe(Math.ceil(1000/catalogPageSize))
 expect(pages.every(p=>p.generations.length<=catalogPageSize)).toBe(true)
 const byId=new Map(pages.map(p=>[p.digest,p]))
 const loaded=await readPagedCatalog(root,async id=>byId.get(id))
 expect(loaded.generations).toEqual(generations)
 const state=defaultState()
 const current=splitSharedState(state,'m1')
 expect(mergeGenerationMonth(loaded.generations,loaded.generations.map(()=>current),current,'m1','2026-01').shared.slots).toEqual([])
})
it('増分追加は旧ページを変更せず、32件境界と120件境界を越え、再使用IDを拒否する',async()=>{
 const {root,pages}=await buildPagedCatalog(generations.slice(0,120))
 const byId=new Map(pages.map(p=>[p.digest,p]))
 const read=async(id:string)=>byId.get(id)
 let active=root
 for(const g of generations.slice(120,130)){
  const added=await appendPagedCatalog(active,read,g)
  byId.set(added.page.digest,added.page)
  active=added.root
 }
 expect((await readPagedCatalog(active,read)).generations).toEqual(generations.slice(0,130))
 expect((await readPagedCatalog(root,read)).generations).toEqual(generations.slice(0,120))
 await expect(appendPagedCatalog(active,read,{...generations[130]!,id:generations[0]!.id})).rejects.toThrow('順序またはID')
 await expect(appendPagedCatalog(active,read,{...generations[130]!,cutoff:generations[0]!.cutoff})).rejects.toThrow('順序またはID')
})
it('欠落・ページ置換・ルート改変・重複を拒否する',async()=>{
 const {root,pages}=await buildPagedCatalog(generations.slice(0,70))
 const map=new Map(pages.map(p=>[p.digest,p]))
 await expect(readPagedCatalog(root,async id=>id===pages[0]!.digest?undefined:map.get(id))).rejects.toThrow()
 await expect(readPagedCatalog(root,async()=>pages[0])).rejects.toThrow('破損')
 await expect(readPagedCatalog({...root,revision:71},async id=>map.get(id))).rejects.toThrow('ルート')
 await expect(buildPagedCatalog([generations[0]!,{...generations[1]!,id:generations[0]!.id}])).rejects.toThrow('順序またはID')
})
