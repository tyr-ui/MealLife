import {z} from 'zod'
import type {Target,TargetNutrient,Targets} from './targets'
export const activityKinds=['rest','usual','active','training'] as const
export const activityLabels={rest:'休養日',usual:'通常日',active:'活動量が多い日',training:'運動・筋トレ日'} as const
export const activityDaySchema=z.strictObject({date:z.iso.date(),kind:z.enum(activityKinds),extraKcal:z.number().int().min(0).max(1000)})
export const activityDaysSchema=z.array(activityDaySchema).max(365).refine(rows=>new Set(rows.map(r=>r.date)).size===rows.length,'同じ日付の活動記録が重複しています。')
export type ActivityDay=z.infer<typeof activityDaySchema>
type Profile={nutritionTargets?:Targets;activityDays?:ActivityDay[]}
export function activityTarget(member:Profile,key:TargetNutrient,date:string):Target|undefined{
 const base=member.nutritionTargets?.[key]
 if(!base||key!=='kcal'||base.kind==='max')return base
 const extra=member.activityDays?.find(row=>row.date===date)?.extraKcal??0
 if(base.kind==='min')return {...base,min:base.min+extra}
 return {...base,min:base.min+extra,max:base.max+extra}
}
// Average of the day-specific bounds; the existing deviation function multiplies by day count.
export function periodTarget(member:Profile,key:TargetNutrient,dates:string[]):Target|undefined{
 const base=member.nutritionTargets?.[key]
 if(!base||!dates.length||key!=='kcal'||base.kind==='max')return base
 const extra=dates.reduce((sum,date)=>sum+(member.activityDays?.find(row=>row.date===date)?.extraKcal??0),0)/dates.length
 if(base.kind==='min')return {...base,min:base.min+extra}
 return {...base,min:base.min+extra,max:base.max+extra}
}
