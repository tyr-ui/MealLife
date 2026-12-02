import {it,expect} from 'vitest'
import {monthRouteChain,makeMonthRoute,readMonthRoute,type MonthRouteEntry} from '../src/data/normalizedMonthIndex'
import {parseGenerationIndex} from '../src/data/generationHistory'
const generations=Array.from({length:121},(_,i)=>({id:'generation-'+i,cutoff:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10)}))
it('120世代以下の既存月別索引の照合値を維持し、121世代の参照を検証する',async()=>{
 const previous=generations.slice(0,120)
 const legacy=parseGenerationIndex({version:1,revision:120,generations:previous})
 const chain=monthRouteChain(previous)
 expect(chain).toEqual(legacy)
 const original=await makeMonthRoute(legacy,'shared','2026-01',[])
 expect(await readMonthRoute(JSON.stringify(original),chain,'shared','2026-01')).toEqual(original)
 const extended=monthRouteChain(generations)
 expect(extended.version).toBe(2)
 const last=generations.at(-1)!
 const entries:MonthRouteEntry[]=[{generation:last.id,cutoff:last.cutoff,key:'slots-2026-01-1',digest:'a'.repeat(64),count:1}]
 const route=await makeMonthRoute(extended,'shared','2026-01',entries)
 expect(await readMonthRoute(JSON.stringify(route),extended,'shared','2026-01')).toEqual(route)
 await expect(readMonthRoute(JSON.stringify(route),chain,'shared','2026-01')).rejects.toThrow()
 await expect(makeMonthRoute({...extended,revision:120},'shared','2026-01',entries)).rejects.toThrow()
 await expect(makeMonthRoute(extended,'shared','2026-01',[...entries,...entries])).rejects.toThrow('参照先')
 await expect(readMonthRoute(JSON.stringify({...route,entries:[]}),extended,'shared','2026-01')).rejects.toThrow()
 expect(()=>monthRouteChain([...generations.slice(0,-1),{...last,id:generations[0]!.id}])).toThrow()
})
