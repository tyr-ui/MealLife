import { useMemo, useState, type FormEvent } from 'react'
import { foodIds, foods, type FoodId } from '../domain/catalog'
import { compareBaskets, offerSchema, pricesWithHistory, storeSchema, type Offer } from '../domain/pricing'
import type { ScreenProps } from './context'

const number = (fields: FormData, name: string) => Number(fields.get(name) || 0)
const money = (value: number) => value.toLocaleString('ja-JP') + '円'
const storeFields = {
  minimum: '最低注文額（円）',
  deliveryFee: '送料（円）',
  freeDeliveryAt: '送料無料になる商品額（円）',
  serviceFee: '手数料（円）',
  extraMembership: '今回の追加会員費（円）',
  transport: '交通費（円）',
  minutes: '所要時間（分）',
  pointsUsed: '使う保有ポイント（円相当）',
  earnRate: '新しく付くポイント（%）',
} as const

export function PriceComparison({ state, commit, today, needs }: ScreenProps & { needs: { foodId: FoodId; needed: number }[] }) {
  const stores = state.stores ?? []
  const offers = state.priceOffers ?? []
  const [editing, setEditing] = useState('')
  const [issue, setIssue] = useState('')
  const [show, setShow] = useState(false)
  const store = stores.find(({ id }) => id === editing)
  const choices = useMemo(() => show ? compareBaskets(needs, stores, pricesWithHistory(offers, state.lots, today), today) : null, [needs, stores, offers, state.lots, today, show])

  async function saveStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIssue('')
    const form = event.currentTarget
    const fields = new FormData(form)
    const coupon = fields.get('couponUntil') ? { yen: number(fields, 'coupon'), minimum: number(fields, 'couponMinimum'), until: fields.get('couponUntil') } : null
    if (!coupon && (number(fields, 'coupon') || number(fields, 'couponMinimum'))) return setIssue('クーポンの有効期限を入力してください。')
    const result = storeSchema.safeParse({
      id: store?.id ?? crypto.randomUUID(), name: fields.get('name'), channel: fields.get('channel'),
      ...Object.fromEntries(Object.keys(storeFields).map((key) => [key, key === 'freeDeliveryAt' && !fields.get(key) ? null : number(fields, key)])),
      deliveryConfirmed: fields.has('deliveryConfirmed'), coupon,
    })
    if (!result.success) return setIssue('店舗名と各条件の範囲を確認してください。')
    const saved = await commit((latest) => {
      const current = latest.stores ?? []
      if (store && JSON.stringify(current.find((item) => item.id === store.id)) !== JSON.stringify(store)) {
        throw new Error('店舗の条件が更新されました。再選択してください。')
      }
      if (!store && current.length >= 10) throw new Error('店舗は10件まで登録できます。')
      return { state: { ...latest, stores: [...current.filter((item) => item.id !== result.data.id), result.data] }, message: '店舗の条件を保存しました。' }
    })
    if (saved) { setEditing(''); form.reset() }
  }

  async function saveOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIssue('')
    const form = event.currentTarget
    const fields = new FormData(form)
    const item = offerSchema.safeParse({
      id: crypto.randomUUID(), storeId: fields.get('storeId'), foodId: fields.get('food'),
      packGrams: number(fields, 'pack'), price: number(fields, 'price'),
      available: fields.has('available'), confirmed: fields.has('confirmed'),
      checkedOn: fields.get('checkedOn'), until: fields.get('until') || null, source: fields.get('source') || null,
    })
    if (!item.success || item.data.checkedOn > today) return setIssue('量、税込価格、確認日、有効期限、参照URLを確認してください。')
    const saved = await commit((latest) => {
      const history = (latest.priceOffers ?? []).filter((offer) => !samePack(offer, item.data) || offer.checkedOn !== item.data.checkedOn)
      if (history.length >= 600) throw new Error('価格履歴が上限に達しています。')
      return { state: { ...latest, priceOffers: [...history, item.data] }, message: '販売価格を保存しました。' }
    })
    if (saved) form.reset()
  }

  return <section className="panel">
    <h2>購入先の比較</h2>
    <p>入力した販売価格と購入履歴で、不足食材を買う場合の候補を1〜2店で比較します。購入履歴からの金額は推定です。商品代を送料・クーポンの判定基準にします。</p>
    <button type="button" onClick={() => setShow((value) => !value)} aria-expanded={show}>{show ? '比較を閉じる' : '価格と手間を比較する'}</button>
    {choices && <div>
      {!needs.length && <p>比較する不足食材がありません。</p>}
      {needs.length > 0 && !choices.options.length && <p>全品が揃い、配送や最低注文額の条件を満たす候補がありません。</p>}
      {choices.missing.length > 0 && <p>有効な価格が未登録の食材 {choices.missing.map((food) => foods[food].name).join('、')}</p>}
      {choices.options.length > 0 && <p className="muted">登録価格から探索した候補です。購入前に店舗の価格、在庫、配送日時を確認してください。無料配送のための買い足しは含めていません。</p>}
      <ul className="clean-list">{choices.options.map((plan) => <li key={plan.shops.map(({ store }) => store.id).join(':')} className="comparison">
        <strong>{plan.shops.map(({ store }) => store.name + (store.channel === 'delivery' ? '（配送）' : '（実店舗）')).join(' ＋ ')}</strong>
        <p>{plan.confidence === 'confirmed' ? '確認済み価格' : '推定価格を含む'} ／ 現金支払 {money(plan.cash)} ／ 実質負担 {money(plan.burden)} ／ {plan.minutes}分</p>
        <details>
          <summary>金額の内訳と商品</summary>
          {plan.shops.map((shop) => <section key={shop.store.id}>
            <h3>{shop.store.name}</h3>
            <p>商品代 {money(shop.subtotal)} ／ 送料 {money(shop.delivery)} ／ 割引 {money(shop.coupon)}</p>
            <p>手数料 {money(shop.store.serviceFee)} ／ 会員費 {money(shop.store.extraMembership)} ／ 交通費 {money(shop.store.transport)}</p>
            <p>保有ポイントの使用 {money(shop.pointsUsed)}相当 ／ 新規ポイント {money(shop.earned)}相当</p>
            <ul>{shop.lines.map(({ offer, packs, excess }) => <li key={offer.id}>
              {foods[offer.foodId].name} {offer.packGrams} g × {packs}、{money(offer.price)}／パック
              {' ／ '}{(offer.price * 100 / offer.packGrams).toLocaleString('ja-JP', { maximumFractionDigits: 1 })} 円／100 g
              {excess > 0 && ` ／ 余り ${excess} g`} ／ {offer.confirmed ? '確認' : '推定'} {offer.checkedOn}
              {offer.source && <> <a href={offer.source} target="_blank" rel="noreferrer">出典</a></>}
            </li>)}</ul>
          </section>)}
        </details>
      </li>)}</ul>
    </div>}
    <details>
      <summary>店舗・配送条件を管理</summary>
      <label>編集する店舗<select value={editing} onChange={(event) => setEditing(event.currentTarget.value)}>
        <option value="">新しい購入先</option>
        {stores.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <form className="stacked-form" key={JSON.stringify(store)} onSubmit={(event) => void saveStore(event)}>
        <label>店舗・ネットスーパー名<input name="name" required maxLength={50} defaultValue={store?.name} /></label>
        <label>購入方法<select name="channel" defaultValue={store?.channel ?? 'store'}>
          <option value="store">実店舗</option><option value="delivery">配送</option>
        </select></label>
        <label className="check"><input type="checkbox" name="deliveryConfirmed" defaultChecked={store?.deliveryConfirmed} />対象エリア・配送日時を確認した</label>
        <div className="two-columns">{Object.entries(storeFields).map(([key, label]) => <label key={key}>{label}
          <input name={key} type="number" min="0" max={key === 'earnRate' ? 30 : key === 'minutes' ? 1440 : 1000000}
            step={key === 'earnRate' ? '0.1' : '1'} defaultValue={store?.[key as keyof typeof storeFields] ?? ''} />
        </label>)}</div>
        <fieldset><legend>適用するクーポン1件</legend>
          <label>値引額（円）<input name="coupon" type="number" min="0" max="1000000" defaultValue={store?.coupon?.yen} /></label>
          <label>適用に必要な商品額（円）<input name="couponMinimum" type="number" min="0" max="1000000" defaultValue={store?.coupon?.minimum} /></label>
          <label>クーポンの期限<input name="couponUntil" type="date" defaultValue={store?.coupon?.until} /></label>
        </fieldset>
        <button type="submit">店舗条件を保存</button>
      </form>
    </details>
    <details>
      <summary>販売価格を登録</summary>
      {!stores.length ? <p>先に店舗または配送先を追加してください。</p> :
        <form className="stacked-form" onSubmit={(event) => void saveOffer(event)}>
          <label>販売店<select name="storeId" required>{stores.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>対象食材<select name="food">{foodIds().map((food) => <option key={food} value={food}>{foods[food].name}</option>)}</select></label>
          <div className="two-columns">
            <label>販売単位の可食部（g）<input name="pack" type="number" required min="0.25" step="0.25" max="1000000" /></label>
            <label>販売単位の税込価格（円）<input name="price" type="number" required min="0" max="1000000" /></label>
          </div>
          <label className="check"><input type="checkbox" name="available" defaultChecked />購入可能として扱う</label>
          <label className="check"><input type="checkbox" name="confirmed" />表示・店頭・レシートで価格を確認済み</label>
          <label>価格の確認日<input name="checkedOn" type="date" required max={today} defaultValue={today} /></label>
          <label>販売価格の期限（任意）<input name="until" type="date" /></label>
          <label>価格の出典URL（任意）<input name="source" type="url" maxLength={2048} /></label>
          <button type="submit">販売価格を保存</button>
        </form>}
      {offers.length > 0 && <details>
        <summary>最近の価格履歴</summary>
        <ul>{[...offers].reverse().slice(0, 12).map((offer) => <li key={offer.id}>
          {offer.checkedOn} {stores.find(({ id }) => id === offer.storeId)?.name} {foods[offer.foodId].name} {offer.packGrams} g／{money(offer.price)}（{offer.confirmed ? '確認済み' : '推定'}{offer.until && `、期限 ${offer.until}`}）
        </li>)}</ul>
      </details>}
    </details>
    {issue && <p role="alert">{issue}</p>}
  </section>
}

function samePack(first: Offer, second: Offer) {
  return first.storeId === second.storeId && first.foodId === second.foodId && first.packGrams === second.packGrams
}
