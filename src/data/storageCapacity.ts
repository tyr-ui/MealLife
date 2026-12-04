import { memberLimit, personalLimit, sharedLimit, splitSharedState, type HouseholdMember } from './sharedState'
import { backupJson, maximumBackupBytes } from '../import/backup'
import type { State } from '../domain/state'

export type CapacityRow={key:string;label:string;used:number;limit:number;unit:'bytes'|'records'}
export const jsonBytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length
export function capacityLevel(row:CapacityRow){
 return row.used>=row.limit?'limit':row.used>=row.limit*.95?'critical':row.used>=row.limit*.8?'warning':'ok'
}
export function storageCapacity(state:State,me?:HouseholdMember){
 const rows:CapacityRow[]=[]
 const add=(key:string,label:string,used:number,limit:number,unit:CapacityRow['unit']='records')=>rows.push({key,label,used,limit,unit})
 add('backup','JSONバックアップ（読込上限）',new TextEncoder().encode(backupJson(state)).length,maximumBackupBytes,'bytes')
 add('slots','献立・調理記録',state.slots.length,30000)
 add('lots','在庫・購入ロット',state.lots.length,20000)
 add('stores','店舗の登録',state.stores?.length??0,10)
 add('offers','販売価格の登録',state.priceOffers?.length??0,600)
 add('externalDrafts','外部レシピの材料メモ',state.externalRecipeDrafts?.length??0,50)
 add('roster','世帯構成の履歴',state.settings.roster?.length??0,7300)
 if(!me)add('links','レシピ参照先',state.recipeLinks?.length??0,30)
 let cloudIssue=false
 if(me){
  try{
   const {shared,personal}=splitSharedState(state,me)
   const {members,...plan}=shared
   add('shared','世帯共通JSON',jsonBytes(plan),sharedLimit,'bytes')
   add('personal','自分の個人用JSON',jsonBytes(personal),personalLimit,'bytes')
   add('eaten','自分の食事確認記録',personal.eaten.length,3500)
   for(const member of members)add('member-'+member.id,'メンバー'+(member.id==='m1'?'1':'2')+'の共有設定',jsonBytes(member),memberLimit,'bytes')
  }catch{cloudIssue=true}
 }
 for(const member of state.members){
  const prefix=member.id+'/'
  const label=me?(member.id===me?'自分':'相手'):member.name
  add(prefix+'templates',label+'の曜日テンプレート',member.templates?.length??0,1250)
  add(prefix+'snacks',label+'の補食予定',member.snackPlans?.length??0,365)
  if(!me||member.id===me){
   add(prefix+'external',label+'の外食・補食記録',member.externalMeals?.length??0,365)
   add(prefix+'activity',label+'の活動記録',member.activityDays?.length??0,365)
   add(prefix+'weight',label+'の体重記録',member.wellness?.weights.length??0,365)
  }
 }
 return {rows,cloudIssue,alerts:rows.filter(row=>capacityLevel(row)!=='ok').sort((a,b)=>b.used/b.limit-a.used/a.limit)}
}
