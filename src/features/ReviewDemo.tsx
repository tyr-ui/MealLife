import {useRef,useState,useCallback,useEffect} from 'react'
import {App} from './App'
import {defaultState,getSlot,saveSlot,reviewStateSchema} from '../domain/state'
import {todayJst,addDays,weekStarting} from '../domain/dates'
import {shoppingList} from '../domain/inventory'
import {foods} from '../domain/catalog'
import type {Commit} from '../data/useHousehold'

// Isolated review controller: no IndexedDB, Firebase or real household records.
function seed(){
 const day=todayJst(),state=defaultState()
 state.members=state.members.map((member,i)=>({...member,name:'架空メンバー'+(i+1),sharingReady:true}))
 state.lots=[{id:'00000000-0000-4000-8000-000000000001',foodId:'rice',grams:450,measured:true,location:'常温',expiry:{kind:'目安',date:addDays(day,10)},opened:null,source:'manual',at:new Date().toISOString()}]
 if(new URLSearchParams(location.search).get('stock')==='empty')state.lots=[]
 const first=saveSlot(state,{...getSlot(state,day,'dinner'),recipeId:'natto-rice',fixed:true})
 const seeded=saveSlot(first,{...getSlot(first,addDays(day,1),'dinner'),recipeId:'tuna-rice',fixed:true})
 // Fictional quotes only, generated from the same shortfall calculation as the shopping screen.
 const ids=['00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000011']
 const common={minimum:0,deliveryFee:0,freeDeliveryAt:null,serviceFee:0,extraMembership:0,transport:0,minutes:25,deliveryConfirmed:true,coupon:null,pointsUsed:0,earnRate:0}
 seeded.stores=[
  {...common,id:ids[0]!,name:'架空スーパーA',channel:'store',transport:100},
  {...common,id:ids[1]!,name:'架空ネットスーパーB',channel:'delivery',minimum:200,deliveryFee:330,freeDeliveryAt:3000,minutes:10}
 ]
 const week=weekStarting(day)
 const needed=[...new Set([...shoppingList(seeded,week,day),...shoppingList(seeded,addDays(week,7),day),...shoppingList(seeded,day,day)].map(item=>item.foodId))]
 seeded.priceOffers=needed.flatMap((foodId,index)=>ids.map((storeId,storeIndex)=>({
  id:'00000000-0000-4000-8000-'+String(100+index*2+storeIndex).padStart(12,'0'),
  foodId,storeId,packGrams:foods[foodId].pack,price:180+index*30-storeIndex*20,
  confirmed:true,available:true,checkedOn:day,until:addDays(day,7),source:null
 })))
 return reviewStateSchema.parse(seeded)
}
export function ReviewDemo(){
 const [saved,setSaved]=useState(()=>({state:seed(),revision:0}))
 const current=useRef(saved)
 const [message,setMessage]=useState('')
 const [error,setError]=useState('')
 const dismissSavedMessage=useCallback(()=>setMessage(''),[])
 useEffect(()=>{if(!message)return;const timer=window.setTimeout(dismissSavedMessage,6000);return ()=>window.clearTimeout(timer)},[message,dismissSavedMessage])
 const commit:Commit=async(update,expectedRevision,onFailure)=>{
  setError('');setMessage('')
  try{
   if(expectedRevision!==undefined&&expectedRevision!==current.current.revision)throw Error('別の操作でデータが更新されました。')
   const result=update(current.current.state)
   const changed=result.state!==current.current.state
   const next={state:changed?reviewStateSchema.parse(result.state):current.current.state,revision:current.current.revision+Number(changed)}
   current.current=next;setSaved(next);setMessage(result.message??'デモに保存しました。');return true
  }catch(e){(onFailure??setError)(e instanceof Error?e.message:'保存できませんでした。');return false}
 }
 return <App controller={{saved,commit,error,message,busy:false,dismissSavedMessage}} reviewDemo cloudMember="m1" cloudConnected logout={()=>location.replace('/')} />
}
