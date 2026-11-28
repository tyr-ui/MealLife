import { findRecipe, foodIds, foods, meals, mealLabels, type Meal } from '../domain/catalog'
import { addDays, formatDay, weekDates } from '../domain/dates'
import { finishCooking, shoppingList, undoCooking } from '../domain/inventory'
import { getAttendance, getSlot, membersOn, portions, recipeAmounts, saveSlot, statusLabels, statuses, type Slot, type State } from '../domain/state'
import { availableRecipes, constraints, fillWeek, plannedRecipe, propose } from '../planner/planner'
import type { ScreenProps } from './context'

export function WeekNavigation({ week, shiftWeek }: { week: string; shiftWeek: (delta: number) => void }) {
  return <div className="week-nav">
    <button type="button" onClick={() => shiftWeek(-7)} aria-label="前の週">‹</button>
    <span>{formatDay(week)} 〜 {formatDay(addDays(week, 6))}</span>
    <button type="button" onClick={() => shiftWeek(7)} aria-label="次の週">›</button>
  </div>
}

export function Home({ state, today, openPlan, openShopping }: Pick<ScreenProps, 'state' | 'today'> & {
  openPlan: (meal?: Meal) => void
  openShopping: () => void
}) {
  const todayMeals = meals.map((meal) => getSlot(state, today, meal))
    .filter((slot) => portions(state, slot).total || portions(state, slot).reserve || Object.keys(slot.people).length)
  return <>
    <section className="hero">
      <p className="date-caption">{formatDay(today, true)}</p>
      <h1>今日の食卓</h1>
      <p>今日の予定を確認して、買うものをまとめましょう。</p>
      <button type="button" className="primary" onClick={() => openPlan()}>献立を開く <span aria-hidden="true">→</span></button>
    </section>
    <section className="panel">
      <h2>今日の食事</h2>
      {todayMeals.length === 0 && <p className="muted">今日の食事予定はありません。</p>}
      <ul className="clean-list">{todayMeals.map((slot) => {
        const { total, reserve } = portions(state, slot)
        return <li key={slot.meal} className="summary-row">
          <div>
            <strong>{mealLabels[slot.meal]}</strong>
            <p>{plannedRecipe(state, slot)?.name ?? (total ? '料理は未選択' : '自宅分なし')}</p>
          </div>
          <button type="button" onClick={() => openPlan(slot.meal)} aria-label={mealLabels[slot.meal] + 'の予定を開く'}>
            {total} 人前{reserve > 0 && ` ＋予備 ${reserve}`}
          </button>
        </li>
      })}</ul>
    </section>
    <section className="panel">
      <h2>確認事項</h2>
      <p>{state.lots.filter((item) => item.grams !== 0 && item.expiry && item.expiry.date <= today).length} 件の在庫が表示された期限・目安に達しています。</p>
      <button type="button" onClick={openShopping}>買い物メモへ</button>
    </section>
  </>
}

export function Plan({ state, commit, today, week, date, meal, selectDate, selectMeal, shiftWeek }: ScreenProps & {
  date: string
  meal: Meal
  selectDate: (date: string) => void
  selectMeal: (meal: Meal) => void
  shiftWeek: (delta: number) => void
}) {
  const slot = getSlot(state, date, meal)
  const recipe = findRecipe(slot.recipeId)
  const candidates = availableRecipes(state, slot)
  const { total, reserve, late, people } = portions(state, slot)
  const reasons = recipe && !slot.preparation ? constraints(state, slot, recipe) : []
  const members = slot.preparation ? state.members.filter((member) => slot.preparation?.people[member.id]) : membersOn(state, date)
  const slotLabel = mealLabels[meal]

  function changePlan(edit: (previous: Slot, latest: State) => Slot) {
    return commit((latest) => {
      const previous = getSlot(latest, date, meal)
      if (date < today) throw new Error('過去の予定は変更できません。')
      if (previous.preparation) throw new Error('調理を取り消してから予定を変更してください。')
      const updated = edit(previous, latest)
      if (updated.guests !== previous.guests || updated.recipeId !== previous.recipeId) updated.guestsApprovedFor = undefined
      return { state: saveSlot(latest, updated) }
    })
  }

  function choose(id: string | null) {
    void changePlan((previous, latest) => {
      if (previous.fixed) throw new Error('固定を解除してから料理を変更してください。')
      if (id && !availableRecipes(latest, previous).some((recipe) => recipe.id === id)) {
        throw new Error('この料理は現在の食事条件に合いません。')
      }
      return { ...previous, recipeId: id }
    })
  }

  return <>
    <header className="screen-title"><h1>献立</h1><p>自宅で食べる人と、料理を決める</p></header>
    <section className="panel">
      <WeekNavigation week={week} shiftWeek={shiftWeek} />
      <div className="day-picker" role="group" aria-label="献立の日付">
        {weekDates(week).map((day) => <button key={day} type="button" onClick={() => selectDate(day)}
          aria-pressed={day === date} aria-label={formatDay(day, true)} aria-current={day === today ? 'date' : undefined}>
          <span>{new Intl.DateTimeFormat('ja-JP', { weekday: 'short', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'))}</span>
          <strong>{Number(day.slice(-2))}</strong>
        </button>)}
      </div>
      <details className="week-overview">
        <summary>週間献立を見る</summary>
        <ul className="clean-list">{weekDates(week).map((day) => {
          const activeMeals = meals.map((item) => getSlot(state, day, item)).filter((item) => {
            const portion = portions(state, item)
            return portion.total || portion.reserve
          })
          return <li key={day}>
            <strong>{formatDay(day, true)}</strong>
            {activeMeals.length ? <div className="week-meals">{activeMeals.map((item) => {
              const dish = plannedRecipe(state, item)
              return <button type="button" key={item.meal} onClick={() => {
                selectDate(day)
                selectMeal(item.meal)
                document.getElementById('daily-plan')?.focus()
              }}>{mealLabels[item.meal]} · {dish?.name ?? (portions(state, item).total ? '未選択' : '未確定のみ')}</button>
            })}</div> : <p className="muted">自宅分なし</p>}
          </li>
        })}</ul>
      </details>
      <button type="button" className="primary fill-week" onClick={() => void commit((latest) => {
        const result = fillWeek(latest, week, today)
        return { state: result.state, message: result.filled || result.missing
          ? `${result.filled} 食に料理を提案しました。候補なし ${result.missing} 食。`
          : '今日以降に提案が必要な空き枠はありません。' }
      })}>週の空き枠を提案</button>
    </section>
    <section className="panel" id="daily-plan" tabIndex={-1} aria-label="選択した日の献立">
      <div className="segmented" role="group" aria-label="食事区分">
        {meals.map((item) => <button key={item} type="button" onClick={() => selectMeal(item)}
          aria-pressed={item === meal}>{mealLabels[item]}</button>)}
      </div>
      <h2>{formatDay(date, true)}の{slotLabel}</h2>
      {slot.preparation || date < today ? <p className="muted">{slot.preparation ?
        '調理済みの予定を変更するには調理を取り消してください。' : '過去の食事予定です。'}</p> : <>
        {members.map((member) => {
          const attendance = getAttendance(slot, member)
          const selectable = ['home', 'late', 'unsure'].includes(attendance.status)
          return <div key={member.id} className="member-row">
            <strong>{member.name}</strong>
            <label>予定
              <select aria-label={member.name + 'の予定'} value={attendance.status}
                onChange={(event) => {
                  const status = statuses.find((value) => value === event.currentTarget.value)
                  if (status) void changePlan((previous) => ({
                    ...previous, people: { ...previous.people, [member.id]: { ...getAttendance(previous, member), status } },
                  }))
                }}>
                {statuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
              </select>
            </label>
            <label>人前
              <select aria-label={member.name + 'の分量'} value={attendance.servings} disabled={!selectable}
                onChange={(event) => {
                  const servings = Number(event.currentTarget.value)
                  void changePlan((previous) => ({
                    ...previous, people: { ...previous.people, [member.id]: { ...getAttendance(previous, member), servings } },
                  }))
                }}>
                {Array.from({ length: 11 }, (_, index) => 0.5 + index * 0.25).map((value) =>
                  <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </div>
        })}
        <label className="compact-label">来客の追加分（人前）
          <select value={slot.guests} onChange={(event) => {
            const guests = Number(event.currentTarget.value)
            void changePlan((previous) => ({ ...previous, guests }))
          }}>
            {Array.from({ length: 9 }, (_, count) => <option key={count}>{count}</option>)}
          </select>
        </label>
      </>}
      <p className="meal-total"><strong>確定 {total} 人前</strong> <span>未確定の予備 {reserve} 人前</span></p>
      {late && <p className="notice">遅い帰宅分は早めに小分けして冷蔵し、食べる直前に十分に再加熱してください。</p>}
      {slot.guests > 0 && <p className="notice">来客のアレルギーや食事制限は、材料を決める前に本人に確認してください。</p>}
    </section>
    <section className="panel">
      <h2>料理</h2>
      {!slot.preparation && date >= today && <>
        <label>サンプルレシピ
          <select value={slot.recipeId ?? ''} onChange={(event) => choose(event.currentTarget.value || null)} disabled={slot.fixed || !total}>
            <option value="">料理を選ぶ</option>
            {recipe && reasons.length > 0 && <option value={recipe.id}>{recipe.name}（条件外）</option>}
            {candidates.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="button-row">
          <button type="button" disabled={!total || slot.fixed} onClick={() => void changePlan((previous, latest) => {
            if (previous.fixed) throw new Error('固定された献立です。')
            const alternate = propose(latest, previous, Boolean(previous.recipeId))
            if (!alternate) throw new Error('食事区分・器具・時間・食材の条件に合う別の料理がありません。')
            return { ...previous, recipeId: alternate.id }
          })}>{recipe ? '別の料理を提案' : '料理を提案'}</button>
          <button type="button" disabled={!recipe} aria-pressed={slot.fixed}
            onClick={() => void changePlan((previous) => ({ ...previous, fixed: !previous.fixed && !!previous.recipeId }))}>
            {slot.fixed ? '固定を解除' : '料理を固定'}
          </button>
        </div>
        {total > 0 && !candidates.length && <p className="notice">食事区分・器具・時間・食材の条件に合うサンプルがありません。</p>}
        {reasons.length > 0 && <p className="notice" role="status">{reasons.join('。')}。この料理は買い物と栄養の集計から外れます。</p>}
      </>}
      {recipe && <article className="recipe">
        <h3>{recipe.name}</h3>
        <p>{recipe.description}</p>
        <p className="muted">{recipe.minutes}分 ／ {recipe.tools.join('・') || '加熱器具なし'}</p>
        <details>
          <summary>材料と作り方</summary>
          <p>可食部の重量（{total ? total + ' 人前' : '1 人前'}）</p>
          <ul>{foodIds().filter((food) => recipe.grams[food]).map((food) =>
            <li key={food}>{foods[food].name} {recipeAmounts(recipe.grams, total || 1)[food]} g</li>)}</ul>
          <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className="muted">サンプルレシピ。商品の原材料表示、加熱・保存方法を確認してください。</p>
        </details>
        {slot.guests > 0 && !slot.preparation && date >= today && !reasons.length &&
          <label className="check"><input type="checkbox" checked={slot.guestsApprovedFor === recipe.id}
            onChange={(event) => {
              const checked = event.currentTarget.checked
              void changePlan((previous) => {
                if (previous.recipeId !== recipe.id || previous.guests !== slot.guests) {
                  throw new Error('来客の人数または料理が変わりました。')
                }
                return { ...previous, guestsApprovedFor: checked ? recipe.id : undefined }
              })
            }} />来客全員に食事制限を確認し、この料理の材料・調理条件を確認した</label>}
        {!slot.preparation && date === today && !reasons.length && (!slot.guests || slot.guestsApprovedFor === recipe.id) && <button type="button" className="primary"
          onClick={() => void commit((latest) => ({
            state: finishCooking(latest, getSlot(latest, date, meal), recipe.id, total, today, crypto.randomUUID(), new Date().toISOString(), people),
            message: '調理済みとして記録しました。',
          }))}>調理完了・在庫を減らす</button>}
        {slot.preparation && (() => {
          const preparation = slot.preparation
          return <>
            <p><strong>調理済み</strong></p>
            <fieldset className="choices">
              <legend>食べた人が食事を記録</legend>
              {members.filter((member) => preparation.people[member.id]).map((member) =>
                <label key={member.id}><input type="checkbox" checked={preparation.eatenBy.includes(member.id)} onChange={(event) => {
                  const checked = event.currentTarget.checked
                  void commit((latest) => {
                    const current = getSlot(latest, date, meal)
                    const prep = current.preparation
                    if (prep?.id !== preparation.id || !prep.people[member.id]) throw new Error('調理記録が更新されています。')
                    const eatenBy = prep.eatenBy.filter((id) => id !== member.id)
                    if (checked) eatenBy.push(member.id)
                    return { state: saveSlot(latest, { ...current, preparation: { ...prep, eatenBy } }) }
                  })
                }} />{member.name}</label>)}
            </fieldset>
            <p className="muted">調理を誤って記録し、使用分が手元にある場合に取り消せます。</p>
            <button type="button" onClick={() => void commit((latest) => ({
              state: undoCooking(latest, getSlot(latest, date, meal), preparation.id),
              message: '調理を取り消し、使用分を在庫へ戻しました。',
            }))}>調理を取り消す</button>
          </>
        })()}
      </article>}
      {shoppingList(state, week, today).length > 0 && <p className="muted">週の不足食材は買い物タブで確認できます。</p>}
    </section>
  </>
}
