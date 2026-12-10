import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { foodIds, foods, type FoodId } from '../domain/catalog'
import { addDays } from '../domain/dates'
import { shoppingList } from '../domain/inventory'
import { compareAdvancePurchase, compareBaskets, isShelfStaple, offerSchema, pricesWithHistory, storeSchema, type Offer, type Store, type BasketPriority } from '../domain/pricing'
import type { ScreenProps } from './context'
import { appendOfferFeed, parseOfferFeed } from '../domain/offerFeed'
import { OfferFeedUrl } from './OfferFeedUrl'
import { OfferTextImport } from './OfferTextImport'
import { leafletDirectory, purchaseSearchUrl, registeredPriceUrl } from '../domain/purchaseLinks'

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

type Need = { foodId: FoodId; needed: number }

export function PriceComparison({ state, commit, week, today, needs, onPricingDirtyChange }: ScreenProps & { needs: Need[]; onPricingDirtyChange: (dirty: boolean) => void }) {
  const stores = state.stores ?? []
  const offers = state.priceOffers ?? []
  const [editing, setEditing] = useState('')
  const storePending = useRef(false)
  const storeDirty = useRef(false)
  const [storeHasDraft,setStoreHasDraft]=useState(false)
  const [offerHasDraft,setOfferHasDraft]=useState(false)
  const [storeBaseline,setStoreBaseline]=useState<Store|undefined>()
  function markStoreDirty(dirty:boolean){
    if(dirty&&!storeDirty.current)setStoreBaseline(store)
    if(!dirty)setStoreBaseline(undefined)
    storeDirty.current=dirty;setStoreHasDraft(dirty)
  }
  const [storeSaving, setStoreSaving] = useState(false)
  const offerPending = useRef(false)
  const [offerSaving, setOfferSaving] = useState(false)
  const [offerIssue, setOfferIssue] = useState<{until?:boolean; text:string} | null>(null)
  const offerIssueId = useId()
  function changeStore(event: ChangeEvent<HTMLSelectElement>) {
    const input = event.currentTarget
    const next = input.value
    if (next === editing) return
    if (storePending.current || (storeDirty.current &&
        !window.confirm('未保存の店舗条件があります。破棄して別の店舗に切り替えますか？'))) {
      input.value = editing
      return
    }
    markStoreDirty(false)
    setIssue('')
    setEditing(next)
  }
  const [feedStore, setFeedStore] = useState('')
  const [feedText, setFeedText] = useState('')
  const currentFeedText = useRef('')
  const [textSourceDirty,setTextSourceDirty]=useState(false)
  const [urlSourceDirty,setUrlSourceDirty]=useState(false)
  const [feedLoading,setFeedLoading]=useState(false)
  const hasDraft=storeHasDraft||offerHasDraft||textSourceDirty||urlSourceDirty||Boolean(feedText.trim())
  useEffect(()=>{onPricingDirtyChange(hasDraft)},[hasDraft,onPricingDirtyChange])
  const [feedPreview, setFeedPreview] = useState<Offer[]>([])
  const [feedReviewed, setFeedReviewed] = useState(false)
  const [feedConfirmed, setFeedConfirmed] = useState(false)
  const [issue, setIssue] = useState('')
  const [show, setShow] = useState(false)
  const [priority,setPriority]=useState<BasketPriority>('burden')
  const [confirmedOnly,setConfirmedOnly]=useState(false)
  const [excluded,setExcluded]=useState<string[]>([])
  const [channel,setChannel]=useState<'all'|'store'|'delivery'>('all')
  const [staple, setStaple] = useState('')
  const [capacity, setCapacity] = useState(0)
  const [expiry, setExpiry] = useState('')
  const latestStore = stores.find(({ id }) => id === editing)
  const store = storeHasDraft ? storeBaseline : latestStore
  const storeChanged=storeHasDraft&&Boolean(editing)&&JSON.stringify(store)!==JSON.stringify(latestStore)
  function reloadStore(){
    if(storePending.current||!window.confirm('未保存の店舗条件を破棄し、最新の条件を読み込みますか？'))return
    markStoreDirty(false);setIssue('')
    if(!latestStore)setEditing('')
  }
  const quotes = useMemo(() => pricesWithHistory(offers, state.lots, today), [offers, state.lots, today])
  const selectedStores=useMemo(()=>stores.filter(s=>!excluded.includes(s.id)&&(channel==='all'||s.channel===channel)),[stores,excluded,channel])
  const choices = useMemo(() => show ? compareBaskets(needs, selectedStores, quotes, today,priority,confirmedOnly) : null, [needs, selectedStores, quotes, today, show,priority,confirmedOnly])
  const future = useMemo(() => show ? shoppingList(state, addDays(week, 7), today) : [], [show, state, week, today])
  const staples = show ? quotes.filter((offer) => offer.confirmed && isShelfStaple(offer.foodId) &&
    selectedStores.some((store) => store.id === offer.storeId && store.channel === 'delivery' && store.freeDeliveryAt !== null) &&
    future.some((need) => need.foodId === offer.foodId)) : []
  const early = staples.find(({ id }) => id === staple)
  const futureNeed = early && future.find(({ foodId }) => foodId === early.foodId)
  const advance = choices && early && futureNeed && expiry ? choices.options.flatMap((plan) => {
    const result = compareAdvancePurchase(plan, early, futureNeed, capacity, expiry, addDays(week, 13), today)
    return result ? [result] : []
  }).sort((a, b) => b.burdenSaved - a.burdenSaved || b.cashSaved - a.cashSaved)[0] : undefined

  async function saveStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (storePending.current) return
    if(storeChanged||(editing&&!store))return setIssue('店舗の条件が更新されました。入力内容を確認して、最新の条件を読み込んでください。')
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
    storePending.current = true
    setStoreSaving(true)
    try {
      const saved = await commit((latest) => {
        const current = latest.stores ?? []
        if (store && JSON.stringify(current.find((item) => item.id === store.id)) !== JSON.stringify(store)) {
          throw new Error('店舗の条件が更新されました。再選択してください。')
        }
        if (!store && current.length >= 10) throw new Error('店舗は10件まで登録できます。')
        return { state: { ...latest, stores: [...current.filter((item) => item.id !== result.data.id), result.data] }, message: '店舗の条件を保存しました。' }
      })
      if (saved) {
        form.reset()
        markStoreDirty(false)
        setEditing('')
      }
    } finally {
      storePending.current = false
      setStoreSaving(false)
    }
  }

  async function saveOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (offerPending.current) return
    setOfferIssue(null)
    const form = event.currentTarget
    const fields = new FormData(form)
    const item = offerSchema.safeParse({
      id: crypto.randomUUID(), storeId: fields.get('storeId'), foodId: fields.get('food'),
      packGrams: number(fields, 'pack'), price: number(fields, 'price'),
      available: fields.has('available'), confirmed: fields.has('confirmed'),
      checkedOn: fields.get('checkedOn'), until: fields.get('until') || null, source: fields.get('source') || null,
    })
    if (!item.success) {
      const invalidOrder = item.error.issues.find(issue => issue.path[0] === 'until' && issue.code === 'custom')
      return setOfferIssue(invalidOrder ? {until:true,text:invalidOrder.message} :
        {text:'量、税込価格、確認日、有効期限、参照URLを確認してください。'})
    }
    if (item.data.checkedOn > today) return setOfferIssue({text:'価格の確認日は今日以前にしてください。'})
    const matches = (offer: Offer) => samePack(offer, item.data) && offer.checkedOn === item.data.checkedOn
    const previous = offers.filter(matches)
    if (previous.length) {
      const labels = previous.map((offer) => money(offer.price) + (offer.confirmed ? '（確認済み）' : '（推定）')).join('、')
      const next = money(item.data.price) + (item.data.confirmed ? '（確認済み）' : '（推定）')
      if (!window.confirm('同じ店舗・食材・販売単位・確認日に ' + labels + ' の記録があります。' + next + ' で上書きしますか？')) return
    }
    offerPending.current = true
    setOfferSaving(true)
    try {
      const saved = await commit((latest) => {
        const current = latest.priceOffers ?? []
        if (JSON.stringify(current.filter(matches)) !== JSON.stringify(previous)) {
          throw new Error('同じ条件の販売価格が更新されました。再確認してください。')
        }
        const history = current.filter((offer) => !matches(offer))
        if (history.length >= 600) throw new Error('価格履歴が上限に達しています。')
        return { state: { ...latest, priceOffers: [...history, item.data] }, message: '販売価格を保存しました。' }
      })
      if (saved) {form.reset();setOfferHasDraft(false)}
      else setOfferIssue({text:'販売価格を保存できませんでした。入力は保持しています。画面上部の案内を確認して再試行してください。'})
    } finally {
      offerPending.current = false
      setOfferSaving(false)
    }
  }

  function replaceFeedText(text: string) {
    currentFeedText.current = text
    setFeedText(text)
    resetFeedPreview()
  }

  function applyImportedFeed(text: string) {
    const current = currentFeedText.current
    if (current === text) return true
    if (current.trim() && !window.confirm('JSON入力欄に未保存の内容があります。今回の取得・変換結果で置き換えますか？')) return false
    replaceFeedText(text)
    setIssue('')
    return true
  }

  function resetFeedPreview() {
    setFeedPreview([]); setFeedReviewed(false); setFeedConfirmed(false)
  }

  function previewFeed() {
    resetFeedPreview(); setIssue('')
    try {
      if (!stores.some(s => s.id === feedStore)) throw new Error('対象店舗を選択してください。')
      setFeedPreview(parseOfferFeed(feedText, feedStore, today))
    } catch (error) { setIssue(error instanceof SyntaxError ? 'JSONの形式を確認してください。' : error instanceof Error ? error.message : '取込に失敗しました。') }
  }

  async function saveFeed() {
    if (feedLoading || !feedReviewed || !feedPreview.length) return
    setIssue('')
    const saved = await commit(latest => {
      if (!(latest.stores ?? []).some(s => s.id === feedStore)) throw new Error('対象店舗が存在しません。')
      if (feedPreview.some(o => o.storeId !== feedStore || !o.until || o.until < today)) throw new Error('対象店舗と有効期限を再確認してください。')
      return { state: { ...latest, priceOffers: appendOfferFeed(latest.priceOffers ?? [], feedPreview, feedConfirmed) }, message: '販売価格を一括保存しました。' }
    })
    if (saved) replaceFeedText('')
  }

  return <section className="panel">
    <h2>購入先の比較</h2>
    <p>入力した販売価格と購入履歴で、不足食材を買う場合の候補を1〜2店で比較します。購入履歴からの金額と、期限設定がなく確認から14日を超えた価格は推定です。商品代を送料・クーポンの判定基準にします。</p>
    <details>
      <summary>購入先・特売情報を開く</summary>
      <p className="muted">購入先の検索は店舗名で公式サイト・チラシを探すためのリンクです。価格・在庫の自動取得ではありません。</p>
      <ul>{stores.map(s=><li key={s.id}>{s.name}：<a href={purchaseSearchUrl(s.name,'',s.channel==='delivery')} target="_blank" rel="noopener noreferrer">{s.channel==='delivery'?'ネットスーパーを探す':'公式店舗・チラシを探す'}</a></li>)}</ul>
      <p><a href={leafletDirectory} target="_blank" rel="noopener noreferrer">トクバイでスーパーの特売情報を確認</a></p>
      {!stores.length&&<p className="muted">下の「店舗・配送条件を管理」で購入先を登録すると店舗別の検索リンクを表示します。</p>}
    </details>
    <button type="button" onClick={() => setShow((value) => !value)} aria-expanded={show}>{show ? '比較を閉じる' : '価格と手間を比較する'}</button>
    {choices && <div>
      <fieldset>
        <legend>比較条件</legend>
        <label>優先順位<select value={priority} onChange={e=>setPriority(e.currentTarget.value as BasketPriority)}>
          <option value="burden">実質負担（保有ポイントの消費も費用、新規還元を差し引く）</option>
          <option value="cash">今回の現金支払を抑える</option>
          <option value="time">買い物の所要時間を抑える</option>
        </select></label>
        <label>購入方法<select value={channel} onChange={e=>setChannel(e.currentTarget.value as typeof channel)}>
          <option value="all">実店舗・配送・併用</option><option value="store">実店舗のみ</option><option value="delivery">配送のみ</option>
        </select></label>
        <label className="check"><input type="checkbox" checked={confirmedOnly} onChange={e=>setConfirmedOnly(e.currentTarget.checked)}/>確認済み価格だけを比較する</label>
        <details><summary>比較する購入先（{selectedStores.length}件）</summary>
          {stores.filter(s=>channel==='all'||s.channel===channel).map(s=><label className="check" key={s.id}><input type="checkbox" checked={!excluded.includes(s.id)} onChange={e=>{const checked=e.currentTarget.checked;setExcluded(old=>checked?old.filter(id=>id!==s.id):[...old,s.id])}}/>{s.name}{s.channel==='delivery'&&!s.deliveryConfirmed?'（配送条件未確認）':''}</label>)}
          <button type="button" onClick={()=>setExcluded([])}>除外を解除</button>
        </details>
        <p className="muted">確認済み価格で全品を満たす候補を推定価格の候補より先に表示します。その中で指定の優先順位で比較します。所要時間は登録した店ごとの合計です。</p>
      </fieldset>
      {!selectedStores.length&&<p>比較対象の購入先を選択してください。</p>}
      {!needs.length && <p>比較する不足食材がありません。</p>}
      {needs.length > 0 && !choices.options.length && <p>全品が揃い、配送や最低注文額の条件を満たす候補がありません。</p>}
      {choices.missing.length > 0 && <p>選択条件で利用できる価格がない食材 {choices.missing.map((food) => foods[food].name).join('、')}</p>}
      {choices.options.length>0&&<p>比較できた購入先の組み合わせ：{choices.options.length}件（1〜2店）</p>}
      {'truncated' in choices && <p className="muted">候補が多いため、送料・割引の境界を含む一部の組み合わせを比較しています。</p>}
      {choices.options.length > 0 && <p className="muted">登録価格から探索した候補です。購入前に店舗の価格、在庫、配送日時を確認してください。通常の比較には前倒し購入を含めません。</p>}
      <ul className="clean-list">{choices.options.map((plan) => <li key={plan.shops.map(({ store }) => store.id).join(':')} className="comparison">
        <strong>{plan.shops.map(({ store }) => store.name + (store.channel === 'delivery' ? '（配送）' : '（実店舗）')).join(' ＋ ')}</strong>
        <p>{plan.confidence === 'confirmed' ? '確認済み価格' : '推定価格を含む'} ／ 現金支払 {money(plan.cash)} ／ 実質負担 {money(plan.burden)} ／ {plan.minutes}分</p>
        <details>
          <summary>金額の内訳と商品</summary>
          {plan.shops.map((shop) => <section key={shop.store.id}>
            <h3>{shop.store.name}</h3>
            <p><a href={purchaseSearchUrl(shop.store.name,'',shop.store.channel==='delivery')} target="_blank" rel="noopener noreferrer">店舗・購入先を探す</a></p>
            <p>商品代 {money(shop.subtotal)} ／ 送料 {money(shop.delivery)} ／ 割引 {money(shop.coupon)}</p>
            <p>手数料 {money(shop.store.serviceFee)} ／ 会員費 {money(shop.store.extraMembership)} ／ 交通費 {money(shop.store.transport)}</p>
            <p>保有ポイントの使用 {money(shop.pointsUsed)}相当 ／ 新規ポイント {money(shop.earned)}相当</p>
            <ul>{shop.lines.map(({ offer, packs, excess }) => <li key={offer.id}>
              {foods[offer.foodId].name} {offer.packGrams} g × {packs}、{money(offer.price)}／パック
              {' ／ '}{(offer.price * 100 / offer.packGrams).toLocaleString('ja-JP', { maximumFractionDigits: 1 })} 円／100 g
              {excess > 0 && ` ／ 余り ${excess} g`} ／ {offer.confirmed ? '確認' : '推定'} {offer.checkedOn}
              {registeredPriceUrl(offer.source) && <> <a href={registeredPriceUrl(offer.source)} target="_blank" rel="noopener noreferrer">登録した価格の出典</a></>}
              {' ／ '}<a href={purchaseSearchUrl(shop.store.name,foods[offer.foodId].name,shop.store.channel==='delivery')} target="_blank" rel="noopener noreferrer">食材の購入先を探す</a>
            </li>)}</ul>
          </section>)}
        </details>
      </li>)}</ul>
    </div>}
    {choices && staples.length > 0 && <details>
      <summary>翌週使う常備品の前倒しを検討</summary>
      <p>翌週の献立で不足する分だけを対象とします。商品の期限と保管できる量を確認してください。</p>
      <label>確認済みの常備品<select value={staple} onChange={(event) => {
        setStaple(event.currentTarget.value); setExpiry(''); setCapacity(0)
      }}>
        <option value="">選択する</option>
        {staples.map((offer) => <option key={offer.id} value={offer.id}>
          {foods[offer.foodId].name} {offer.packGrams} g／{money(offer.price)} {stores.find((store) => store.id === offer.storeId)?.name}
        </option>)}
      </select></label>
      {early && <>
        <label>商品の期限<input type="date" value={expiry} onChange={(event) => setExpiry(event.currentTarget.value)} /></label>
        <label>保管可能な正味量（g）<input type="number" min="0" value={capacity || ''} onChange={(event) => setCapacity(Number(event.currentTarget.value))} /></label>
        <p>{advance ? `${advance.added.grams} gを前倒しすると、今回の現金支払を${money(advance.cashSaved)}、実質負担を${money(advance.burdenSaved)}抑えられる候補があります。` :
          'この条件で支出と余剰を増やさずに前倒しできる候補はありません。'}</p>
      </>}
    </details>}
    <details>
      <summary>店舗・配送条件を管理</summary>
      <label>編集する店舗<select value={editing} disabled={storeSaving} onChange={changeStore}>
        <option value="">新しい購入先</option>
        {editing&&!latestStore&&<option value={editing}>削除された店舗</option>}
        {stores.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {storeChanged&&<div role="alert"><p>共有データの店舗条件が更新されました。未保存の入力を保持しています。現在の入力では保存できません。</p><button type="button" disabled={storeSaving} onClick={reloadStore}>最新の店舗条件を読み込む</button></div>}
      <form className="stacked-form" key={JSON.stringify(store)} onChange={()=>markStoreDirty(true)} onSubmit={(event) => void saveStore(event)}>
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
        <button type="submit" disabled={storeSaving||storeChanged||Boolean(editing&&!store)}>店舗条件を保存</button>
      </form>
    </details>
    <details>
      <summary>販売価格を登録</summary>
      {!stores.length ? <p>先に店舗または配送先を追加してください。</p> :
        <form className="stacked-form" onChange={()=>{setOfferHasDraft(true);setOfferIssue(null)}} onSubmit={(event) => void saveOffer(event)}>
          <label>販売店<select name="storeId" required>{stores.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>対象食材<select name="food">{foodIds().map((food) => <option key={food} value={food}>{foods[food].name}</option>)}</select></label>
          <div className="two-columns">
            <label>販売単位の可食部（g）<input name="pack" type="number" required min="0.25" step="0.25" max="1000000" /></label>
            <label>販売単位の税込価格（円）<input name="price" type="number" required min="0" max="1000000" /></label>
          </div>
          <label className="check"><input type="checkbox" name="available" defaultChecked />購入可能として扱う</label>
          <label className="check"><input type="checkbox" name="confirmed" />表示・店頭・レシートで価格を確認済み</label>
          <label>価格の確認日<input name="checkedOn" type="date" required max={today} defaultValue={today} /></label>
          <label>販売価格の期限（任意）<input name="until" type="date" aria-invalid={offerIssue?.until||undefined} aria-describedby={offerIssue?.until?offerIssueId:undefined} /></label>
          {offerIssue?.until&&<p id={offerIssueId} className="notice error" role="alert">{offerIssue.text}</p>}
          <label>価格の出典URL（任意）<input name="source" type="url" maxLength={2048} /></label>
          <p className="muted">商品・特売ページの実際のURLを登録してください。検索結果やトップページだけでは記録した価格の根拠にならない場合があります。</p>
          {offerIssue&&!offerIssue.until&&<p className="notice error" role="alert">{offerIssue.text}</p>}
          <button type="submit" disabled={offerSaving}>{offerSaving ? '保存中…' : '販売価格を保存'}</button>
        </form>}
      {offers.length > 0 && <details>
        <summary>最近の価格履歴</summary>
        <ul>{[...offers].reverse().slice(0, 12).map((offer) => <li key={offer.id}>
          {offer.checkedOn} {stores.find(({ id }) => id === offer.storeId)?.name} {foods[offer.foodId].name} {offer.packGrams} g／{money(offer.price)}（{offer.confirmed ? '確認済み' : '推定'}{offer.until && `、期限 ${offer.until}`}）
          {registeredPriceUrl(offer.source)&&<> ／ <a href={registeredPriceUrl(offer.source)} target="_blank" rel="noopener noreferrer">登録した価格の出典</a></>}
        </li>)}</ul>
      </details>}
    </details>
    <details>
      <summary>許諾済みの特売価格データを一括取込</summary>
      <p>利用許可のあるJSONのみ。店舗別の税込価格・可食部・期限・在庫条件を確認してください。自動収集は行いません。</p>
      <label>対象店舗<select value={feedStore} onChange={e => {
        const input=e.currentTarget
        const next=input.value
        if(next===feedStore)return
        const draftForStore=Boolean(feedStore&&currentFeedText.current.trim())
        if((draftForStore||textSourceDirty||urlSourceDirty)&&
          !window.confirm('現在の店舗に紐づく未保存の取込入力（商品情報・取得URL・JSON）を破棄して、対象店舗を切り替えますか？')){
          input.value=feedStore
          return
        }
        setTextSourceDirty(false);setUrlSourceDirty(false);setFeedStore(next);setIssue('')
        if(feedStore)replaceFeedText('')
        else resetFeedPreview()
      }}>
        <option value="">選択する</option>
        {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      {feedStore && <OfferFeedUrl key={'url:'+feedStore} onText={applyImportedFeed} onDraftChange={setUrlSourceDirty} onLoadingChange={setFeedLoading} />}
      {feedStore && <OfferTextImport key={'text:'+feedStore} storeId={feedStore} today={today} onText={applyImportedFeed} onDraftChange={setTextSourceDirty} />}
      <label>JSONデータ<textarea rows={5} maxLength={100000} value={feedText} onChange={e => replaceFeedText(e.currentTarget.value)} /></label>
      <details><summary>形式と食材IDを確認</summary>
        <pre>{JSON.stringify([{ foodId: 'tofu', packGrams: 150, price: 98, available: true, checkedOn: today, until: today, source: 'https://example.com/' }], null, 2)}</pre>
        <p>上記は架空の価格・出典です。実データに置き換えてください。</p>
        <ul>{foodIds().map(id => <li key={id}>{id}：{foods[id].name}</li>)}</ul>
      </details>
      <button type="button" onClick={previewFeed} disabled={!feedStore || !feedText.trim()}>取込内容を確認</button>
      {feedPreview.length > 0 && <>
        <ul>{feedPreview.map(o => <li key={o.id}>{foods[o.foodId].name} {o.packGrams} g／{money(o.price)}（{o.available ? '購入可能' : '購入不可'}、確認日 {o.checkedOn}、期限 {o.until}） {o.source && <a href={o.source} target="_blank" rel="noreferrer">出典</a>}</li>)}</ul>
        <label className="check"><input type="checkbox" checked={feedReviewed} onChange={e => setFeedReviewed(e.currentTarget.checked)} />利用許可・対象店舗・販売条件を確認した</label>
        <label className="check"><input type="checkbox" checked={feedConfirmed} onChange={e => setFeedConfirmed(e.currentTarget.checked)} />全件の価格を確認済みとして登録する（未選択は推定）</label>
        {feedLoading && <p role="status">JSONを取得中です。取得が終了してから一括保存してください。</p>}
        <button type="button" disabled={feedLoading||!feedReviewed} onClick={() => void saveFeed()}>確認した価格を一括保存</button>
      </>}
    </details>
    {issue && <p role="alert">{issue}</p>}
  </section>
}

function samePack(first: Offer, second: Offer) {
  return first.storeId === second.storeId && first.foodId === second.foodId && first.packGrams === second.packGrams
}
