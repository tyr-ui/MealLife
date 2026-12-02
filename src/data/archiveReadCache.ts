// Screen-local cache for immutable history only, never IndexedDB/localStorage.
type Entry={value:string;bytes:number}
export function createArchiveReadCache(maxBytes=8*1024*1024,maxEntries=256){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<0||!Number.isSafeInteger(maxEntries)||maxEntries<0)throw Error('履歴キャッシュの上限が無効です。')
 const entries=new Map<string,Entry>()
 let used=0,epoch=0,scope=''
 function clear(){epoch++;entries.clear();used=0;scope=''}
 function open(nextScope:string){
  if(nextScope!==scope){clear();scope=nextScope}
  const version=epoch
  let serverReads=0,hits=0
  async function read(key:string,fetch:()=>Promise<string>){
   if(version!==epoch)throw Error('履歴の取得対象が変更されました。')
   const existing=entries.get(key)
   if(existing){entries.delete(key);entries.set(key,existing);hits++;return existing.value}
   serverReads++
   const value=await fetch()
   if(version!==epoch)throw Error('履歴の取得対象が変更されました。')
   const bytes=new TextEncoder().encode(value).length
   if(bytes<=maxBytes&&maxEntries>0){
    const old=entries.get(key)
    if(old){used-=old.bytes;entries.delete(key)}
    while(entries.size&&(used+bytes>maxBytes||entries.size>=maxEntries)){
     const first=entries.keys().next().value!
     used-=entries.get(first)!.bytes;entries.delete(first)
    }
    entries.set(key,{value,bytes});used+=bytes
   }
   return value
  }
  return {read,stats:()=>({serverReads,hits})}
 }
 return {open,clear,size:()=>({entries:entries.size,bytes:used})}
}
export type ArchiveReadCache=ReturnType<typeof createArchiveReadCache>

// Bound simultaneous generation requests, keep order, and stop opening new
// requests after failure. Already-running requests settle before returning.
export async function readArchiveBatches<T,R>(rows:readonly T[],read:(row:T)=>Promise<R>,width=4){
 if(!Number.isSafeInteger(width)||width<1||width>8)throw Error('履歴の同時取得数が無効です。')
 const result:R[]=[]
 for(let i=0;i<rows.length;i+=width){
  const batch=await Promise.allSettled(rows.slice(i,i+width).map(row=>Promise.resolve().then(()=>read(row))))
  for(const row of batch){
   if(row.status==='rejected')throw row.reason
   result.push(row.value)
  }
 }
 return result
}
