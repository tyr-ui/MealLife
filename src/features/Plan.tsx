import {useRef,useState} from 'react'
import {homeSections,normalizeOrder,type HomeSection} from './layoutPreferences'
import { categoryLabels, combineMenu, componentCategories, findRecipe, foodIds, foods, foodSafetyReference, menuParts, meals, mealLabels, recipes, safetyNotes, type Meal, type Recipe } from '../domain/catalog'
import { addDays, formatDay, weekDates } from '../domain/dates'
import { cookingStockPreview, finishCooking, shoppingList, undoCooking } from '../domain/inventory'
import { getAttendance, getSlot, membersOn, portions, recipeAmounts, saveSlot, statusLabels, statuses, type Slot, type State } from '../domain/state'
import { availableRecipes, constraints, fillWeek, plannedRecipe, propose, proposeMenu } from '../planner/planner'
import { RecipeLibrary } from './RecipeLibrary'
import { ExternalRecipeDrafts } from './ExternalRecipeDrafts'
import { ExternalPlanPicker } from './ExternalPlanPicker'
import { resolveSlotRecipe } from '../domain/externalPlan'
import { PortionSuggestion } from './PortionSuggestion'
import { HomeReminders } from './HomeReminders'
import { CalendarReminders } from './CalendarReminders'
import { ReviewAIConsult } from './ReviewAIConsult'
import { CookingCompletion } from './CookingCompletion'
import { UseUpPlanner } from './UseUpPlanner'
import { cookingTimeEvidence, estimatedCookingTime } from '../planner/cookingTime'
import { StockFinder } from './StockFinder'
import { stockRecipeCandidates } from '../planner/stockFinder'
import { queryMatches, recipeNameMatches } from '../domain/recipeQuery'
import { portionSuggestion } from '../domain/energyEstimate'
import { personalMealOptions } from '../domain/personalMealOptions'
import type { ScreenProps } from './context'

export function WeekNavigation({ week, shiftWeek, disabled = false }: { week: string; shiftWeek: (delta: number) => void; disabled?: boolean }) {
  return <div className="week-nav">
    <button type="button" onClick={() => shiftWeek(-7)} disabled={disabled} aria-label="前の週">‹</button>
    <span>{formatDay(week)} 〜 {formatDay(addDays(week, 6))}</span>
    <button type="button" onClick={() => shiftWeek(7)} disabled={disabled} aria-label="次の週">›</button>
  </div>
}

export function Home({ state, today, openPlan, openShopping, openStock, order, reviewDemo=false }: Pick<ScreenProps, 'state' | 'today'> & {
  openPlan: (meal?: Meal, target?: 'recipe-instructions' | 'meal-record' | 'daily-plan', day?:string) => void
  openShopping: (endingDate?:string) => void
  openStock: (target?: 'stock-expiry' | 'stock-expiry-upcoming') => void
  order?: HomeSection[]
  reviewDemo?:boolean
}) {
  const todayMeals = meals.map((meal) => getSlot(state, today, meal))
    .filter((slot) => portions(state, slot).total || portions(state, slot).reserve || Object.keys(slot.people).length)
  const tomorrow=addDays(today,1),tomorrowDinner=getSlot(state,tomorrow,'dinner'),tomorrowPortions=portions(state,tomorrowDinner)
  const tomorrowName=tomorrowPortions.total||tomorrowPortions.reserve?plannedRecipe(state,tomorrowDinner)?.name??(tomorrowPortions.total?'未選択':'未確定のみ'):'自宅分なし'
  // Explicit attendance with only off/away members still means no portions at home; reserve is kept separate.
  const sections={
    hero:<section key="hero" className="hero home-hero">
      <p className="date-caption">{formatDay(today, true)}</p>
      <h1>今日の食卓</h1>
      <div className="home-actions">
        <button type="button" className="primary" onClick={() => openPlan('dinner')}>夕食の献立を開く <span aria-hidden="true">→</span></button>
        <button type="button" onClick={()=>openShopping()}>今週の買い物</button>
        <button type="button" onClick={() => openStock()}>在庫を確認</button>
      </div>
    </section>,
    meals:<section key="meals" className="panel home-meals">
      <h2>今日の食事予定</h2>
      {todayMeals.length === 0 && <p className="muted">今日の食事予定はありません。</p>}
      <ul className="clean-list">{todayMeals.map((slot) => {
        const { total, reserve } = portions(state, slot)
        const recipe = plannedRecipe(state,slot)
        const target = slot.preparation ? 'meal-record' : recipe ? 'recipe-instructions' : 'daily-plan'
        return <li key={slot.meal} className="summary-row">
          <div>
            <strong>{mealLabels[slot.meal]}</strong>
            <p>{recipe?.name ?? (total ? '料理は未選択' : '自宅分なし')}</p>
            <p className="muted">{total} 人前{reserve > 0 && ` ＋予備 ${reserve}`}{slot.preparation ? ' ／ 調理済み' : ''}</p>
          </div>
          <button type="button" onClick={() => openPlan(slot.meal,target)} aria-label={mealLabels[slot.meal] + 'の予定を開く'}>
            {slot.preparation ? '食事記録へ' : recipe ? '材料・作り方へ' : '予定を開く'}
          </button>
        </li>
      })}</ul>
      <button type="button" className="plan-glance-row" aria-label="明日の夕食の予定を開く" onClick={()=>openPlan('dinner','daily-plan',tomorrow)}><span>明日の夕食</span><strong>{tomorrowName}</strong></button>
    </section>,
    reminders:<HomeReminders key="reminders" state={state} today={today} openPlan={openPlan} openShopping={openShopping} openStock={openStock} />,
    notifications:<section key="notifications" className="panel home-notifications" aria-label="通知の設定">{reviewDemo?<p>通知設定はデモでは無効です。</p>:<CalendarReminders/>}</section>,
  }
  return <>{normalizeOrder(order,Object.keys(homeSections) as HomeSection[]).map(key=>sections[key])}{reviewDemo&&<ReviewAIConsult state={state} today={today}/>}</>
}

function MainRecipePicker({slot,recipe,candidates,reasons,total,choose}:{slot:Slot;recipe:Recipe|null|undefined;candidates:Recipe[];reasons:string[];total:number;choose:(id:string|null)=>boolean}){
 const [query,setQuery]=useState('')
 const filtered=candidates.filter(item=>item.id===slot.recipeId||recipeNameMatches(item,query))
 const currentOutside=recipe&&!filtered.some(item=>item.id===recipe.id)
 return <><p className="muted">現在の主菜：{recipe?.name??'未選択'}</p><label>主菜・一皿料理<select value={slot.recipeId??''} onChange={event=>{if(!choose(event.currentTarget.value||null))event.currentTarget.value=slot.recipeId??''}} disabled={slot.fixed||!total}><option value="">料理を選ぶ</option>{currentOutside&&<option value={recipe.id}>{recipe.name}{reasons.length?'（条件外）':'（外部レシピ）'}</option>}{filtered.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
 <details><summary>主菜の候補を名前で絞り込む（全{candidates.length}件）</summary><label>主菜の名前<input type="search" value={query} onChange={event=>setQuery(event.currentTarget.value)} placeholder="料理名・別名"/></label><p className="muted">一致する候補 {candidates.filter(item=>recipeNameMatches(item,query)).length}件。選択済みの料理は検索で消えません。</p>{query&&<button type="button" onClick={()=>setQuery('')}>主菜の検索を解除</button>}</details></>
}

export function Plan({ state, commit, today, week, cloudMember, date, meal, showWeekControls, selectSlot, openShopping, onRecipeDraftChange, onRecipeReferenceDraftChange, onExternalPlanDraftChange, onCookingDraftChange, reviewDemo=false }: ScreenProps & {
  reviewDemo?:boolean
  date: string
  meal: Meal
  selectSlot: (date: string, meal: Meal) => boolean
  openShopping: () => void
  showWeekControls: boolean
  onRecipeDraftChange: (dirty: boolean) => void
  onRecipeReferenceDraftChange: (dirty: boolean) => void
  onExternalPlanDraftChange: (dirty: boolean) => void
  onCookingDraftChange: (dirty: boolean) => void
}) {
  const slot = getSlot(state, date, meal)
  // Shared clients must not write the new record shape until their rollout is verified.
  const partialEnabled=reviewDemo||!cloudMember
  const partialStock=partialEnabled?cookingStockPreview(state,slot,today):null
  const recipe = resolveSlotRecipe(slot)
  const candidates = availableRecipes(state, slot)
  const menu = recipe && combineMenu(recipe, slot.componentIds)
  const { total, reserve, late, people } = portions(state, slot)
  const reasons = recipe && !slot.preparation ? constraints(state, slot, recipe) : []
  const members = slot.preparation ? state.members.filter((member) => slot.preparation?.people[member.id]) : membersOn(state, date)
  const slotLabel = mealLabels[meal]
  const suggestionHistory=useRef<{key:string;last:string;seen:string[]}|null>(null)
  const suggestionKey=JSON.stringify([date,meal,slot.componentIds??[],cloudMember??null])

  function changePlan(edit: (previous: Slot, latest: State) => Slot) {
    return commit((latest) => {
      const previous = getSlot(latest, date, meal)
      if (date < today) throw new Error('過去の予定は変更できません。')
      if (previous.preparation) throw new Error('調理を取り消してから予定を変更してください。')
      const updated = edit(previous, latest)
      if(updated.externalPlan&&updated.externalPlan.id!==updated.recipeId)delete updated.externalPlan
      if (updated.guests !== previous.guests || updated.recipeId !== previous.recipeId ||
          (updated.componentIds ?? []).join() !== (previous.componentIds ?? []).join()) updated.guestsApprovedFor = undefined
      return { state: saveSlot(latest, updated) }
    })
  }

  async function suggestAnother(){
    let accepted: {key:string;last:string;seen:string[]}|null=null
    const saved=await changePlan((previous,latest)=>{
      if(previous.fixed)throw Error('固定された献立です。')
      if(previous.recipeId!==slot.recipeId||(previous.componentIds??[]).join()!==(slot.componentIds??[]).join())throw Error('献立が変更されました。再提案してください。')
      const history=suggestionHistory.current
      const seen=history?.key===suggestionKey&&history.last===previous.recipeId?[...history.seen]:[]
      if(previous.recipeId&&!seen.includes(previous.recipeId))seen.push(previous.recipeId)
      const alternate=propose(latest,previous,Boolean(previous.recipeId),today,seen)
      if(!alternate)throw Error('食事区分・器具・時間・食材の条件に合う別の料理がありません。')
      const nextSeen=seen.includes(alternate.id)?[...(previous.recipeId?[previous.recipeId]:[]),alternate.id]:[...seen,alternate.id]
      accepted={key:suggestionKey,last:alternate.id,seen:nextSeen}
      return {...previous,recipeId:alternate.id}
    })
    if(saved&&accepted)suggestionHistory.current=accepted
  }

  function choose(id: string | null) {
    const clearing = id === null
    const currentMenu = clearing ? JSON.stringify([slot.recipeId, slot.componentIds ?? [], slot.externalPlan ?? null]) : null
    if (clearing && slot.componentIds?.length &&
        !window.confirm('主菜を外すと、登録済みの副菜・汁物・主食も外れます。この食事の料理をすべて外しますか？')) return false
    suggestionHistory.current=null
    void changePlan((previous, latest) => {
      if (previous.fixed) throw new Error('固定を解除してから料理を変更してください。')
      if(clearing && JSON.stringify([previous.recipeId, previous.componentIds ?? [], previous.externalPlan ?? null]) !== currentMenu) {
        throw new Error('献立が更新されました。内容を確認してから料理を外してください。')
      }
      if (id && !availableRecipes(latest, previous).some((recipe) => recipe.id === id)) {
        throw new Error('この料理は現在の食事条件に合いません。')
      }
      return { ...previous, recipeId: id, componentIds: id ? previous.componentIds : [] }
    })
    return true
  }

  function changeComponent(category: typeof componentCategories[number], selected: string) {
    void changePlan((previous, latest) => {
      const primary = resolveSlotRecipe(previous)
      if (!primary || previous.fixed) throw new Error('主菜を選ぶか、献立の固定を解除してください。')
      const componentIds = (previous.componentIds ?? []).filter((id) => findRecipe(id)?.category !== category)
      if (selected) {
        const dish = findRecipe(selected)
        if (dish?.category !== category) throw new Error('料理区分が一致しません。')
        componentIds.push(selected)
      }
      const updated = { ...previous, componentIds }
      if (selected && constraints(latest, updated, primary).length) {
        throw new Error('組み合わせが現在の食事条件を満たしません。')
      }
      return updated
    })
  }

  return <>
    <header className="screen-title"><h1>献立</h1></header>
    <section className="panel plan-glance" aria-label="今日と明日の献立">
      <h2>今日と明日の夕食</h2>
      {[today,addDays(today,1)].map((day,index)=>{
        const item=getSlot(state,day,'dinner'),p=portions(state,item),label=index===0?'今日':'明日'
        return <button type="button" className="plan-glance-row" key={day} onClick={()=>{if(selectSlot(day,'dinner'))document.getElementById('daily-plan')?.focus()}} aria-label={label+'の夕食を開く'}><span>{label} {formatDay(day)}</span><strong>{p.total||p.reserve?plannedRecipe(state,item)?.name??(p.total?'未選択':'未確定のみ'):'自宅分なし'}</strong></button>
      })}
    </section>
    <section className="panel">
      {showWeekControls && <WeekNavigation week={week} shiftWeek={delta=>selectSlot(addDays(date,delta),meal)} />}
      {showWeekControls&&date!==today&&<button type="button" onClick={()=>selectSlot(today,meal)}>今日に戻る</button>}
      <div className="day-picker" role="group" aria-label="献立の日付">
        {weekDates(week).map((day) => <button key={day} type="button" onClick={() => selectSlot(day,meal)}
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
                if(selectSlot(day,item.meal))document.getElementById('daily-plan')?.focus()
              }}>{mealLabels[item.meal]} · {dish?.name ?? (portions(state, item).total ? '未選択' : '未確定のみ')}</button>
            })}</div> : <p className="muted">自宅分なし</p>}
          </li>
        })}</ul>
      </details>
    </section>
    <section className="panel" id="daily-plan" tabIndex={-1} aria-label="選択した日の献立">
      <div className="segmented" role="group" aria-label="食事区分">
        {meals.map((item) => <button key={item} type="button" onClick={() => selectSlot(date,item)}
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
            {slot.people[member.id] && <button className="template-reset" type="button" onClick={() =>
              void changePlan((previous) => {
                const people = { ...previous.people }
                delete people[member.id]
                return { ...previous, people }
              })}>{member.name}を通常予定に戻す</button>}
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
        <MainRecipePicker key={date+':'+meal} slot={slot} recipe={recipe} candidates={candidates} reasons={reasons} total={total} choose={choose}/>
        {recipe && total > 0 && <div className="stacked-form">
          {componentCategories.map((category) => {
            const selected = slot.componentIds?.find((id) => findRecipe(id)?.category === category)
            const options = recipes.filter((dish) => dish.category === category && dish.meals.includes(meal))
            return <label key={category}>{categoryLabels[category]}
              <select value={selected ?? ''} disabled={slot.fixed} onChange={(event) => changeComponent(category, event.currentTarget.value)}>
                <option value="">追加しない</option>
                {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
          })}
        </div>}
        <div className="button-row">
          <button type="button" disabled={!total || slot.fixed} onClick={()=>void suggestAnother()}>{recipe ? '別の料理を提案' : '料理を提案'}</button>
          <button type="button" disabled={!total || slot.fixed} onClick={()=>{
            const currentMenu=JSON.stringify([slot.recipeId,slot.componentIds??[],slot.externalPlan??null])
            if((slot.recipeId||slot.componentIds?.length)&&!window.confirm('現在の料理・副菜・主食などを置き換えます。続けますか？'))return
            void changePlan((previous,latest)=>{
              if(JSON.stringify([previous.recipeId,previous.componentIds??[],previous.externalPlan??null])!==currentMenu)throw new Error('別の端末で献立が変更されました。内容を確認してから再提案してください。')
              const next=proposeMenu(latest,previous,today)
              if(!next)throw new Error('現在の条件に合う献立の組み合わせがありません。')
              return next
            })
          }}>1食の組み合わせを提案</button>
          <button type="button" disabled={!recipe} aria-pressed={slot.fixed}
            onClick={() => void changePlan((previous) => ({ ...previous, fixed: !previous.fixed && !!previous.recipeId }))}>
            {slot.fixed ? '固定を解除' : '料理を固定'}
          </button>
        </div>
        <p className="muted">1食の組み合わせを提案すると、現在の料理と副菜・主食などをまとめて置き換えます。一皿料理や条件に合う副菜がない場合は、品数が少なくなります。</p>
        {!slot.fixed&&!slot.guests&&total>0&&<StockFinder key={'stock:'+date+meal} state={state} slot={slot} today={today} choose={(id,required,onlyStock,allowAlternatives,preferTimed,criteria,name)=>{
          const confirmedMenu=JSON.stringify([slot.recipeId,slot.componentIds??[],slot.externalPlan??null])
          void changePlan((previous,latest)=>{
            if(JSON.stringify([previous.recipeId,previous.componentIds??[],previous.externalPlan??null])!==confirmedMenu)throw Error('献立が更新されました。内容を確認してから候補を選び直してください。')
            if(!stockRecipeCandidates(latest,previous,today,required,onlyStock,false,allowAlternatives,preferTimed).some(row=>row.recipe.id===id&&recipeNameMatches(row.recipe,name??'')&&(!criteria||queryMatches(row.recipe,criteria))))throw Error('在庫または献立の条件が変わりました。候補を確認してください。')
            return {...previous,recipeId:id,componentIds:[]}
          })
        }}/>}
        {!slot.fixed&&!slot.guests&&total>0&&<ExternalPlanPicker key={'external:'+date+meal} state={state} meal={meal} onDraftChange={onExternalPlanDraftChange} apply={(snapshot)=>{
          const confirmedMenu=JSON.stringify([slot.recipeId,slot.componentIds??[],slot.externalPlan??null])
          return changePlan((previous,latest)=>{
            if(JSON.stringify([previous.recipeId,previous.componentIds??[],previous.externalPlan??null])!==confirmedMenu)throw Error('献立が更新されました。内容を確認してから外部レシピを選び直してください。')
            if(previous.fixed||previous.guests)throw Error('献立の固定・来客設定を確認してください。')
            if(JSON.stringify(latest.externalRecipeDrafts?.find(d=>d.id===snapshot.draft.id))!==JSON.stringify(snapshot.draft))throw Error('材料メモが変更されました。再確認してください。')
            const updated={...previous,recipeId:snapshot.id,externalPlan:snapshot,componentIds:[]}
            const primary=resolveSlotRecipe(updated)
            if(!primary||constraints(latest,updated,primary).length)throw Error('アレルギー・除外食材・人数・時間・器具の条件を確認してください。')
            return updated
          })
        }}/>}
        {total > 0 && !candidates.length && <p className="notice">食事区分・器具・時間・食材の条件に合うサンプルがありません。</p>}
        {reasons.length > 0 && <p className="notice" role="status">{reasons.join('。')}。この料理は買い物と栄養の集計から外れます。</p>}
      </>}
      {recipe && menu && <article className="recipe">
        <h3>{recipe.name}</h3>
        <p>{recipe.description}</p>
        <p className="muted">調理時間の目安 合計{menu.minutes}分 ／ {menu.tools.join('・') || '加熱器具なし'}</p>
        {!slot.preparation && state.settings.adaptiveCookingTime && (()=>{const estimate=estimatedCookingTime(menu,slot,total,cookingTimeEvidence(state,today),true);return estimate.count>=3?<p className="muted">実績からの推定：{estimate.minutes}分（同じ条件の記録 {estimate.count}件）</p>:null})()}
        <details id="recipe-instructions">
          <summary>材料と作り方</summary>
          {menuParts(recipe, slot.componentIds).map((dish) => <RecipeInstructions key={dish.id} dish={dish} servings={total || 1} />)}
          <ul>{safetyNotes(menu).map((note) => <li key={note}>{note}</li>)}</ul>
          {slot.externalPlan&&<p><a href={slot.externalPlan.draft.url} target="_blank" rel="noreferrer noopener">外部レシピの参照先を開く</a>（登録時の分量を保存しています）</p>}
          <p className="muted">{slot.externalPlan?'主菜の材料：確認済みの登録値。追加料理：MealLife独自レシピ。':'出典 MealLife独自レシピ。'}<a href={foodSafetyReference} target="_blank" rel="noreferrer">家庭の食中毒予防（厚生労働省）</a></p>
        </details>
        {!slot.fixed && !slot.preparation && !slot.guests && date>=today && !reasons.length && members.filter(member=>(!cloudMember||member.id===cloudMember)&&people[member.id]).map(member=><section key={member.id}>
          <h4>{member.name}の分量</h4>
          <PortionSuggestion key={date+meal+recipe.id+(slot.componentIds??[]).join(',')+member.id} menu={menu} servings={people[member.id]!} state={state} slot={slot} member={member} today={today} apply={target=>void changePlan((previous,latest)=>{
            if(previous.fixed||previous.guests||previous.recipeId!==slot.recipeId||(previous.componentIds??[]).join()!==(slot.componentIds??[]).join())throw Error('献立が変更されました。再試算してください。')
            const own=latest.members.find(m=>m.id===member.id)
            const primary=resolveSlotRecipe(previous)
            if(!own||!primary||(cloudMember&&own.id!==cloudMember)||!portions(latest,previous).people[own.id])throw Error('食事予定が変更されました。')
            const attendance=getAttendance(previous,own)
            if(attendance.servings!==people[member.id])throw Error('分量が変更されました。')
            const result=portionSuggestion(combineMenu(primary,previous.componentIds),target)
            if(!result||result.limited)throw Error('分量を再試算してください。')
            const bounds=personalMealOptions(latest,previous,combineMenu(primary,previous.componentIds),own,today,target,result.servings)?.portionLimits
            if(!bounds||bounds.exceeded.length||bounds.incomplete)throw Error('栄養目標または同日の食事が変更されました。分量を再確認してください。')
            const updated={...previous,people:{...previous.people,[own.id]:{...attendance,servings:result.servings}}}
            if(constraints(latest,updated,primary).length)throw Error('食事の条件を満たしません。')
            return updated
          })}/>
        </section>)}
        {slot.guests > 0 && !slot.preparation && date >= today && !reasons.length &&
          <label className="check"><input type="checkbox" checked={slot.guestsApprovedFor === recipe.id}
            onChange={(event) => {
              const checked = event.currentTarget.checked
              void changePlan((previous) => {
                if (previous.recipeId !== recipe.id || previous.guests !== slot.guests ||
                    (previous.componentIds ?? []).join() !== (slot.componentIds ?? []).join()) {
                  throw new Error('来客の人数または料理が変わりました。')
                }
                return { ...previous, guestsApprovedFor: checked ? recipe.id : undefined }
              })
            }} />来客全員に食事制限を確認し、この料理の材料・調理条件を確認した</label>}
        {!slot.preparation && date === today && !reasons.length && (!slot.guests || slot.guestsApprovedFor === recipe.id) && <CookingCompletion key={date+meal+recipe.id+(slot.componentIds??[]).join(',')+total}
          reviewDemo={reviewDemo} shared={Boolean(cloudMember)} partial={partialStock?.shortages.length?{token:partialStock.token,shortages:partialStock.shortages,deductions:partialStock.deductions.map(use=>foods[use.foodId].name+' '+use.grams+' g')}:undefined}
          onDraftChange={onCookingDraftChange} onComplete={async (minutes,confirmedPartial) => {
            let validationIssue = '', saveFailure = ''
            const saved = await commit((latest) => {
              validationIssue = ''
              const current = getSlot(latest, date, meal)
              if (current.preparation) return { state: latest, message: 'この食事はすでに調理済みです。在庫は変更していません。' }
              try {
                return {
                  state: finishCooking(latest, current, recipe.id, total, today, crypto.randomUUID(), new Date().toISOString(), people, slot.componentIds, minutes,partialEnabled?confirmedPartial:undefined),
                  message: confirmedPartial&&partialEnabled?'調理済みとして記録しました。未登録・不足分は減らしていません。':'調理済みとして記録しました。',
                }
              } catch (error) {
                if (error instanceof Error) validationIssue = error.message
                throw error
              }
            }, undefined, message => { saveFailure = message })
            return saved ? '' : validationIssue || ('調理完了の保存を確認できませんでした。入力した調理時間は保持しています。同期状態を確認して再試行してください。'+(saveFailure?' '+saveFailure:''))
          }}/>}
        {slot.preparation && (() => {
          const preparation = slot.preparation
          return <>
            <p id="meal-record" tabIndex={-1}><strong>調理済み</strong>{preparation.actualMinutes!==undefined&&` ／ 実際の調理時間 ${preparation.actualMinutes}分`}</p>
            {(reviewDemo||preparation.untrackedGrams)&&<p className="muted">減らした登録済み在庫：{preparation.uses.length?preparation.uses.map(use=>{const lot=state.lots.find(l=>l.id===use.lotId);return (lot?foods[lot.foodId].name:'食材')+' '+use.grams+' g'}).join('、'):'なし（在庫を変更していません）'}</p>}
            {preparation.untrackedGrams&&<p className="muted">未登録・不足分（在庫からは減らしていません）：{foodIds().flatMap(food=>preparation.untrackedGrams?.[food]?[foods[food].name+' '+preparation.untrackedGrams[food]+' g']:[]).join('、')}</p>}
            {cloudMember && !preparation.locked && <div className="button-row">
              <button type="button" onClick={() => {
                if (!window.confirm('調理を確定すると在庫の自動取消ができなくなります。続けますか？')) return
                void commit((latest) => {
                  const current = getSlot(latest, date, meal)
                  if (current.preparation?.id !== preparation.id) throw new Error('調理記録が更新されています。')
                  return { state: saveSlot(latest, { ...current, preparation: { ...current.preparation, locked: true } }),
                    message: '共有の調理記録を確定しました。' }
                })
              }}>調理を確定</button>
            </div>}
            {(!cloudMember || preparation.locked) && <fieldset className="choices">
              <legend>{cloudMember ? '自分の食事記録' : '食べた人が食事を記録'}</legend>
              {members.filter((member) => preparation.people[member.id] && (!cloudMember || member.id === cloudMember)).map((member) =>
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
            </fieldset>}
            <p className="muted">{preparation.locked ? '共有の調理記録は確定済みです。在庫量は冷蔵庫から補正できます。' :
              '調理を誤って記録し、使用分が手元にある場合に取り消せます。'}</p>
            <button type="button" disabled={preparation.locked} onClick={() => void commit((latest) => {
              const current = getSlot(latest, date, meal)
              return current.preparation
                ? {
                    state: undoCooking(latest, current, preparation.id),
                    message: '調理を取り消し、使用分を在庫へ戻しました。',
                  }
                : { state: latest, message: 'この調理はすでに取り消されています。在庫は変更していません。' }
            })}>調理を取り消す</button>
          </>
        })()}
        {!slot.externalPlan&&<><label className="check"><input type="checkbox" checked={state.recipePreferences?.[recipe.id]?.favorite ?? false}
          onChange={(event) => {
            const favorite = event.currentTarget.checked
            void commit((latest) => ({ state: { ...latest, recipePreferences: {
              ...latest.recipePreferences, [recipe.id]: { favorite, rating: latest.recipePreferences?.[recipe.id]?.rating ?? null },
            } } }))
          }} />お気に入り</label>
        <label className="compact-label">評価
          <select aria-label="料理の評価" value={state.recipePreferences?.[recipe.id]?.rating ?? ''}
            onChange={(event) => {
              const rating = Number(event.currentTarget.value) || null
              void commit((latest) => ({ state: { ...latest, recipePreferences: {
                ...latest.recipePreferences, [recipe.id]: { favorite: latest.recipePreferences?.[recipe.id]?.favorite ?? false, rating },
              } } }))
            }}>
            <option value="">未評価</option>
            {[1, 2, 3, 4, 5].map((score) => <option key={score}>{score}</option>)}
          </select>
        </label>
        </>}
      </article>}
      {shoppingList(state, week, today).length > 0 && <button type="button" onClick={openShopping}>この週の不足食材を買い物で確認</button>}
    </section>
    <section className="panel" aria-label="週間献立の提案">
      <h2>週間献立の提案</h2>
      <button type="button" className="primary fill-week" onClick={() => void commit((latest) => {
        const result = fillWeek(latest, week, today)
        return { state: result.state, message: result.filled || result.missing
          ? `${result.filled} 食に料理を提案しました。候補なし ${result.missing} 食。`
          : '今日以降に提案が必要な空き枠はありません。' }
      })}>週の空き枠を提案</button>
      <UseUpPlanner state={state} today={today} commit={commit}/>
      <p className="muted">本人の外食・間食を含めた当日の記録と予定を足し、分かる範囲で設定上限を超える候補を除きます。外食記録のある当日はエネルギー・PFCの目標も考慮します。不明な栄養量は不足と断定しません。候補なしの場合も食事を抜く指示ではありません。設定値や食事制約を確認して手動で選択してください。週の栄養目標、在庫の期限・余り、概算価格、好み、時間、重複を見ながら料理を組み合わせます。</p>
    </section>
    <ExternalRecipeDrafts state={state} commit={commit} onDraftChange={onRecipeDraftChange}/>
    {!cloudMember && <RecipeLibrary state={state} commit={commit} onDraftChange={onRecipeReferenceDraftChange} />}
  </>
}

function RecipeInstructions({ dish, servings }: { dish: Recipe; servings: number }) {
  const amounts = recipeAmounts(dish.grams, servings)
  return <section>
    <h4>{dish.name}</h4>
    <p>可食部の重量（{servings} 人前）</p>
    <ul>{foodIds().filter((food) => amounts[food]).map((food) =>
      <li key={food}>{foods[food].name} {amounts[food]} g</li>)}</ul>
    <p className="muted">手順中の水分量は1人分です。人数に合わせて調整してください。</p>
    <ol>{dish.steps.map((step) => <li key={step}>{step}</li>)}</ol>
  </section>
}
