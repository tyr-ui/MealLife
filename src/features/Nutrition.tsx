import { useCallback, useMemo, useRef, useState } from 'react'
import { addDays, formatDay } from '../domain/dates'
import { targetNutrients, targetText, trackedTargets } from '../domain/targets'
import { membersOn } from '../domain/state'
import { nutrients, nutrientLabels, nutritionWeek, totalNutrient, type Nutrient } from '../domain/nutrition'
import type { ScreenProps } from './context'
import { WeekNavigation } from './Plan'
import { ExternalMeals } from './ExternalMeals'
import { StockSnack } from './StockSnack'
import { Activity } from './Activity'
import { WellnessSettings } from './WellnessSettings'
import { NutritionTrendReview } from './NutritionTrendReview'
import { activityTarget } from '../domain/activity'
import { externalTotal, combinedTotal } from '../domain/externalMeals'
import { snackPlanTotal } from '../domain/snackNutrition'

function formatTotal(total: {value:number|null;missing:number}, key:Nutrient) {
  const {value,missing}=total
  if(value===null)return 'データなし'
  // Presentation only: retain full precision for totals, targets and alerts.
  const digits=key==='kcal'?0:1
  const unit=nutrientLabels[key][1],minimum=10**(-digits)
  const text=value>0&&value<minimum/2?minimum+' '+unit+'未満':new Intl.NumberFormat('ja-JP',{maximumFractionDigits:digits}).format(value)+' '+unit
  return text+(missing?'（一部）':'')
}
function nutritionMembers(state:ScreenProps['state'],week:string,cloudMember:ScreenProps['cloudMember']) {
  const period = [week, addDays(week, 6), ...(state.settings.roster ?? []).map(({ from }) => from)
    .filter((from) => from >= week && from <= addDays(week, 6))]
  return state.members.filter((member) => cloudMember ? member.id === cloudMember :
    (period.some((day) => membersOn(state, day).includes(member)) ||
    state.slots.some((slot) => slot.date >= week && slot.date <= addDays(week, 6) && slot.preparation?.expected?.includes(member.id))))
}
export function Nutrition({ state, week, today, cloudMember, commit, shiftWeek, showWeekControls, externalDirty, onExternalDirtyChange, activityDirty, onActivityDirtyChange, wellnessDirty, onWellnessDirtyChange }: ScreenProps & { shiftWeek: (days: number) => void; showWeekControls:boolean; externalDirty:boolean; onExternalDirtyChange:(dirty:boolean)=>void; activityDirty:boolean; onActivityDirtyChange:(dirty:boolean)=>void; wellnessDirty:boolean; onWellnessDirtyChange:(dirty:boolean)=>void }) {
  const [person, setPerson] = useState('')
  const [snackDraftReset, setSnackDraftReset] = useState(0)
  const dirtyDrafts = useRef({ external: false, snack: false })
  const markExternalDraft = useCallback((dirty: boolean) => {
    dirtyDrafts.current.external = dirty
    onExternalDirtyChange(dirty || dirtyDrafts.current.snack)
  }, [onExternalDirtyChange])
  const markSnackDraft = useCallback((dirty: boolean) => {
    dirtyDrafts.current.snack = dirty
    onExternalDirtyChange(dirty || dirtyDrafts.current.external)
  }, [onExternalDirtyChange])
  const members = nutritionMembers(state,week,cloudMember)
  const member = members.find((item) => item.id === person) ?? members[0]!
  const { summary, focus, dailyRows, weeklyRows } = useMemo(() => {
    const summary = nutritionWeek(state, week, today, member)
    const weekEnd = addDays(week, 6)
    const external = (member.externalMeals ?? []).filter(r => r.date >= week && r.date <= weekEnd && r.date <= today)
    const focus = today >= week && today <= weekEnd ? today : week
    const snacksDay = summary.snacks.filter(r => r.date === focus)
    const actualDay = summary.actual.filter(r => r.date === focus)
    const plannedDay = summary.planned.filter(r => r.date === focus)
    const externalDay = external.filter(r => r.date === focus)
    const dailyRows = (['kcal','protein','fat','carb'] as const).map(key => {
      const target = activityTarget(member, key, focus)
      return {
        key,
        actual: actualDay.length || externalDay.length ? formatTotal(combinedTotal(totalNutrient(actualDay, key), externalTotal(externalDay, key)), key) : '—',
        planned: plannedDay.length || snacksDay.length ? formatTotal(combinedTotal(totalNutrient(plannedDay, key), snackPlanTotal(snacksDay, key)), key) : '—',
        target: target ? targetText(target, nutrientLabels[key][1]) : '未設定',
      }
    })
    const weeklyRows = nutrients.map(key => ({
      key,
      actual: summary.actual.length || external.length ? formatTotal(combinedTotal(totalNutrient(summary.actual, key), externalTotal(external, key)), key) : '—',
      planned: summary.planned.length || summary.snacks.length ? formatTotal(combinedTotal(totalNutrient(summary.planned, key), snackPlanTotal(summary.snacks, key)), key) : '—',
    }))
    return { summary, focus, dailyRows, weeklyRows }
  }, [state, week, today, member])

  return <>
    <header className="screen-title"><h1>栄養</h1><p>メンバーごとの週間記録</p></header>
    <section className="panel">
      {showWeekControls && <WeekNavigation week={week} shiftWeek={delta=>{
        const nextMembers=nutritionMembers(state,addDays(week,delta),cloudMember)
        const nextMember=nextMembers.find(item=>item.id===person)??nextMembers[0]
        const changesMember=nextMember?.id!==member.id
        const lostDrafts=[
          dirtyDrafts.current.external&&'外食・間食入力',
          dirtyDrafts.current.snack&&'在庫からの補食入力',
          changesMember&&activityDirty&&'活動入力',
          changesMember&&wellnessDirty&&'体重・生活目標の入力',
        ].filter(Boolean)
        if(lostDrafts.length&&!window.confirm('未保存の'+lostDrafts.join('、')+'があります。'+(changesMember?'週を変えると表示メンバーが変わります。':'')+'破棄して週を切り替えますか？'))return
        if(dirtyDrafts.current.snack){
          markSnackDraft(false)
          setSnackDraftReset(reset=>reset+1)
        }
        markExternalDraft(false)
        if(changesMember){
          onActivityDirtyChange(false)
          onWellnessDirtyChange(false)
        }
        shiftWeek(delta)
      }} />}
      <label>メンバー<select aria-label="メンバー" value={member.id} onChange={(event) => {const next=event.currentTarget.value;if(next===member.id)return;if((externalDirty||activityDirty||wellnessDirty)&&!window.confirm((wellnessDirty?'未保存の体重・生活目標があります。':externalDirty?'未保存の食事入力があります。':'未保存の活動入力があります。')+'破棄してメンバーを切り替えますか？')){event.currentTarget.value=member.id;return}dirtyDrafts.current={external:false,snack:false};onExternalDirtyChange(false);onActivityDirtyChange(false);onWellnessDirtyChange(false);setPerson(next)}}>
        {members.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <h3>{formatDay(focus,true)}のエネルギー・PFC</h3>
      <div className="table-scroll"><table><caption>記録・予定・設定目標（概算）</caption><thead><tr><th>項目</th><th>記録</th><th>予定</th><th>目標</th></tr></thead><tbody>{dailyRows.map(row => <tr key={row.key}><th scope="row">{nutrientLabels[row.key][0]}</th><td>{row.actual}</td><td>{row.planned}</td><td>{row.target}</td></tr>)}</tbody></table></div>
      <p className="muted">記録がない食事は集計されません。目標との差を実際の不足量として断定しません。</p>
      <div className="coverage">
        <div><strong>{summary.actual.length} / {summary.due}</strong><span>今日までの記録</span></div>
        <div><strong>{summary.unrecorded}</strong><span>未記録の食事</span></div>
        <div><strong>{summary.planned.length}</strong><span>予定の食事</span></div>
      </div>
      {summary.due > 0 && <p>記録カバー率 {Math.round(summary.actual.length * 100 / summary.due)}%</p>}
      <p className="muted">記録と予定はどちらもレシピ・食品成分からの推定です。予定列には未消化の追加購入予定も含みます。未記録分や調理による変化は反映しません。</p>
      <div className="table-scroll"><table>
        <caption>週間の栄養量（概算）</caption>
        <thead><tr><th scope="col">項目</th><th scope="col">記録合計</th><th scope="col">予定</th></tr></thead>
        <tbody>{weeklyRows.map(row => <tr key={row.key}>
          <th scope="row">{nutrientLabels[row.key][0]}</th><td>{row.actual}</td><td>{row.planned}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted">「一部」は欠損や微量値を除いて算出した合計です。記録合計には記録した自宅の料理と外食・間食が含まれます。外食・間食の記録件数は上の食事カバー率とは別に表示します。未入力は0ではありません。</p>
      <StockSnack key={'stock-snack-'+member.id+':'+snackDraftReset} state={state} member={member} today={today} commit={commit} onDraftChange={markSnackDraft} />
      <ExternalMeals key={member.id+':'+week} member={member} today={today} week={week} commit={commit} onDraftChange={markExternalDraft} />
      <Activity key={'activity-'+member.id} member={member} today={today} week={week} commit={commit} onDraftChange={onActivityDirtyChange}/>
      <WellnessSettings key={'wellness-'+member.id} member={member} today={today} commit={commit} onDraftChange={onWellnessDirtyChange}/>
      <NutritionTrendReview state={state} member={member} today={today} />
      <h3>通常日1日当たりの設定目標</h3>
      {targetNutrients.some((key) => member.nutritionTargets?.[key]) ? <ul>
        {targetNutrients.map((key) => {
          const target = member.nutritionTargets?.[key]
          return target ? <li key={key}>{trackedTargets[key][0]} {targetText(target, trackedTargets[key][1])}</li> : null
        })}
      </ul> : <p>設定で目標を入力できます。</p>}
      {summary.dailyLimitAlerts.length > 0 && <section className="notice">
        <h3>日別上限を超える見込み</h3>
        <p>各日の自宅の記録・予定、追加購入予定と外食・間食のうち、分かる成分量の合計です。未入力や概算があるため実際の摂取量を保証するものではありません。</p>
        <ul>{summary.dailyLimitAlerts.map(({ date, nutrient, amount, limit }) => <li key={date + nutrient}>
          {formatDay(date, true)} {trackedTargets[nutrient][0]} {amount.toFixed(1)} {trackedTargets[nutrient][1]}（上限 {limit}）
        </li>)}</ul>
      </section>}
      <p className="source">食品成分の出典 <a href="https://www.mext.go.jp/a_menu/syokuhinseibun/mext_00001.html">日本食品標準成分表（八訂）増補2023年</a>（2026年3月27日更新版の数値を抜粋・加工）</p>
    </section>
  </>
}
