import { useState, type FormEvent } from 'react'
import { foodIds, foods, locations } from '../domain/catalog'
import { formatDay } from '../domain/dates'
import { recordPurchase, shoppingList } from '../domain/inventory'
import { stockGrams, stockUnits, type StockUnit } from '../domain/units'
import { lotSchema, type Lot } from '../domain/state'
import type { ScreenProps } from './context'
import { WeekNavigation } from './Plan'

export function Shopping({ state, commit, week, today, shiftWeek }: ScreenProps & { shiftWeek: (days: number) => void }) {
  const items = shoppingList(state, week, today)
  const purchases = state.lots.filter((lot) => lot.source === 'purchase').sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10)
  return <>
    <header className="screen-title"><h1>買い物</h1><p>週の献立と在庫から、不足分を確認</p></header>
    <section className="panel">
      <WeekNavigation week={week} shiftWeek={shiftWeek} />
      <h2>買い物リスト</h2>
      <p className="muted">確定した今日以降の献立が対象です。パック量は可食部換算の目安です。</p>
      {items.length === 0 && <p>この週の献立に不足食材はありません。</p>}
      <ul className="clean-list">{items.map((item) => <li className="summary-row" key={item.foodId}>
        <div><span className="eyebrow">{foods[item.foodId].aisle}</span><strong>{foods[item.foodId].name}</strong>
          <p>不足 {item.needed} g{item.previous > 0 && `（前の週の不足 ${item.previous} g を含む）`} ／ {item.pack} g × {item.packs} パック</p>
          {item.unknown && <p className="notice">数量不明の在庫あり。購入前に確認してください。</p>}
        </div>
        <button type="button" aria-label={foods[item.foodId].name + 'を購入済みにする'} onClick={() => void commit((latest) => ({
          state: recordPurchase(latest, week, today, item.foodId, item.grams, crypto.randomUUID(), new Date().toISOString(), item.needed),
          message: '購入分を概算の在庫として登録しました。',
        }))}>購入済み</button>
      </li>)}</ul>
    </section>
    <section className="panel">
      <h2>最近の購入</h2>
      {purchases.length ? <ul>{purchases.map((lot) => <li key={lot.id}>
        {new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric' }).format(new Date(lot.at))}
        {' '}{foods[lot.foodId].name}
      </li>)}</ul> : <p className="muted">購入の記録はまだありません。</p>}
    </section>
  </>
}

function LotForm({ initial, commit, done }: { initial?: Lot; commit: ScreenProps['commit']; done: () => void }) {
  const [issue, setIssue] = useState('')
  const [foodId, setFood] = useState(initial?.foodId ?? 'rice')
  const [location, setLocation] = useState<string>(initial?.location ?? foods[foodId].location)
  const [unit, setUnit] = useState<StockUnit>('g')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIssue('')
    const fields = new FormData(event.currentTarget)
    const rawGrams = String(fields.get('grams') ?? '').trim()
    const rawExpiry = fields.get('expiry')
    let conversion: ReturnType<typeof stockGrams> | undefined
    try {
      if (rawGrams) conversion = stockGrams(foodId, Number(rawGrams), unit, Number(fields.get('gramsPerUnit')))
    } catch (error) {
      return setIssue(error instanceof Error ? error.message : '数量の換算を確認してください。')
    }
    const grams = conversion?.grams ?? null
    const lot = lotSchema.safeParse({
      id: initial?.id ?? crypto.randomUUID(),
      foodId, grams,
      measured: Boolean(rawGrams) && unit === 'g' && fields.get('measured') === 'on',
      location,
      expiry: rawExpiry ? { date: rawExpiry, kind: fields.get('kind') } : null,
      opened: fields.get('opened') || null,
      source: initial?.source ?? 'manual',
      measurement: conversion?.measurement ?? (grams === initial?.grams ? initial?.measurement : undefined),
      countId: initial && initial.grams !== grams
        ? crypto.randomUUID() : initial?.countId,
      at: initial?.at ?? new Date().toISOString(),
    })
    if (!lot.success) {
      setIssue('食材、数量、日付を確認してください。数量は0〜1,000,000 gを0.25 g刻みで入力できます。')
      return
    }
    const saved = await commit((latest) => {
      const current = latest.lots.find((item) => item.id === lot.data.id)
      if (initial && JSON.stringify(current) !== JSON.stringify(initial)) {
        throw new Error('在庫が更新されました。編集を閉じて、最新の数量を確認してください。')
      }
      if (lot.data.grams === null && latest.slots.some((slot) => slot.preparation?.uses.some((use) => use.lotId === lot.data.id))) {
        throw new Error('調理履歴がある在庫は数量を入力してください。')
      }
      const lots = initial ? latest.lots.map((item) => item.id === lot.data.id ? lot.data : item) : [...latest.lots, lot.data]
      return { state: { ...latest, lots } }
    })
    if (saved) done()
  }

  return <form className="stacked-form" onSubmit={(event) => void save(event)}>
    <label>食材<select value={foodId} disabled={!!initial} onChange={(event) => {
      const next = foodIds().find((food) => food === event.currentTarget.value)
      if (next) { setFood(next); setLocation(foods[next].location) }
    }}>{foodIds().map((food) => <option key={food} value={food}>{foods[food].name}</option>)}</select></label>
    <p className="muted">{foods[foodId].basis}。数量が分からない場合は空欄にします。</p>
    <label>数量の単位<select value={unit} onChange={(event) => {
      const next = stockUnits.find((value) => value === event.currentTarget.value)
      if (next) setUnit(next)
    }}>{stockUnits.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>正味の数量（{unit}）<input key={unit} type="number" name="grams" min="0" max="1000000"
      step={unit === 'g' ? '0.25' : 'any'} inputMode="decimal" defaultValue={unit === 'g' ? initial?.grams ?? '' : ''} /></label>
    {unit === 'ml' && foodId === 'oil' ? <p className="muted">オリーブ油100 mlを91 gとして換算します（文部科学省成分表）。</p> :
      unit !== 'g' && <label>1 {unit}当たりの可食部（g）<input type="number" name="gramsPerUnit" min="0.01" max="1000000" step="any" inputMode="decimal" /></label>}
    <label className="check"><input type="checkbox" name="measured" defaultChecked={initial?.measured} /> 実測した量</label>
    <label>保存場所<select value={location} onChange={(event) => setLocation(event.currentTarget.value)}>
      {locations.map((place) => <option key={place}>{place}</option>)}
    </select></label>
    <div className="two-columns">
      <label>期限の種類<select name="kind" defaultValue={initial?.expiry?.kind ?? '目安'}>
        <option>目安</option><option>消費期限</option><option>賞味期限</option>
      </select></label>
      <label>期限<input type="date" name="expiry" defaultValue={initial?.expiry?.date} /></label>
    </div>
    <label>開封日<input type="date" name="opened" defaultValue={initial?.opened ?? ''} /></label>
    {issue && <p role="alert">{issue}</p>}
    <div className="button-row">
      <button type="submit" className="primary">在庫を保存</button>
      <button type="button" onClick={done}>閉じる</button>
    </div>
  </form>
}

export function Stock({ state, commit, today }: ScreenProps) {
  const [location, setLocation] = useState<typeof locations[number]>('冷蔵')
  const [edit, setEdit] = useState<'new' | Lot | null>(null)
  const [showEmpty, setShowEmpty] = useState(false)
  const lots = state.lots.filter((lot) => lot.location === location && (showEmpty || lot.grams !== 0))
  return <>
    <header className="screen-title"><h1>冷蔵庫</h1><p>食材を保存場所とロットで管理</p></header>
    <section className="panel">
      <div className="top-row">
        <div className="segmented" role="group" aria-label="保存場所">{locations.map((place) =>
          <button type="button" key={place} aria-pressed={place === location} onClick={() => setLocation(place)}>{place}</button>)}</div>
        <button type="button" className="primary" onClick={() => setEdit('new')}>＋ 在庫追加</button>
      </div>
      <p className="muted">期限は商品表示と保存状態を確認してください。日付を過ぎた在庫は献立に割り当てません。</p>
      <label className="check"><input type="checkbox" checked={showEmpty} onChange={(event) => setShowEmpty(event.currentTarget.checked)} /> 0 gのロットを表示</label>
      {lots.length === 0 && <p>{location}の在庫はありません。</p>}
      <ul className="clean-list">{lots.map((lot) => <li className="summary-row" key={lot.id}>
        <div>
          <strong>{foods[lot.foodId].name}</strong>
          <p>{lot.grams === null ? '数量不明' : `${lot.grams} g（${lot.measured ? '実測' : '概算'}）`}</p>
          <p>{lot.expiry ? `${lot.expiry.kind} ${formatDay(lot.expiry.date)}` : '期限未入力'}{lot.opened && ' ／ 開封 ' + formatDay(lot.opened)}</p>
          {lot.measurement && <p>登録時 {lot.measurement.amount} {lot.measurement.unit}（{lot.measurement.gramsPerUnit} g/{lot.measurement.unit}）</p>}
          <details>
            <summary>在庫の目安を変更</summary>
            <p className="muted">1パックを基準に概算します。</p>
            <div className="button-row">{[
              { name: '十分', fraction: 1 }, { name: '半分', fraction: 0.5 },
              { name: '少ない', fraction: 0.25 }, { name: 'なし', fraction: 0 },
              { name: '不明', fraction: null },
            ].map(({ name, fraction }) => <button key={name} type="button" onClick={() => void commit((latest) => {
              const current = latest.lots.find(({ id }) => id === lot.id)
              if (JSON.stringify(current) !== JSON.stringify(lot)) throw new Error('在庫が更新されました。')
              const pack = latest.settings.packs[lot.foodId] ?? foods[lot.foodId].pack
              const grams = fraction === null ? null : pack * fraction
              if (grams === null && latest.slots.some((slot) => slot.preparation?.uses.some(({ lotId }) => lotId === lot.id))) {
                throw new Error('調理の履歴がある在庫には数量を入力してください。')
              }
              return { state: { ...latest, lots: latest.lots.map((item) => item.id !== lot.id ? item :
                { ...item, grams, measured: false, measurement: undefined, countId: crypto.randomUUID() }) } }
            })}>{name}</button>)}</div>
          </details>
          {lot.expiry && lot.expiry.date < today && <p className="notice">表示日を経過</p>}
          {lot.expiry?.date === today && <p className="notice">表示日は今日</p>}
        </div>
        <button type="button" onClick={() => setEdit(lot)} aria-label={foods[lot.foodId].name + 'の在庫を編集'}>編集</button>
      </li>)}</ul>
    </section>
    {edit && <section className="panel">
      <h2>{edit === 'new' ? '在庫を追加' : '在庫を編集'}</h2>
      <LotForm key={edit === 'new' ? edit : edit.id} initial={edit === 'new' ? undefined : edit}
        commit={commit} done={() => setEdit(null)} />
    </section>}
  </>
}
