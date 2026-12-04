import { describe, expect, it } from 'vitest'
import { defaultState } from '../src/domain/state'
import { addDays } from '../src/domain/dates'
import { capacityLevel, storageCapacity } from '../src/data/storageCapacity'
import { encodeShared, splitSharedState, dataJson, personalLimit } from '../src/data/sharedState'
import { backupJson, loadBackup } from '../src/import/backup'

describe('storage capacity',()=>{
 it('uses actual UTF-8 shared serialization and measures only the signed-in private record',()=>{
  const state=defaultState()
  state.members[0]!.name='日本語の名前'
  state.members[0]!.wellness={goal:'maintain',weights:[{date:'2026-12-01',kg:60}]}
  state.members[1]!.wellness={goal:'gain',weights:[{date:'2026-12-01',kg:55}]}
  const {shared,personal}=splitSharedState(state,'m1')
  const encoded=encodeShared(shared,'m1')
  const bytes=(value:string)=>new TextEncoder().encode(value).length
  const report=storageCapacity(state,'m1')
  expect(report.cloudIssue).toBe(false)
  expect(report.rows.find(row=>row.key==='shared')?.used).toBe(bytes(encoded.json))
  expect(report.rows.find(row=>row.key==='member-m1')?.used).toBe(bytes(encoded.m1))
  expect(report.rows.find(row=>row.key==='personal')?.used).toBe(bytes(dataJson(personal,personalLimit)))
  expect(report.rows.find(row=>row.key==='m1/weight')?.used).toBe(1)
  expect(report.rows.some(row=>row.key==='m2/weight')).toBe(false)
 })
 it('warns at 80 and 95 percent and identifies a full record limit without deleting records',()=>{
  const state=defaultState()
  const member=state.members[0]!
  member.activityDays=Array.from({length:292},(_,i)=>({date:addDays('2026-01-01',i),kind:'usual',extraKcal:0}))
  const before=JSON.stringify(state)
  const row=storageCapacity(state).alerts.find(r=>r.key==='m1/activity')!
  expect(capacityLevel(row)).toBe('warning')
  expect(capacityLevel({...row,used:347})).toBe('critical')
  expect(capacityLevel({...row,used:365})).toBe('limit')
  expect(capacityLevel({...row,used:291})).toBe('ok')
  expect(JSON.stringify(state)).toBe(before)
 })
 it('includes store and external recipe draft count limits in both storage modes',()=>{
  const state=defaultState()
  // Only count rows here; this report does not validate record contents.
  const populated={...state,stores:Array(8).fill({}),externalRecipeDrafts:Array(40).fill({})} as typeof state
  for(const me of [undefined,'m1'] as const){
   const report=storageCapacity(populated,me)
   expect(report.alerts.find(r=>r.key==='stores')).toMatchObject({used:8,limit:10})
   expect(report.alerts.find(r=>r.key==='externalDrafts')).toMatchObject({used:40,limit:50})
  }
  expect(storageCapacity(state).rows.find(r=>r.key==='stores')?.used).toBe(0)
  expect(storageCapacity(state).rows.find(r=>r.key==='externalDrafts')?.used).toBe(0)
 })
 it('measures compact backup bytes and keeps backup format compatible with previous exports',async()=>{
  const state=defaultState()
  state.members[0]!.name='テスト'
  const json=backupJson(state)
  expect(storageCapacity(state).rows.find(r=>r.key==='backup')?.used).toBe(new Blob([json]).size)
  expect(await loadBackup(new Blob([json]))).toEqual(await loadBackup(new Blob([JSON.stringify(state,null,2)])))
 })
})
