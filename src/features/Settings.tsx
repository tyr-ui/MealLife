import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { allergens, foodIds, foods, tools, type FoodId } from '../domain/catalog'
import { defaultState, memberIds, newMember, stateSchema, toggleAllergen } from '../domain/state'
import { exportBackup, loadBackup } from '../import/backup'
import { cookingTimeEvidence } from '../planner/cookingTime'
import { preferenceEvidence } from '../planner/adaptivePreference'
import { scoreKeys, scoreWeights } from '../planner/score'
import { MealPreferences } from './MealPreferences'
import { PreferenceEvaluation } from './PreferenceEvaluation'
import { WeeklyLearningComparison } from './WeeklyLearningComparison'
import { WeightReview } from './WeightReview'
import { StorageCapacity } from './StorageCapacity'
import { HistoryPartitionReview } from './HistoryPartitionReview'
import type { storageCapacity } from '../data/storageCapacity'
import type { ScreenProps } from './context'

function hasHouseholdDraft(form: HTMLFormElement) {
  return Array.from(form.elements).some(control => {
    if (control.matches(':disabled')) return false
    if (control instanceof HTMLInputElement) {
      if (control.type === 'checkbox') return control.checked !== control.defaultChecked
      return control.validity.badInput || control.value !== control.defaultValue
    }
    if (control instanceof HTMLSelectElement) {
      const initialOption = Array.from(control.options).find(option => option.defaultSelected) ?? control.options[0]
      return control.value !== initialOption?.value
    }
    return false
  })
}

export function Settings({ state, today, commit, revision, cloudMember, capacity,dailyCutoff,archiveTrial,onHouseholdDraftChange,onMealPreferencesDraftChange }: ScreenProps & { onHouseholdDraftChange: (dirty: boolean) => void; onMealPreferencesDraftChange: (dirty: boolean) => void; revision: number; capacity: ReturnType<typeof storageCapacity>; dailyCutoff?:string; archiveTrial?:boolean }) {
  const [issue, setIssue] = useState('')
  const [backupIssue, setBackupIssue] = useState('')
  const [backupCheck, setBackupCheck] = useState('')
  const [checkingBackup, setCheckingBackup] = useState(false)
  const [reviewOpened, setReviewOpened] = useState(false)
  const [readingRestore, setReadingRestore] = useState(false)
  const restoreRequest = useRef(0)
  useLayoutEffect(() => () => { restoreRequest.current += 1 }, [])
  const evidence = preferenceEvidence(state, today)
  const activeCount = state.members.filter((member) => member.active).length
  const latestForm = {
    key: JSON.stringify([state.settings, state.members.map(({ id, name, active }) => [id, name, active])]),
    settings: state.settings,
    activeMembers: state.members.filter(member => member.active),
  }
  const [draftBase, setDraftBase] = useState<typeof latestForm | null>(null)
  const visibleForm = draftBase ?? latestForm
  const changedElsewhere = draftBase !== null && draftBase.key !== latestForm.key
  useLayoutEffect(() => () => onHouseholdDraftChange(false), [onHouseholdDraftChange])

  function clearHouseholdDraft() {
    setDraftBase(null)
    onHouseholdDraftChange(false)
  }

  function checkHouseholdDraft(form: HTMLFormElement) {
    if (hasHouseholdDraft(form)) {
      setDraftBase(previous => previous ?? latestForm)
      onHouseholdDraftChange(true)
    } else clearHouseholdDraft()
  }

  function loadLatestHouseholdSettings() {
    if (!window.confirm('入力中の世帯設定を破棄して最新の設定を読み込みますか？')) return
    setIssue('')
    clearHouseholdDraft()
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (changedElsewhere) return
    setIssue('')
    const element = event.currentTarget
    const form = new FormData(element)
    const count = cloudMember ? 2 : Number(form.get('count'))
    const updatedMembers = memberIds.flatMap((id, index) => {
      const previous = state.members.find((member) => member.id === id)
      if (!previous && index >= count) return []
      const member = previous ?? newMember(id, index)
      return [{ ...member, name: String(form.get(id) ?? member.name), active: index < count }]
    })
    const ids = updatedMembers.filter((member) => member.active).map(({ id }) => id)
    const prior = state.settings.roster ?? [{
      from: '0001-01-01',
      people: state.members.filter((member) => member.active).map(({ id }) => id),
    }]
    const roster = count === activeCount ? state.settings.roster : [
      ...prior.filter((entry) => entry.from < today), { from: today, people: ids },
    ]
    const options = {
      adaptivePreference: form.has('adaptivePreference'),
      adaptiveCookingTime: form.has('adaptiveCookingTime'),
      plannerWeights: Object.fromEntries(scoreKeys.flatMap((key) => form.get('weight-' + key) ? [[key, Number(form.get('weight-' + key))]] : [])),
      roster,
      weekdayMinutes: Number(form.get('weekday')),
      weekendMinutes: Number(form.get('weekend')),
      tools: tools.filter((tool) => form.has(tool)),
      estimatedPrices: Object.fromEntries(foodIds().flatMap((food) => form.get('price-' + food) ? [[food, Number(form.get('price-' + food))]] : [])),
      packs: Object.fromEntries(foodIds().flatMap((food) => form.get('pack-' + food) ? [[food, Number(form.get('pack-' + food))]] : [])),
    }
    const parsed = stateSchema.safeParse({ ...state, members: updatedMembers, settings: options })
    if (!parsed.success) {
      setIssue('名前は1〜24文字、人数・時間・パック量は表示の範囲で入力してください。')
      return
    }
    if (await commit(() => ({ state: parsed.data }), revision)) {
      if (element.isConnected) element.reset()
      clearHouseholdDraft()
    }
  }

  function setFood(id: string, food: FoodId, excluded: boolean) {
    void commit((latest) => ({
      state: { ...latest, members: latest.members.map((member) => member.id !== id ? member : ({
        ...member,
        excludedFoods: [...member.excludedFoods.filter((item) => item !== food), ...(excluded ? [food] : [])],
      })) },
    }))
  }

  return <>
    <header className="screen-title"><h1>設定</h1><p>世帯の食卓と端末内データ</p></header>
    <section className="panel">
      <h2>世帯と調理</h2>
      <form className="stacked-form" key={visibleForm.key}
        onChange={(event) => checkHouseholdDraft(event.currentTarget)}
        onSubmit={(event) => void saveSettings(event)}>
        {changedElsewhere && <div role="alert" className="notice">
          <p>別の画面で世帯設定が更新されました。入力は残っていますが、このままでは保存できません。</p>
          <button type="button" onClick={loadLatestHouseholdSettings}>最新の世帯設定を読み込む</button>
        </div>}
        <label>人数<select name="count" disabled={Boolean(cloudMember)} defaultValue={visibleForm.activeMembers.length}>{memberIds.map((id, index) => <option key={id}>{index + 1}</option>)}</select></label>
        {visibleForm.activeMembers.map((member, index) =>
          <label key={member.id}>メンバー{index + 1}の表示名<input name={member.id} required maxLength={24} disabled={Boolean(cloudMember && cloudMember !== member.id)} defaultValue={member.name} /></label>)}
        <div className="two-columns">
          <label>平日（分）<input type="number" name="weekday" min="1" max="240" required defaultValue={visibleForm.settings.weekdayMinutes} /></label>
          <label>休日（分）<input type="number" name="weekend" min="1" max="240" required defaultValue={visibleForm.settings.weekendMinutes} /></label>
        </div>
        <fieldset className="choices"><legend>使える器具</legend>
          {tools.map((tool) => <label key={tool}><input type="checkbox" name={tool} defaultChecked={visibleForm.settings.tools.includes(tool)} />{tool}</label>)}
        </fieldset>
        <details>
          <summary>購入パック量を変更</summary>
          <p className="muted">可食部のgで入力すると、購入単位に反映されます。</p>
          <div className="two-columns">{foodIds().map((food) => <label key={food}>{foods[food].name}（g）
            <input type="number" name={'pack-' + food} min="1" max="1000000" step="1" placeholder={String(foods[food].pack)}
              defaultValue={visibleForm.settings.packs[food]} />
          </label>)}</div>
        </details>
        <details>
          <summary>献立提案で重視する項目</summary>
          <label><input type="checkbox" name="adaptivePreference" defaultChecked={visibleForm.settings.adaptivePreference ?? false} />調理履歴と料理評価から未評価の料理の好みを推定する（世帯共通）</label>
          <p className="muted">過去56日間の調理済み料理 {evidence.preparedCount}件、評価済み料理 {evidence.rated.length}種類。3種類以上の評価があり、共通食材のある評価済み料理が2種類以上の場合のみ推定します。明示的な評価・お気に入りを優先し、栄養上限や食事制約は変更しません。</p>
          <label><input type="checkbox" name="adaptiveCookingTime" defaultChecked={visibleForm.settings.adaptiveCookingTime ?? false} />実際の調理時間から候補の順位を補正する（世帯共通）</label>
          <p className="muted">過去56日間の対象記録：{cookingTimeEvidence(state,today).count}件。同じ料理・組み合わせ・人前で3件以上の記録がある場合のみ補正します。設定済みの時間上限は変更しません。</p>
          <p className="muted">0〜100の重みを指定します。空欄は初期値です。アレルギー・器具・時間上限の条件は常に適用します。</p>
          <div className="two-columns">{scoreKeys.map((key, index) => <label key={key}>
            {['栄養', '価格', '好み', '在庫・期限', '調理時間', '多様性'][index]}
            <input type="number" name={'weight-' + key} min="0" max="100" step="1" placeholder={String(scoreWeights[key])} defaultValue={visibleForm.settings.plannerWeights?.[key]} />
          </label>)}</div>
        </details>
        <details>
          <summary>献立用の概算価格を入力</summary>
          <p className="muted">可食部100 g当たりの税込円。比較できない候補があるときは価格による順位付けを行いません。</p>
          <div className="two-columns">{foodIds().map((food) => <label key={food}>{foods[food].name}（円/100 g）
            <input type="number" name={'price-' + food} min="0" max="1000000" step="1" defaultValue={visibleForm.settings.estimatedPrices?.[food]} />
          </label>)}</div>
        </details>
        {issue && <p role="alert">{issue}</p>}
        <button type="submit" className="primary" disabled={changedElsewhere}>世帯設定を保存</button>
      </form>
    </section>
    <section className="panel"><details onToggle={event=>{if(event.currentTarget.open)setReviewOpened(true)}}><summary>献立提案の自己改善の検証（詳細設定）</summary>{reviewOpened&&<><PreferenceEvaluation state={state} today={today}/><WeeklyLearningComparison state={state} today={today}/><WeightReview state={state} today={today} commit={commit}/></>}</details></section>
    <MealPreferences state={state} today={today} commit={commit} cloudMember={cloudMember} onDraftChange={onMealPreferencesDraftChange} />
    <section className="panel">
      <h2>料理から除外する食材</h2>
      <p className="muted">サンプルの材料名に基づいて候補を絞ります。市販品の原材料表示、製造時の混入、来客の条件は確認してください。{cloudMember ? 'ここで選択した食事制約は世帯の相手に共有されます。' : 'この端末を使える人は設定を閲覧できます。'}</p>
      {state.members.filter((member) => member.active && (!cloudMember || member.id === cloudMember)).map((member) =>
        <details key={member.id}><summary>{member.name}の除外設定</summary>
          <fieldset className="choices">
            <legend>アレルゲンの候補</legend>
            {allergens.map((allergen) => <label key={allergen}>
              <input type="checkbox" checked={member.allergens.includes(allergen)}
                onChange={() => void commit((latest) => ({
                  state: { ...latest, members: latest.members.map((item) => item.id === member.id ?
                    { ...item, allergens: toggleAllergen(item.allergens, allergen) } : item) },
                }))} />{allergen}
            </label>)}
          </fieldset>
          <fieldset className="choices"><legend>個別の食材</legend>
            {foodIds().map((food) => <label key={food}><input type="checkbox" checked={member.excludedFoods.includes(food)}
              onChange={(event) => setFood(member.id, food, event.currentTarget.checked)} />{foods[food].name}</label>)}
          </fieldset>
        </details>)}
    </section>
    <section className="panel">
      <h2>バックアップ</h2>
      <StorageCapacity report={capacity} shared={Boolean(cloudMember)}/>
      {archiveTrial&&cloudMember&&!dailyCutoff&&<HistoryPartitionReview state={state} today={today} me={cloudMember}/>}
      <p>予定、在庫、食事記録、設定をJSONに保存できます。{cloudMember ? '共有データと自分の栄養情報を含みます。' : '復元すると、この端末のMealLifeデータが置き換わります。'}</p>
      {dailyCutoff?<p className="notice">分割保存試験中は全期間のJSON書き出しが未対応のため、バックアップの書き出しを停止しています。</p>:<button type="button" onClick={() => exportBackup(state, today)}>JSONを書き出す</button>}
      <p className="muted">JSONは暗号化されていません。個人情報を含むため、各自が安全な場所で保管し、相手や外部サービスへ不用意に送らないでください。</p>
      {cloudMember&&!dailyCutoff&&<>
        <label className="upload">保存したJSONの形式を確認
          <input type="file" accept=".json,application/json" disabled={checkingBackup} onChange={async event=>{
            const file=event.currentTarget.files?.[0]
            event.currentTarget.value=''
            if(!file)return
            setCheckingBackup(true)
            setBackupCheck('')
            setBackupIssue('')
            try{
              const restored=await loadBackup(file)
              setBackupCheck(`形式確認済み：予定 ${restored.slots.length} 件、在庫ロット ${restored.lots.length} 件。現在の世帯データは変更していません。`)
            }catch(error){setBackupIssue(error instanceof Error?error.message:'確認できませんでした。')}
            finally{setCheckingBackup(false)}
          }}/>
        </label>
        <p className="muted">端末内でJSONの形式だけを確認します。作成元・本人性・内容の完全性・復元可能性は保証しません。共有世帯への上書きは行いません。</p>
        {checkingBackup&&<p role="status">ファイルを確認中…</p>}
        {backupCheck&&<p role="status">{backupCheck}</p>}
        {backupIssue&&<p role="alert">{backupIssue}</p>}
      </>}
      {!cloudMember && <>
      <label className="upload">JSONを読み込む
        <input type="file" accept=".json,application/json" onChange={async (event) => {
          const chosen = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!chosen) return
          const request = ++restoreRequest.current
          setBackupIssue('')
          setReadingRestore(true)
          try {
            const restored = await loadBackup(chosen)
            if (request !== restoreRequest.current) return
            if (window.confirm(`現在のデータを置き換えますか？ 復元ファイルに予定が ${restored.slots.length} 件、在庫ロットが ${restored.lots.length} 件あります。`)) {
              await commit(() => ({ state: restored, message: 'データを復元しました。' }), revision)
            }
          } catch (error) {
            if (request === restoreRequest.current) setBackupIssue(error instanceof Error ? error.message : '復元できませんでした。')
          } finally {
            if (request === restoreRequest.current) setReadingRestore(false)
          }
        }} />
      </label>
      {readingRestore && <p role="status">復元ファイルを確認中…</p>}
      {backupIssue && <p role="alert">{backupIssue}</p>}
      <button type="button" className="danger" onClick={() => {
        if (window.confirm('この端末のMealLifeのデータを削除して初期化しますか？')) {
          void commit(() => ({ state: defaultState(), message: '端末内データを初期化しました。' }), revision)
        }
      }}>この端末のデータを削除</button>
      </>}
    </section>
    {!cloudMember && <section className="panel">
      <h2>ローカル版の範囲</h2>
      <p>データはこのブラウザに保存します。他の端末とは同期しません。価格取得・通知などは利用環境や取得元の対応状況により制限されます。</p>
    </section>}
  </>
}
