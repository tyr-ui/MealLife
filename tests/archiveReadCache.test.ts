import {it,expect} from 'vitest'
import {createArchiveReadCache,readArchiveBatches} from '../src/data/archiveReadCache'

it('同じ本人・同じ世代の不変文書だけ再利用し、別の利用者や世代では破棄する',async()=>{
 const cache=createArchiveReadCache(100,10)
 const a=cache.open('household-a/member-a/chain-1')
 expect(await a.read('doc',async()=>'本人A')).toBe('本人A')
 const again=cache.open('household-a/member-a/chain-1')
 expect(await again.read('doc',async()=>{throw Error('unexpected fetch')})).toBe('本人A')
 expect(again.stats()).toEqual({serverReads:0,hits:1})
 const b=cache.open('household-a/member-b/chain-1')
 expect(await b.read('doc',async()=>'本人B')).toBe('本人B')
 await expect(a.read('doc',async()=>'古い情報')).rejects.toThrow()
 const next=cache.open('household-a/member-b/chain-2')
 expect(await next.read('doc',async()=>'新版')).toBe('新版')
 cache.clear()
 expect(cache.size()).toEqual({entries:0,bytes:0})
})
it('容量と件数の上限を守り、古い取得の完了で破棄済みキャッシュを再作成しない',async()=>{
 const cache=createArchiveReadCache(6,2),a=cache.open('a')
 await a.read('x',async()=>'abc')
 await a.read('y',async()=>'def')
 await a.read('x',async()=>'unexpected')
 await a.read('z',async()=>'ghi')
 expect(cache.size()).toEqual({entries:2,bytes:6})
 expect(await a.read('y',async()=>'new')).toBe('new')
 expect(await a.read('large',async()=>'0123456789')).toBe('0123456789')
 expect(cache.size().bytes).toBeLessThanOrEqual(6)
 let release!:(s:string)=>void
 const pending=a.read('pending',()=>new Promise<string>(resolve=>{release=resolve}))
 cache.clear();release('old')
 await expect(pending).rejects.toThrow()
 expect(cache.size()).toEqual({entries:0,bytes:0})
})
it('取得の同時実行を制限し、順序を維持し、失敗後に次の世代を開始しない',async()=>{
 let running=0,peak=0
 const rows=await readArchiveBatches([1,2,3,4,5,6],async n=>{
  running++;peak=Math.max(peak,running)
  await Promise.resolve();running--;return n*2
 },2)
 expect(rows).toEqual([2,4,6,8,10,12]);expect(peak).toBe(2)
 const started:number[]=[]
 await expect(readArchiveBatches([1,2,3,4],async n=>{started.push(n);if(n===2)throw Error('bad');return n},2)).rejects.toThrow('bad')
 expect(started).toEqual([1,2])
})
