import {homeSections,moveItem,normalizeLayout,tabs,type Layout} from './layoutPreferences'

function Order<T extends string>({title,order,label,change}:{title:string;order:T[];label:(key:T)=>string;change:(next:T[])=>void}){
 return <section><h3>{title}</h3><ol className="layout-order">{order.map((id,index)=><li key={id}>
  <span>{label(id)}</span>
  <button type="button" aria-label={label(id)+'を上へ'} disabled={index===0} onClick={()=>change(moveItem(order,id,-1))}>↑</button>
  <button type="button" aria-label={label(id)+'を下へ'} disabled={index===order.length-1} onClick={()=>change(moveItem(order,id,1))}>↓</button>
 </li>)}</ol></section>
}
export function LayoutSettings({layout,apply,notice}:{layout:Layout;apply:(next:Layout)=>void;notice:string}){
 return <details className="panel"><summary>表示の並べ替え（この端末のみ）</summary>
 <p className="muted">上下ボタンで移動します。食事記録や共有相手の表示は変わりません。</p>
 <Order title="下部タブ" order={layout.tabs} label={id=>tabs[id][0]} change={next=>apply({...layout,tabs:next})}/>
 <Order title="ホームの表示順" order={layout.home} label={id=>homeSections[id]} change={next=>apply({...layout,home:next})}/>
 <button type="button" onClick={()=>apply(normalizeLayout(null))}>表示順を初期状態に戻す</button>
 {notice&&<p role="status">{notice}</p>}
 </details>
}
