import { z } from 'zod'
import { addDays } from './dates'

export const goalKinds = ['unspecified','maintain','gain','muscle','lose'] as const
export const goalLabels = {unspecified:'未設定',maintain:'体重維持',gain:'増量',muscle:'筋肥大',lose:'減量'} as const
const kg = z.number().min(1).max(500).multipleOf(0.1)
export const weightRecordSchema = z.strictObject({date:z.iso.date(),kg})
export const wellnessSchema = z.strictObject({
 goal:z.enum(goalKinds),targetKg:kg.optional(),weights:z.array(weightRecordSchema).max(365).refine(rows=>new Set(rows.map(r=>r.date)).size===rows.length,'日付が重複しています。')
})
export type Wellness=z.infer<typeof wellnessSchema>
export type WeightRecord=z.infer<typeof weightRecordSchema>
export function putWeight(profile:Wellness,record:WeightRecord){
 const rows=profile.weights.filter(r=>r.date!==record.date)
 return wellnessSchema.parse({...profile,weights:[...rows,record].sort((a,b)=>a.date.localeCompare(b.date))})
}
export function weightSummary(rows:WeightRecord[],today:string){
 const valid=rows.filter(r=>r.date<=today).sort((a,b)=>b.date.localeCompare(a.date))
 const mean=(from:string,to:string)=>{
  const window=valid.filter(r=>r.date>=from&&r.date<=to)
  return window.length>=3?window.reduce((sum,r)=>sum+r.kg,0)/window.length:null
 }
 const current=mean(addDays(today,-6),today),previous=mean(addDays(today,-13),addDays(today,-7))
 return {latest:valid[0],current,previous,change:current===null||previous===null?null:current-previous}
}
