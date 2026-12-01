import { useMemo, useState } from 'react'
import { foods } from '../domain/catalog'
import { formatDay } from '../domain/dates'
import { usagePeriods, usageSummary } from '../domain/usageInsights'
import type { State } from '../domain/state'

const yen=(value:number|null)=>value===null?'未集計':Math.round(value).toLocaleString('ja-JP')+'円'
const minutes=(value:number|null)=>value===null?'未記録':value.toLocaleString('ja-JP')+'分'

export function UsageInsights({state,today}:{state:State;today:string}){
 const [open,setOpen]=useState(false)
 const [period,setPeriod]=useState<'week'|'month'|'previousMonth'>('week')
 const [showTrend,setShowTrend]=useState(false)
 const periods=usagePeriods(today)
 const {start,end}=periods[period]
 const result=useMemo(()=>open?usageSummary(state,start,end):null,[state,start,end,open])
 const trend=useMemo(()=>open&&showTrend?usagePeriods(today).completedWeeks.map(p=>usageSummary(state,p.start,p.end)):[],[state,today,showTrend,open])
 return <section className="panel">
  <h2>食費・調理の実績</h2>
  <details onToggle={e=>setOpen(e.currentTarget.open)}>
   <summary>期間別の利用実績を見る</summary>
   {result&&<>
   <label>集計期間<select value={period} onChange={e=>{const value=e.currentTarget.value;if(value==='week'||value==='month'||value==='previousMonth')setPeriod(value)}}>
    <option value="week">今週（今日まで）</option><option value="month">今月（今日まで）</option><option value="previousMonth">先月（全期間）</option>
   </select></label>
   <p>{formatDay(start)}〜{formatDay(end)}</p>
   <h3>食材の購入支出</h3>
   <p><strong>{yen(result.purchaseYen)}</strong> ／ 購入記録 {result.purchaseCount}件</p>
   <p>金額入力済み {result.knownPurchaseCount}件、未入力 {result.purchaseCount-result.knownPurchaseCount}件</p>
   <p className="muted">登録済みの商品代の合計です。外食・未登録購入は含まず、実際の家計簿の食費総額ではありません。</p>
   <h3>調理の実績</h3>
   <p>調理済み {result.cooked}食事枠 ／ 主料理 {result.distinct}種類</p>
   <p>1人前当たりの概算食材原価：<strong>{yen(result.costPerServing)}</strong></p>
   <p>全材料の原価を計算できた調理 {result.costCount}/{result.cooked}件（合計 {result.costServings}人前）</p>
   <p className="muted">購入量・商品代・使用量による按分です。手入力在庫、金額不明、在庫補正などの影響で原価が不明な調理は除外します。購入履歴の訂正に応じて再計算されます。実際に食べた量、光熱費、外食、補食の原価は含みません。</p>
   <h3>調理時間</h3>
   <p>実績時間の記録 {result.timed}/{result.cooked}件</p>
   <p>同じ記録の実際の合計 {minutes(result.actualMinutes)} ／ レシピ記載の合計 {minutes(result.catalogMinutes)}</p>
   {result.timed>0&&<p>平均実績 {Math.round(result.actualMinutes!/result.timed)}分／食事枠</p>}
   <h3>よく作る料理・使用食材</h3>
   {result.dishes.length?<ul>{result.dishes.slice(0,5).map(row=><li key={row.id}>{row.name}：{row.count}回</li>)}</ul>:<p>調理記録はありません。</p>}
   {result.foods.length>0&&<ul>{result.foods.slice(0,5).map(row=><li key={row.foodId}>{foods[row.foodId].name}：{row.grams.toLocaleString('ja-JP')}g</li>)}</ul>}
   <p>現在の明示評価の平均：{result.meanRating===null?'未評価':result.meanRating.toFixed(2)+'/5'}（{result.ratingCount}/{result.cooked}食事枠）</p>
   <p className="muted">実際の調理に使った食材と主料理を集計します。評価は調理当時の記録ではなく現在の評価です。</p>
   <label className="check"><input type="checkbox" checked={showTrend} onChange={e=>setShowTrend(e.currentTarget.checked)}/>過去8週間の推移を表示</label>
   {showTrend&&<><p>完了した週のみ。金額・時間の記録件数も比較してください。</p>
    <div className="table-scroll"><table><caption>購入支出と調理時間</caption><thead><tr><th>週</th><th>入力済み支出</th><th>実績時間</th></tr></thead><tbody>{trend.map(row=><tr key={row.start}><th scope="row">{formatDay(row.start)}</th><td>{yen(row.purchaseYen)}<br/>{row.knownPurchaseCount}/{row.purchaseCount}件</td><td>{minutes(row.actualMinutes)}<br/>{row.timed}/{row.cooked}件</td></tr>)}</tbody></table></div>
   </>}
   </>}
  </details>
 </section>
}
