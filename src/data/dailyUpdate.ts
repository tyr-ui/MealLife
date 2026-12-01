import type { State } from '../domain/state'
import type { HouseholdMember } from './sharedState'
import type { Update } from './local'

// Conservative restrictions while the historical prefix is immutable.
export function guardDailyUpdate(update:Update,cutoff:string,member:HouseholdMember):Update{
 return (current:State)=>{
  const result=update(current)
  const next=result.state
  if(JSON.stringify(current.slots.filter(s=>s.date<cutoff))!==JSON.stringify(next.slots.filter(s=>s.date<cutoff)))throw Error('分割済み期間は編集できません。')
  if(current.lots.some(l=>!next.lots.some(n=>n.id===l.id&&n.foodId===l.foodId&&(l.grams===null||n.grams!==null))))throw Error('過去履歴が参照する在庫を削除・変更できません。')
  if((current.stores??[]).some(s=>!(next.stores??[]).some(n=>n.id===s.id)))throw Error('過去履歴が参照する店舗を削除できません。')
  const before=current.members.find(m=>m.id===member)!
  const after=next.members.find(m=>m.id===member)!
  for(const [a,b] of [[before.externalMeals??[],after.externalMeals??[]],[before.activityDays??[],after.activityDays??[]],[before.wellness?.weights??[],after.wellness?.weights??[]]] as const){
   if(JSON.stringify(a.filter(r=>r.date<cutoff))!==JSON.stringify(b.filter(r=>r.date<cutoff)))throw Error('分割済み個人履歴は編集できません。')
  }
  return result
 }
}
