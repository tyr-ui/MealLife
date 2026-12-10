import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { meals, mealLabels, type Meal } from '../domain/catalog'
import { adultAgeBands, adultReference, referenceSexes } from '../domain/referenceTargets'
import { getTemplate, statuses, statusLabels, templateSchema } from '../domain/state'
import { dietReference, targetsSchema, targetNutrients, trackedTargets, type Target, type TargetNutrient } from '../domain/targets'
import type { ScreenProps } from './context'
import { EnergyEstimate } from './EnergyEstimate'
import { weightSummary } from '../domain/wellness'

const conflictMessage = '別の画面で設定が更新されました。入力は残っています。最新の設定を確認してください。'

function hasDraft(form: HTMLFormElement) {
  return Array.from(form.elements).some(control => {
    if (control instanceof HTMLInputElement) return control.validity.badInput || control.value !== control.defaultValue
    if (control instanceof HTMLSelectElement && control.name === 'status') {
      const initial = Array.from(control.options).find(option => option.defaultSelected) ?? control.options[0]
      return control.value !== initial?.value
    }
    return false
  })
}

const days = ['日曜', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜']

export function MealPreferences({ state, today, commit, cloudMember, onDraftChange }: Pick<ScreenProps, 'state' | 'today' | 'commit' | 'cloudMember'> & { onDraftChange: (dirty: boolean) => void }) {
  const [person, setPerson] = useState('')
  const [day, setDay] = useState(1)
  const [meal, setMeal] = useState<Meal>('dinner')
  const [issues, setIssues] = useState({ template: '', targets: '' })
  const setIssue = (kind: 'template' | 'targets', message: string) => setIssues(previous => ({ ...previous, [kind]: message }))
  const [referenceStatus, setReferenceStatus] = useState('')
  const targetForm = useRef<HTMLFormElement>(null)
  const members = state.members.filter((member) => member.active && (!cloudMember || member.id === cloudMember))
  const member = members.find((member) => member.id === person) ?? members[0]!
  const template = getTemplate(member, day, meal, today)
  const targets = member.nutritionTargets
  const templateBaseline = { value: template, key: JSON.stringify([member.id, day, meal, template]), date: today }
  const targetsBaseline = { value: targets, key: JSON.stringify([member.id, targets]) }
  const [templateDraft, setTemplateDraft] = useState<typeof templateBaseline | null>(null)
  const [targetsDraft, setTargetsDraft] = useState<typeof targetsBaseline | null>(null)
  const shownTemplate = templateDraft ?? templateBaseline
  const shownTargets = targetsDraft ?? targetsBaseline
  const templateConflict = shownTemplate.key !== templateBaseline.key || shownTemplate.date !== today
  const targetsConflict = shownTargets.key !== targetsBaseline.key
  const dirty = useRef({ template: false, targets: false })
  useLayoutEffect(() => () => onDraftChange(false), [onDraftChange])

  function markDraft(kind: 'template' | 'targets', changed: boolean) {
    dirty.current[kind] = changed
    if (kind === 'template') setTemplateDraft(previous => changed ? previous ?? templateBaseline : null)
    else setTargetsDraft(previous => changed ? previous ?? targetsBaseline : null)
    onDraftChange(dirty.current.template || dirty.current.targets)
  }

  function discardTemplate() {
    if (dirty.current.template && !window.confirm('未保存の曜日テンプレートを破棄して切り替えますか？')) return false
    setIssue('template', '')
    markDraft('template', false)
    return true
  }

  function loadLatest(kind: 'template' | 'targets', form: HTMLFormElement | null) {
    if (!window.confirm('入力を破棄し、最新の保存内容を読み込みますか？')) return
    form?.reset()
    setIssue(kind, '')
    if (kind === 'targets') setReferenceStatus('')
    markDraft(kind, false)
  }

  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (templateConflict) return
    setIssue('template', '')
    const form = event.currentTarget
    const fields = new FormData(form)
    const status = fields.get('status')
    const data = templateSchema.safeParse({ day, meal, from: today,
      plan: status ? { status, servings: Number(fields.get('servings')) } : null })
    if (!data.success) return setIssue('template', '予定と分量を確認してください。')
    const saved = await commit((latest) => {
      const current = latest.members.find(item => item.active && item.id === member.id)
      if (!current || JSON.stringify([current.id, day, meal, getTemplate(current, day, meal, today)]) !== shownTemplate.key) throw Error(conflictMessage)
      const others = (current.templates ?? []).filter(value => value.from !== today || value.day !== day || value.meal !== meal)
      return { state: { ...latest, members: latest.members.map(item => item.id === member.id ? { ...item, templates: [...others, data.data] } : item) },
        message: '曜日テンプレートを保存しました。' }
    })
    if (saved) {
      if (form.isConnected) form.reset()
      markDraft('template', false)
    } else setIssue('template', '保存できませんでした。入力を保持しています。画面のエラーを確認してください。')
  }

  async function saveTargets(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (targetsConflict) return
    setIssue('targets', '')
    const form = event.currentTarget
    const fields = new FormData(form)
    const rows = targetNutrients.flatMap<[TargetNutrient, Target]>((key) => {
      const min = fields.get(key + '-min')
      const max = fields.get(key + '-max')
      if (min && max) return [[key, { kind: 'range', min: Number(min), max: Number(max) }]]
      if (min) return [[key, { kind: 'min', min: Number(min) }]]
      if (max) return [[key, { kind: 'max', max: Number(max) }]]
      return []
    })
    const data = targetsSchema.safeParse(Object.fromEntries(rows))
    if (!data.success) return setIssue('targets', '目標値の範囲を確認してください。下限は上限以下にします。')
    const saved = await commit((latest) => {
      const current = latest.members.find(item => item.active && item.id === member.id)
      if (!current || JSON.stringify([current.id, current.nutritionTargets]) !== shownTargets.key) throw Error(conflictMessage)
      return { state: { ...latest, members: latest.members.map(item =>
        item.id === member.id ? { ...item, nutritionTargets: data.data } : item) },
      message: '栄養目標を保存しました。' }
    })
    if (saved) {
      if (form.isConnected) form.reset()
      setReferenceStatus('')
      markDraft('targets', false)
    } else setIssue('targets', '保存できませんでした。入力を保持しています。画面のエラーを確認してください。')
  }

  return <section className="panel">
    <h2>食事の習慣と栄養目標</h2>
    <label>設定するメンバー<select value={member.id} onChange={(event) => {
      const next = event.currentTarget.value
      if (next === member.id) return
      if ((dirty.current.template || dirty.current.targets) && !window.confirm('未保存の食事設定を破棄してメンバーを切り替えますか？')) {
        event.currentTarget.value = member.id
        return
      }
      markDraft('template', false)
      markDraft('targets', false)
      setIssues({ template: '', targets: '' })
      setReferenceStatus('')
      setPerson(next)
    }}>{members.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}</select></label>
    <details>
      <summary>曜日別食事テンプレート</summary>
      <p className="muted">今日以降の通常予定に適用します。献立で個別に登録した予定が優先されます。</p>
      <div className="two-columns">
        <label>曜日<select value={day} onChange={(event) => {
          if (discardTemplate()) setDay(Number(event.currentTarget.value))
          else event.currentTarget.value = String(day)
        }}>
          {days.map((name, index) => <option value={index} key={name}>{name}</option>)}
        </select></label>
        <label>食事区分<select value={meal} onChange={(event) => {
          const next = meals.find((option) => option === event.currentTarget.value)
          if (next && discardTemplate()) setMeal(next)
          else event.currentTarget.value = meal
        }}>{meals.map((option) => <option value={option} key={option}>{mealLabels[option]}</option>)}</select></label>
      </div>
      <form className="stacked-form" key={shownTemplate.key} onChange={event => markDraft('template', hasDraft(event.currentTarget))}
        onSubmit={(event) => void saveTemplate(event)}>
        <label>通常の予定<select name="status" defaultValue={shownTemplate.value?.status ?? ''}>
          <option value="">初期値を使う</option>
          {statuses.map((status) => <option value={status} key={status}>{statusLabels[status]}</option>)}
        </select></label>
        <label>通常の分量（人前）<input name="servings" type="number" min="0.5" max="3" step="0.25" required defaultValue={shownTemplate.value?.servings ?? 1} /></label>
        {templateConflict && <div className="notice" role="status"><p>{shownTemplate.date !== today ? '日付が変わりました。入力は残っています。今日から適用する設定を読み込み直してください。' : conflictMessage}</p>
          <button type="button" onClick={event => loadLatest('template', event.currentTarget.form)}>最新の曜日テンプレートを読み込む</button></div>}
        {issues.template && !templateConflict && <p className="notice error" role="alert">{issues.template}</p>}
        <button type="submit" disabled={templateConflict}>曜日テンプレートを保存</button>
      </form>
    </details>
    <EnergyEstimate key={'energy-'+member.id} weight={weightSummary(member.wellness?.weights??[],today).latest?.kg}/>
    <details>
      <summary>1日当たりの栄養目標</summary>
      <p className="muted">設定した値を計画に反映します。エネルギー・PFCの目標は各自で入力します。脂質・炭水化物の上限を厳しく設定すると候補が見つからない場合があります。値が不要な欄は空けてください。医師・管理栄養士の指示がある場合はその値を使ってください。</p>
      <p><a href={dietReference} rel="noreferrer" target="_blank">日本人の食事摂取基準（2025年版）</a></p>
      <form ref={targetForm} className="stacked-form" key={shownTargets.key} onChange={event => markDraft('targets', hasDraft(event.currentTarget))} onSubmit={(event) => void saveTargets(event)}>
        <fieldset>
          <legend>2025年版の成人向け参考値</legend>
          <p className="muted">たんぱく質とカルシウムの推奨量、食物繊維の目標量を空欄に補います。妊娠・授乳中や医療上の指示がある場合は個別に設定してください。</p>
          <div className="two-columns">
            <label>年齢区分<select name="referenceAge" onChange={()=>setReferenceStatus('')}><option value="">選択なし</option>
              {adultAgeBands.map((value) => <option key={value}>{value}</option>)}
            </select></label>
            <label>基準表の性別<select name="referenceSex" onChange={()=>setReferenceStatus('')}><option value="">選択なし</option>
              {referenceSexes.map((value) => <option key={value}>{value}</option>)}
            </select></label>
          </div>
          <button type="button" onClick={() => {
            const form = targetForm.current
            if (!form) return
            const values = new FormData(form)
            const reference = adultReference(String(values.get('referenceAge')), String(values.get('referenceSex')))
            if (!reference) { setReferenceStatus('年齢区分と基準表の性別を選んでください。'); return }
            let filled = 0, capped = 0
            for (const [key, amount] of Object.entries(reference)) {
              const low = form.elements.namedItem(key + '-min')
              const high = form.elements.namedItem(key + '-max')
              if (!(low instanceof HTMLInputElement) || low.value) continue
              if (high instanceof HTMLInputElement && high.value && Number(high.value) < amount) {
                capped++
                continue
              }
              low.value = String(amount)
              filled++
            }
            if (filled) markDraft('targets', hasDraft(form))
            const skipped = capped ? `上限を超える${capped}項目は入力していません。` : ''
            setReferenceStatus(filled
              ? `${filled}項目に参考値を入力しました。${skipped}値を確認し、必要なら保存してください。`
              : `入力できる空欄がないため、今回は変更していません。${skipped}`)
          }}>空欄に参考値を入れる</button>
          {referenceStatus && <p role="status">{referenceStatus}</p>}
        </fieldset>
        {targetNutrients.map((key) => {
          const [name, unit] = trackedTargets[key]
          const stored = shownTargets.value?.[key]
          return <fieldset key={key}>
            <legend>{name}（{unit}）</legend>
            <div className="two-columns">
              <label>下限<input aria-label={name + 'の下限'} name={key + '-min'} type="number" min="0.01" max="20000" step="0.01" defaultValue={stored && 'min' in stored ? stored.min : ''} /></label>
              <label>上限<input aria-label={name + 'の上限'} name={key + '-max'} type="number" min="0.01" max="20000" step="0.01" defaultValue={stored && 'max' in stored ? stored.max : ''} /></label>
            </div>
          </fieldset>
        })}
        {targetsConflict && <div className="notice" role="status"><p>{conflictMessage}</p>
          <button type="button" onClick={() => loadLatest('targets', targetForm.current)}>最新の栄養目標を読み込む</button></div>}
        {issues.targets && !targetsConflict && <p className="notice error" role="alert">{issues.targets}</p>}
        <button type="submit" disabled={targetsConflict}>栄養目標を保存</button>
      </form>
    </details>
  </section>
}
