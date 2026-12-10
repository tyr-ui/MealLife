export const tabs = {
 home:['ホーム','⌂'],plan:['献立','▤'],shopping:['買い物','◇'],stock:['冷蔵庫','▥'],nutrition:['栄養','◔'],
} as const
export type Tab=keyof typeof tabs
export const homeSections={hero:'今日の食卓',meals:'今日の食事予定',reminders:'今日の確認・準備',notifications:'通知の設定'} as const
export type HomeSection=keyof typeof homeSections
export type Layout={tabs:Tab[];home:HomeSection[]}
export function normalizeOrder<T extends string>(value:unknown,keys:readonly T[]):T[]{
 const selected=Array.isArray(value)?[...new Set(value.filter((key):key is T=>typeof key==='string'&&keys.includes(key as T)))]:[]
 return [...selected,...keys.filter(key=>!selected.includes(key))]
}
export function normalizeLayout(value:unknown):Layout{
 const raw=value&&typeof value==='object'?value as Partial<Record<keyof Layout,unknown>>:{}
 return {tabs:normalizeOrder(raw.tabs,Object.keys(tabs) as Tab[]),home:normalizeOrder(raw.home,Object.keys(homeSections) as HomeSection[])}
}
export function moveItem<T>(order:T[],key:T,direction:-1|1):T[]{
 const index=order.indexOf(key),next=index+direction
 if(index<0||next<0||next>=order.length)return order
 const result=[...order]
 const adjacent=result[next]
 if(adjacent===undefined)return order
 result[index]=adjacent
 result[next]=key
 return result
}
const key=(scope:string)=>'meallife-layout-v1:'+scope
export function readLayout(scope:string):Layout{
 try{return normalizeLayout(JSON.parse(localStorage.getItem(key(scope))??'null'))}catch{return normalizeLayout(null)}
}
export function writeLayout(scope:string,layout:Layout):boolean{
 try{localStorage.setItem(key(scope),JSON.stringify(normalizeLayout(layout)));return true}catch{return false}
}
