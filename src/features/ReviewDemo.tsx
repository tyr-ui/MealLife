import {useRef,useState,useCallback} from 'react'
import {App} from './App'
import {defaultState,getSlot,saveSlot,stateSchema} from '../domain/state'
import {todayJst,addDays} from '../domain/dates'
import type {Commit} from '../data/useHousehold'

// Isolated review controller: no IndexedDB, Firebase or real household records.
function seed(){
 const day=todayJst(),state=defaultState()
 state.members=state.members.map((member,i)=>({...member,name:'架空メンバー'+(i+1),sharingReady:true}))
 state.lots=[{id:'00000000-0000-4000-8000-000000000001',foodId:'rice',grams:450,measured:true,location:'常温',expiry:{kind:'目安',date:addDays(day,10)},opened:null,source:'manual',at:new Date().toISOString()}]
 const first=saveSlot(state,{...getSlot(state,day,'dinner'),recipeId:'natto-rice',fixed:true})
 return stateSchema.parse(saveSlot(first,{...getSlot(first,addDays(day,1),'dinner'),recipeId:'tuna-rice',fixed:true}))
}
export function ReviewDemo(){
 const [saved,setSaved]=useState(()=>({state:seed(),revision:0}))
 const current=useRef(saved)
 const [message,setMessage]=useState('')
 const [error,setError]=useState('')
 const dismissSavedMessage=useCallback(()=>setMessage(''),[])
 const commit:Commit=async(update,expectedRevision,onFailure)=>{
  setError('');setMessage('')
  try{
   if(expectedRevision!==undefined&&expectedRevision!==current.current.revision)throw Error('別の操作でデータが更新されました。')
   const result=update(current.current.state)
   const changed=result.state!==current.current.state
   const next={state:changed?stateSchema.parse(result.state):current.current.state,revision:current.current.revision+Number(changed)}
   current.current=next;setSaved(next);setMessage(result.message??'デモに保存しました。');return true
  }catch(e){(onFailure??setError)(e instanceof Error?e.message:'保存できませんでした。');return false}
 }
 return <App controller={{saved,commit,error,message,busy:false,dismissSavedMessage}} reviewDemo cloudMember="m1" cloudConnected logout={()=>location.replace('/')} />
}
