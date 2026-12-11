import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { openLocal, readLocal, updateLocal } from '../src/data/local'
import { cookingStockPreview, finishCooking, recordPurchase, shoppingList, undoCooking } from '../src/domain/inventory'
import { defaultState, getSlot, saveSlot } from '../src/domain/state'
import { loadBackup } from '../src/import/backup'

it('JSTの調理記録を複数タブのトランザクションで一度だけ反映する', async () => {
  const first = await openLocal('cook-test')
  const second = await openLocal('cook-test')
  const date = '2026-11-23'
  const at = '2026-11-23T10:00:00.000Z'
  try {
    await updateLocal(first, (state) => {
      const planned = saveSlot(state, { ...getSlot(state, date, 'dinner'), recipeId: 'natto-rice' })
      return {
        state: shoppingList(planned, date, date).reduce((next, item) => (
          recordPurchase(next, date, date, item.foodId, item.grams, crypto.randomUUID(), at)
        ), planned),
      }
    })
    const results = await Promise.all([first, second].map((db) => updateLocal(db, (state) => ({
      state: finishCooking(state, getSlot(state, date, 'dinner'), 'natto-rice', 2, date, crypto.randomUUID(), at),
    }))))
    expect(results.map((item) => item.revision)).toEqual([2, 2])
    expect((await readLocal(second)).state.lots.find((lot) => lot.foodId === 'rice')?.grams).toBe(0)
    await expect(updateLocal(first, () => ({ state: defaultState() }), 1)).rejects.toThrow('更新されました')
    expect((await readLocal(first)).revision).toBe(2)
  } finally {
    first.close()
    second.close()
  }
})

it('JSONの往復を許可し、壊れたJSON、旧形式、重複ID、負の在庫は拒否する', async () => {
  const state = defaultState()
  const json = (value: unknown) => new Blob([JSON.stringify(value)])
  await expect(loadBackup(json(state))).resolves.toEqual(state)
  await expect(loadBackup(new Blob(['{broken']))).rejects.toThrow('JSONファイル')
  await expect(loadBackup(json({ ...state, version: 0 }))).rejects.toThrow('無効')
  await expect(loadBackup(json({ ...state, members: [state.members[0], state.members[0]] }))).rejects.toThrow('無効')
  await expect(loadBackup(json({ ...state, lots: [{
    id: crypto.randomUUID(), foodId: 'rice', grams: -1, expiry: null, measured: true,
    opened: null, at: new Date().toISOString(), location: '冷蔵', source: 'manual',
  }] }))).rejects.toThrow('無効')
})

it('参照先に実行可能なスキームや認証情報、SVG画像を含むJSONを拒否する', async () => {
  for (const invalid of [
    { url: 'javascript:void(0)' },
    { url: 'https://example.com/', image: 'data:image/svg+xml;base64,AAAA' },
    { url: 'https://user:password@example.com/' },
    { url: 'not a valid url' },
  ]) {
    const data = { ...defaultState(), recipeLinks: [{ id: crypto.randomUUID(), title: 'サンプル', ...invalid }] }
    await expect(loadBackup(new Blob([JSON.stringify(data)]))).rejects.toThrow('無効')
  }
})

it('部分調理の端末内トランザクションは同時実行でも一度だけ減算し、取消後に復元する',async()=>{
 const first=await openLocal('partial-cook-test'),second=await openLocal('partial-cook-test')
 const day='2026-11-23',at=day+'T10:00:00.000Z'
 try{
  const seed=await updateLocal(first,state=>{
   const planned=saveSlot(state,{...getSlot(state,day,'dinner'),recipeId:'natto-rice'})
   const rice=shoppingList(planned,day,day).find(row=>row.foodId==='rice')!
   return {state:recordPurchase(planned,day,day,'rice',rice.grams,crypto.randomUUID(),at)}
  })
  const preview=cookingStockPreview(seed.state,getSlot(seed.state,day,'dinner'),day)!
  const results=await Promise.all([first,second].map(db=>updateLocal(db,state=>({state:finishCooking(state,getSlot(state,day,'dinner'),'natto-rice',2,day,crypto.randomUUID(),at,undefined,[],14,preview.token)}))))
  expect(results.map(r=>r.revision)).toEqual([2,2])
  const saved=await readLocal(second),slot=getSlot(saved.state,day,'dinner')
  expect(slot.preparation?.untrackedGrams).toBeDefined()
  expect(saved.state.lots[0]?.grams).toBe(0)
  await expect(updateLocal(first,()=>({state:defaultState()}),1)).rejects.toThrow('更新されました')
  await updateLocal(second,state=>({state:undoCooking(state,getSlot(state,day,'dinner'),slot.preparation!.id)}))
  expect((await readLocal(first)).state.lots).toEqual(seed.state.lots)
 }finally{first.close();second.close()}
})
