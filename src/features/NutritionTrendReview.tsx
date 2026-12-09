import { useMemo, useState } from 'react'
import { nutritionTrendReview } from '../domain/nutritionTrendReview'
import { goalLabels } from '../domain/wellness'
import { targetText } from '../domain/targets'
import { formatDay } from '../domain/dates'
import type { Member, State } from '../domain/state'

type TrendProps = { state: State; member: Member; today: string }

export function NutritionTrendReview(props: TrendProps) {
  const [open,setOpen]=useState(false)
  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>体重推移と栄養目標の見直し（直近14日）</summary>
    {open && <TrendContents {...props}/>}
  </details>
}

function TrendContents({state,member,today}:TrendProps) {
  const review = useMemo(()=>nutritionTrendReview(state,member,today),[state,member,today])
  const { current, previous, weights, goal, targetKg, base } = review
  const kcal = (value: number | null) => value === null ? '記録なし' : Math.round(value).toLocaleString('ja-JP') + ' kcal'
  const kg = (value: number | null) => value === null ? '記録不足' : value.toFixed(1) + ' kg'
  return <>
    <p>生活目標：{goalLabels[goal]} ／ 目標体重：{targetKg === undefined ? '未設定' : targetKg + ' kg'}</p>
    <p>現在の通常日エネルギー目標：{base ? targetText(base, 'kcal') : '未設定'}</p>
    <p>今日を除く、完了した7日間ずつを比較します。</p>
    {([['前の7日', previous, weights.previous], ['直近7日', current, weights.current]] as const).map(([label, period, weight]) => <section key={period.start}>
      <h4>{label}（{formatDay(period.start)}〜{formatDay(period.end)}）</h4>
      <p>体重平均：{kg(weight)} ／ 記録分の1日平均：{kcal(period.recordedAverage)}</p>
      <p>エネルギー記録のある日：{period.knownDays}/7日 ／ 成分値に欠損がある日：{period.partialDays}日</p>
      <p>自宅の食事記録：{period.homeRecorded}/{period.homeExpected}件 ／ 外食・間食記録：{period.externalCount}件</p>
    </section>)}
    <p>週間平均体重の変化：{weights.change === null ? '記録不足' : (weights.change > 0 ? '+' : '') + weights.change.toFixed(2) + ' kg'}</p>
    {(weights.change === null || current.knownDays < 7 || previous.knownDays < 7 || current.partialDays > 0 || previous.partialDays > 0 || current.homeRecorded < current.homeExpected || previous.homeRecorded < previous.homeExpected) ?
      <p>記録が不足しています。目標変更の判断に使う前に記録を確認してください。</p> :
      <p>登録済みの記録を比較できます。ただし未登録の外食や間食もあり得るため、実際の摂取量やエネルギー収支を確定できません。</p>}
    <p className="muted">記録分の平均は数値がある日のみを分母にし、未記録日を0としません。短期間の体重変化には水分なども影響します。目標に対する増減量や安全性をこの数値だけで判断せず、必要なら専門家と相談して設定で見直してください。自動変更はしません。</p>
  </>
}
