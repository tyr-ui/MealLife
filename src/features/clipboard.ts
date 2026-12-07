import { useSyncExternalStore } from 'react'

// A generation identifies the most recent attempted write in this JS environment.
// A failed attempt is also invalidating: we cannot guarantee clipboard contents.
type ClipboardState={pending:boolean;generation:number}
const initial:ClipboardState={pending:false,generation:0}
let state=initial
const listeners=new Set<()=>void>()
const subscribe=(listener:()=>void)=>{
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}
const snapshot=()=>state
function publish(next:ClipboardState){
  state=next
  for(const listener of listeners)listener()
}
export function useClipboardState(){
  return useSyncExternalStore(subscribe,snapshot,()=>initial)
}
export function beginClipboardWrite(){
  if(state.pending)return null
  const generation=state.generation+1
  publish({pending:true,generation})
  let released=false
  return {generation,release:()=>{
    if(released)return
    released=true
    publish({pending:false,generation})
  }}
}
