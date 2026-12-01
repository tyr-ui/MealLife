import { useState } from 'react'
import { compareWeeklyLearning } from '../planner/weeklyLearningComparison'
import { formatDay } from '../domain/dates'
import { mealLabels } from '../domain/catalog'
import type { State } from '../domain/state'

type Result = ReturnType<typeof compareWeeklyLearning>
const number = (value: number | null, digits = 0) => value === null ? '—' : value.toFixed(digits)

export function WeeklyLearningComparison({state,today}:{state:State;today:string}){
 const [snapshot,setSnapshot]=useState<{source:State;today:string;result:Result}|null>(null)
 const [error,setError]=useState('')
 const result=snapshot?.source===state&&snapshot.today===today?snapshot.result:null
 function compare(){
  setError('')
  try{setSnapshot({source:state,today,result:compareWeeklyLearning(state,today)})}
  catch{setSnapshot(null);setError('試算できませんでした。献立・在庫・設定を確認してください。')}
 }
 const rows=result?[
  ['献立が決まった食事枠',result.baseline.filled+'件',result.learned.filled+'件'],
  ['未確定の食事枠',result.baseline.unfilled+'件',result.learned.unfilled+'件'],
  ['推定購入費（円）',number(result.baseline.cost),number(result.learned.cost)],
  ['価格不明の不足食材',result.baseline.unknownPrices+'種類',result.learned.unknownPrices+'種類'],
  ['レシピ記載の調理時間合計（分）',number(result.baseline.minutes),number(result.learned.minutes)],
  ['実績補正込みの推定時間（分）',number(result.baseline.estimatedMinutes),number(result.learned.estimatedMinutes)],
  ['実績補正の対象食事枠',number(result.baseline.measuredMenuCount),number(result.learned.measuredMenuCount)],
  ['在庫による充足率（%・重量基準）',number(result.baseline.stockCoverage===null?null:100*result.baseline.stockCoverage,1),number(result.learned.stockCoverage===null?null:100*result.learned.stockCoverage,1)],
  ['週末までに期限を迎える残量（g）',number(result.baseline.expiringRemaining,1),number(result.learned.expiringRemaining,1)],
  ['主料理の種類数',number(result.baseline.distinct),number(result.learned.distinct)],
  ['評価済み主料理の食事枠数',number(result.baseline.ratedCount),number(result.learned.ratedCount)],
  ['評価済み主料理の平均評価',number(result.baseline.meanRating,2),number(result.learned.meanRating,2)],
  ['週間栄養目標からの平均偏差',number(result.baseline.nutritionDeviation,3),number(result.learned.nutritionDeviation,3)],
  ['比較可能な週間栄養指標数',number(result.baseline.nutritionMeasurements),number(result.learned.nutritionMeasurements)],
  ['成分不足等で比較不能な指標数',number(result.baseline.unknownMeasurements),number(result.learned.unknownMeasurements)],
  ['日別栄養上限の超過指標',number(result.baseline.dailyExcess,3),number(result.learned.dailyExcess,3)],
 ]:[]
 return <details>
  <summary>今週の献立を学習あり・なしで比較</summary>
  <p>今日から日曜日までの空き枠について、好み・調理時間の学習を両方OFFまたはONにして試算します。既存の献立、在庫、設定は保存・変更しません。</p>
  <button type="button" onClick={compare}>週間献立を比較する</button>
  {error&&<p role="alert">{error}</p>}
  {snapshot&&!result&&<p>データまたは日付が変わりました。再試算してください。</p>}
  {result&&<>
   <p>{formatDay(result.start)}〜{formatDay(result.end)} ／ 内容が変わった食事枠：{result.changed}件</p>
   <div className="table-scroll"><table><caption>同じ入力条件による試算</caption><thead><tr><th>指標</th><th>学習なし</th><th>学習あり</th></tr></thead><tbody>{rows.map(([label,a,b])=><tr key={label}><th scope="row">{label}</th><td>{a}</td><td>{b}</td></tr>)}</tbody></table></div>
   <h3>献立の比較</h3>
   <ul>{Array.from(new Set([...result.baseline.meals,...result.learned.meals].map(row=>row.date+'/'+row.meal))).sort().map(key=>{
    const a=result.baseline.meals.find(row=>row.date+'/'+row.meal===key)
    const b=result.learned.meals.find(row=>row.date+'/'+row.meal===key)
    const row=a??b!
    return <li key={key}>{formatDay(row.date)} {mealLabels[row.meal]}：{a?.name??'未確定'} → {b?.name??'未確定'}{a?.components!==b?.components?'（組み合わせも異なります）':''}</li>
   })}</ul>
   <p className="muted">購入費は登録価格・購入履歴からパック単位で推定し、不明価格があれば総額は表示しません。送料等は含めません。在庫充足率は調味料を含む重量基準で、追加購入予定も含みます。調理時間は両案とも同じ履歴から推定し、記録不足はレシピの目安を使います。実測合計ではありません。期限残量は廃棄実績ではありません。栄養指標は既存の週間評価による概算で、記録されていない外食等は含みません。</p>
   <p className="muted">食事枠数や栄養指標の対象数が異なる場合、単純に優劣を判断できません。学習効果の実測ではなく、設定の自動変更も行いません。</p>
  </>}
 </details>
}
