import { useRef, useState, type FormEvent } from 'react'
import { meals, mealLabels, type Meal } from '../domain/catalog'
import { adultAgeBands, adultReference, referenceSexes } from '../domain/referenceTargets'
import { getTemplate, statuses, statusLabels, templateSchema } from '../domain/state'
import { dietReference, targetsSchema, targetNutrients, trackedTargets, type Target, type TargetNutrient } from '../domain/targets'
import type { ScreenProps } from './context'
import { EnergyEstimate } from './EnergyEstimate'
import { weightSummary } from '../domain/wellness'

const days = ['日曜', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜']

export function MealPreferences({ state, today, commit, cloudMember }: Pick<ScreenProps, 'state' | 'today' | 'commit' | 'cloudMember'>) {
  const [person, setPerson] = useState('')
  const [day, setDay] = useState(1)
  const [meal, setMeal] = useState<Meal>('dinner')
  const [issue, setIssue] = useState('')
  const [referenceStatus, setReferenceStatus] = useState('')
  const targetForm = useRef<HTMLFormElement>(null)
  const members = state.members.filter((member) => member.active && (!cloudMember || member.id === cloudMember))
  const member = members.find((member) => member.id === person) ?? members[0]!
  const template = getTemplate(member, day, meal, today)
  const targets = member.nutritionTargets

  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIssue('')
    const fields = new FormData(event.currentTarget)
    const status = fields.get('status')
    const data = templateSchema.safeParse({ day, meal, from: today,
      plan: status ? { status, servings: Number(fields.get('servings')) } : null })
    if (!data.success) return setIssue('予定と分量を確認してください。')
    await commit((latest) => ({ state: { ...latest, members: latest.members.map((item) => {
      if (item.id !== member.id) return item
      const others = (item.templates ?? []).filter((value) => value.from !== today || value.day !== day || value.meal !== meal)
      return { ...item, templates: [...others, data.data] }
    }) }, message: '曜日テンプレートを保存しました。' }))
  }

  async function saveTargets(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIssue('')
    const fields = new FormData(event.currentTarget)
    const rows = targetNutrients.flatMap<[TargetNutrient, Target]>((key) => {
      const min = fields.get(key + '-min')
      const max = fields.get(key + '-max')
      if (min && max) return [[key, { kind: 'range', min: Number(min), max: Number(max) }]]
      if (min) return [[key, { kind: 'min', min: Number(min) }]]
      if (max) return [[key, { kind: 'max', max: Number(max) }]]
      return []
    })
    const data = targetsSchema.safeParse(Object.fromEntries(rows))
    if (!data.success) return setIssue('目標値の範囲を確認してください。下限は上限以下にします。')
    await commit((latest) => ({ state: { ...latest, members: latest.members.map((item) =>
      item.id === member.id ? { ...item, nutritionTargets: data.data } : item) },
    message: '栄養目標を保存しました。' }))
  }

  return <section className="panel">
    <h2>食事の習慣と栄養目標</h2>
    <label>設定するメンバー<select value={member.id} onChange={(event) => {
      setIssue('')
      setReferenceStatus('')
      setPerson(event.currentTarget.value)
    }}>{members.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}</select></label>
    <details>
      <summary>曜日別食事テンプレート</summary>
      <p className="muted">今日以降の通常予定に適用します。献立で個別に登録した予定が優先されます。</p>
      <div className="two-columns">
        <label>曜日<select value={day} onChange={(event) => setDay(Number(event.currentTarget.value))}>
          {days.map((name, index) => <option value={index} key={name}>{name}</option>)}
        </select></label>
        <label>食事区分<select value={meal} onChange={(event) => {
          const next = meals.find((option) => option === event.currentTarget.value)
          if (next) setMeal(next)
        }}>{meals.map((option) => <option value={option} key={option}>{mealLabels[option]}</option>)}</select></label>
      </div>
      <form className="stacked-form" key={JSON.stringify([member.id, day, meal, template])}
        onSubmit={(event) => void saveTemplate(event)}>
        <label>通常の予定<select name="status" defaultValue={template?.status ?? ''}>
          <option value="">初期値を使う</option>
          {statuses.map((status) => <option value={status} key={status}>{statusLabels[status]}</option>)}
        </select></label>
        <label>通常の分量（人前）<input name="servings" type="number" min="0.5" max="3" step="0.25" required defaultValue={template?.servings ?? 1} /></label>
        <button type="submit">曜日テンプレートを保存</button>
      </form>
    </details>
    <EnergyEstimate key={'energy-'+member.id} weight={weightSummary(member.wellness?.weights??[],today).latest?.kg}/>
    <details>
      <summary>1日当たりの栄養目標</summary>
      <p className="muted">設定した値を計画に反映します。エネルギー・PFCの目標は各自で入力します。脂質・炭水化物の上限を厳しく設定すると候補が見つからない場合があります。値が不要な欄は空けてください。医師・管理栄養士の指示がある場合はその値を使ってください。</p>
      <p><a href={dietReference} rel="noreferrer" target="_blank">日本人の食事摂取基準（2025年版）</a></p>
      <form ref={targetForm} className="stacked-form" key={JSON.stringify([member.id, targets])} onSubmit={(event) => void saveTargets(event)}>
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
            const skipped = capped ? `上限を超える${capped}項目は入力していません。` : ''
            setReferenceStatus(filled
              ? `${filled}項目に参考値を入力しました。${skipped}値を確認し、必要なら保存してください。`
              : `入力できる空欄がないため、今回は変更していません。${skipped}`)
          }}>空欄に参考値を入れる</button>
          {referenceStatus && <p role="status">{referenceStatus}</p>}
        </fieldset>
        {targetNutrients.map((key) => {
          const [name, unit] = trackedTargets[key]
          const stored = targets?.[key]
          return <fieldset key={key}>
            <legend>{name}（{unit}）</legend>
            <div className="two-columns">
              <label>下限<input aria-label={name + 'の下限'} name={key + '-min'} type="number" min="0.01" max="20000" step="0.01" defaultValue={stored && 'min' in stored ? stored.min : ''} /></label>
              <label>上限<input aria-label={name + 'の上限'} name={key + '-max'} type="number" min="0.01" max="20000" step="0.01" defaultValue={stored && 'max' in stored ? stored.max : ''} /></label>
            </div>
          </fieldset>
        })}
        <button type="submit">栄養目標を保存</button>
      </form>
    </details>
    {issue && <p className="notice error" role="alert">{issue}</p>}
  </section>
}
