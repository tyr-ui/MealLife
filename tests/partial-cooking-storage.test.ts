import {describe,it,expect} from 'vitest'
import {defaultState,getSlot,saveSlot,stateSchema,slotSchema,type State} from '../src/domain/state'
import {cookingStockPreview,finishCooking,undoCooking} from '../src/domain/inventory'
import {splitSharedState,encodeShared,decodeShared,joinShared} from '../src/data/sharedState'
import {partitionSharedHistory,restoreSharedHistory} from '../src/data/historyPartition'
import {backupJson,loadBackup} from '../src/import/backup'
const day='2026-05-01',id='00000000-0000-4000-8000-000000000001'
function sample(){
 const state=defaultState(),slot={...getSlot(state,day,'dinner'),recipeId:'natto-rice'}
 const planned=saveSlot(state,slot),preview=cookingStockPreview(planned,slot,day)!
 return finishCooking(planned,slot,'natto-rice',2,day,id,day+'T10:00:00Z',undefined,[],12,preview.token)
}
describe('explicit partial cooking storage contract',()=>{
 it('zero stock record survives shared serialization, backup and archived history without inventing inventory',async()=>{
  const state=sample(),slot=getSlot(state,day,'dinner')
  expect(slot.preparation?.uses).toEqual([])
  expect(Object.keys(slot.preparation?.untrackedGrams??{}).length).toBeGreaterThan(0)
  expect(state.lots).toEqual([])
  expect(slotSchema.safeParse(slot).success).toBe(true)
  expect(await loadBackup(new Blob([backupJson(state)]))).toEqual(stateSchema.parse(state))
  const locked=saveSlot(state,{...slot,preparation:{...slot.preparation!,locked:true}})
  const split=splitSharedState(locked,'m1')
  const decoded=decodeShared({revision:1,...encodeShared(split.shared,'m1')})
  expect(decoded.slots[0]?.preparation).toEqual(locked.slots[0]?.preparation)
  expect(stateSchema.parse(joinShared(decoded,split.personal,'m1'))).toEqual(stateSchema.parse(locked))
  const {partitioned,report}=partitionSharedHistory(locked,'2026-12-01','m1')
  expect(report.archivedSlots).toBe(1)
  expect(restoreSharedHistory(partitioned)).toEqual(stateSchema.parse(split.shared))
  expect(undoCooking(state,slot,id).lots).toEqual([])
 })
 it('missing marker, empty marker, incorrect quantities and unneeded ingredients are rejected',()=>{
  const state=sample(),slot=getSlot(state,day,'dinner'),prep=slot.preparation!
  const invalid=(untrackedGrams:unknown)=>stateSchema.safeParse({...state,slots:[{...slot,preparation:{...prep,untrackedGrams}}]}).success
  expect(invalid(undefined)).toBe(false)
  expect(invalid({})).toBe(false)
  const missing=prep.untrackedGrams!
  expect(invalid({...missing,rice:(missing.rice??0)+1})).toBe(false)
  expect(invalid({...missing,rice:0})).toBe(false)
  expect(invalid({...missing,notFood:1})).toBe(false)
 })
})
