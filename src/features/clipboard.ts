import { useSyncExternalStore } from 'react'

// One in-flight OS clipboard write per JavaScript environment.
// Do not queue writes: a later click must retain its own user activation.
let pending=false
const listeners=new Set<()=>void>()
const subscribe=(listener:()=>void)=>{
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}
const snapshot=()=>pending
function publish(value:boolean){
  pending=value
  for(const listener of listeners)listener()
}
export function useClipboardPending(){
  return useSyncExternalStore(subscribe,snapshot,()=>false)
}
export function beginClipboardWrite(){
  if(pending)return null
  publish(true)
  let released=false
  return ()=>{
    if(released)return
    released=true
    publish(false)
  }
}
