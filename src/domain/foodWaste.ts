import { z } from 'zod'
import { foodIds } from './catalog'
import { addDays } from './dates'
import type { Lot, State } from './state'

export const wasteReasons = ['期限・傷み','使い切れなかった','調理前の事故','その他'] as const
export const wasteSchema = z.strictObject({
  id: z.uuid(),
  lotId: z.uuid(),
  foodId: z.enum(foodIds()),
  date: z.iso.date(),
  grams: z.number().positive().max(1000000).multipleOf(0.25),
  measured: z.boolean(),
  reason: z.enum(wasteReasons),
  // Snapshot of the original purchase allocation, not a current price quote.
  estimatedYen: z.number().int().min(0).max(100000000).nullable(),
})
export type Waste = z.infer<typeof wasteSchema>

export function recordWaste(state: State, expected: Lot, raw: { id: string; date: string; grams: number; measured: boolean; reason: Waste['reason'] }, today: string): State {
  const rows = state.foodWaste ?? []
  const existing = rows.find(row=>row.id===raw.id)
  if(existing){
    if(existing.lotId===expected.id&&existing.foodId===expected.foodId&&existing.date===raw.date&&existing.grams===raw.grams&&existing.reason===raw.reason&&existing.measured===raw.measured)return state
    throw Error('廃棄記録のIDが重複しています。')
  }
  if(rows.length>=2000)throw Error('廃棄記録の保存上限です。バックアップと運用手順を確認してください。')
  if(raw.date!==today)throw Error('廃棄を記録できるのは今日です。')
  const current=state.lots.find(lot=>lot.id===expected.id)
  if(!current||JSON.stringify(current)!==JSON.stringify(expected))throw Error('在庫が変更されました。最新の数量を確認してください。')
  if(current.grams===null||raw.grams>current.grams)throw Error('数量が分かる在庫の範囲で入力してください。')
  const purchase=current.purchase
  const estimatedYen=purchase&&purchase.spent!==null&&purchase.grams>0&&raw.grams<=purchase.grams
    ?Math.round(raw.grams*purchase.spent/purchase.grams):null
  const row=wasteSchema.parse({...raw,lotId:current.id,foodId:current.foodId,estimatedYen})
  return {...state,foodWaste:[...rows,row],lots:state.lots.map(lot=>lot.id===current.id
    ?{...lot,grams:current.grams!-row.grams,measured:current.measured&&row.measured}:lot)}
}

export function wasteSummary(state: State, today: string, days: 7|28) {
  const start=addDays(today,1-days)
  const rows=(state.foodWaste??[]).filter(row=>row.date>=start&&row.date<=today)
  const groups=new Map<Waste['foodId'],{foodId:Waste['foodId'];grams:number;count:number;knownYen:number;unknownCost:number}>()
  for(const row of rows){
    const group=groups.get(row.foodId)??{foodId:row.foodId,grams:0,count:0,knownYen:0,unknownCost:0}
    group.grams+=row.grams
    group.count++
    group.knownYen+=row.estimatedYen??0
    group.unknownCost+=Number(row.estimatedYen===null)
    groups.set(row.foodId,group)
  }
  return {start,rows:[...rows].sort((a,b)=>b.date.localeCompare(a.date)),
    grams:rows.reduce((sum,row)=>sum+row.grams,0),measuredCount:rows.filter(row=>row.measured).length,
    knownYen:rows.reduce((sum,row)=>sum+(row.estimatedYen??0),0),
    knownCostCount:rows.filter(row=>row.estimatedYen!==null).length,
    unknownCost:rows.filter(row=>row.estimatedYen===null).length,
    byFood:[...groups.values()].sort((a,b)=>b.grams-a.grams||a.foodId.localeCompare(b.foodId)),
    byReason:wasteReasons.map(reason=>({reason,grams:rows.filter(row=>row.reason===reason).reduce((sum,row)=>sum+row.grams,0)})),
  }
}
