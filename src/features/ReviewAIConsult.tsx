import {useState} from 'react'
import {foods,mealLabels,meals} from '../domain/catalog'
import {addDays,weekDates} from '../domain/dates'
import {shoppingList,shoppingListText} from '../domain/inventory'
import {getSlot,portions,type State} from '../domain/state'
import {plannedRecipe} from '../planner/planner'

const purposes={plan:'今後7日間の献立を相談',shopping:'まとめ買い・不足食材を相談',stock:'在庫を使い切る献立を相談'} as const
type Purpose=keyof typeof purposes
const sections={plan:'献立と人数',shopping:'不足食材・購入目安',stock:'食材在庫と期限',time:'調理時間の上限'} as const
type Section=keyof typeof sections

// Explicit allowlist, demo only. Never include member profiles, health data,
// raw records, IDs, source URLs, prices paid or personal notes.
export function consultationText(state:State,today:string,purpose:Purpose|'',selected:Section[]){
 if(!purpose||!selected.length)return ''
 const end=addDays(today,6)
 const parts=['架空のレビュー用データです。','相談目的：'+purposes[purpose],'対象期間：'+today+'〜'+end,'未確定の在庫・献立は推測で確定しないでください。アレルギーや健康条件はここに含まれていません。安全性は別途確認します。']
 if(selected.includes('plan')){
  const lines=weekDates(today).flatMap(day=>meals.map(meal=>{
   const slot=getSlot(state,day,meal),recipe=plannedRecipe(state,slot),{total,reserve}=portions(state,slot)
   return day+' '+mealLabels[meal]+'：'+(total>0||reserve>0?(recipe?.name??'料理未選択')+'／'+total+'人前'+(reserve?'＋予備'+reserve:'')+(slot.preparation?'（調理済み）':''):'自宅分なし')
  }))
  parts.push('【献立と人数】',...lines)
 }
 if(selected.includes('shopping'))parts.push('【不足食材】',shoppingListText(shoppingList(state,today,today),today,today))
 if(selected.includes('stock')){
  const lots=state.lots.slice(0,100)
  parts.push('【在庫：登録量（調理消費反映前の量を含む）】',...lots.map(lot=>foods[lot.foodId].name+'：'+(lot.grams===null?'数量不明':lot.grams+' g')+'／'+lot.location+'／期限 '+(lot.expiry?.date??'未設定')))
  if(state.lots.length>lots.length)parts.push('先頭100件のみ。全在庫ではありません。')
  parts.push('登録量は残量ではありません。購入・調理前に現在庫を確認してください。')
 }
 if(selected.includes('time'))parts.push('【調理時間の設定】平日 '+state.settings.weekdayMinutes+'分／休日 '+state.settings.weekendMinutes+'分')
 return parts.join('\n')
}
export function ReviewAIConsult({state,today}:{state:State;today:string}){
 const [purpose,setPurpose]=useState<Purpose|''>('')
 const [selected,setSelected]=useState<Section[]>([])
 const [preview,setPreview]=useState('')
 const [notice,setNotice]=useState('')
 const draft=consultationText(state,today,purpose,selected),current=Boolean(preview&&preview===draft)
 const invalidate=()=>{setPreview('');setNotice('')}
 async function copy(){
  if(!current)return
  try{await navigator.clipboard.writeText(preview);setNotice('コピーしました。外部AIへの送信は行っていません。')}
  catch{setNotice('コピーできませんでした。テキストを選択して手動でコピーしてください。')}
 }
 return <section className="panel" aria-label="今週の献立を相談する">
 <h2>今週の献立を相談する</h2><p className="muted">選んだ架空データから、ChatGPTやMuseなどに貼り付ける相談文を作ります。外部AIの呼び出し・自動登録は行いません。</p>
 <details><summary>相談内容を作る</summary>
 <label>相談目的<select aria-label="相談目的" value={purpose} onChange={e=>{setPurpose(e.target.value as Purpose|'');invalidate()}}><option value="">選択してください</option>{Object.entries(purposes).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
 <fieldset><legend>含める情報（未選択から開始）</legend>{(Object.keys(sections) as Section[]).map(key=><label key={key}><input type="checkbox" checked={selected.includes(key)} onChange={e=>{setSelected(old=>e.target.checked?[...old,key]:old.filter(k=>k!==key));invalidate()}}/>{sections[key]}</label>)}</fieldset>
 <p className="muted">個人名、健康記録、アレルギー、購入履歴、メモは含めません。安全性や個人の条件は別途確認してください。</p>
 <button type="button" disabled={!draft} onClick={()=>{setPreview(draft);setNotice('')}}>相談文をプレビュー</button>
 {current&&<><label>相談用テキスト<textarea aria-label="相談用テキスト" readOnly rows={8} value={preview} onFocus={e=>e.target.select()}/></label><button type="button" onClick={copy}>相談文をコピー</button></>}
 {notice&&<p role="status">{notice}</p>}
 </details></section>
}
