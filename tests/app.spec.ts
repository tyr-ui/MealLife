import { expect, test } from '@playwright/test'
import { preview } from 'vite'

const date = new Date('2026-11-23T10:00:00Z')

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(date)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '今日の食卓' })).toBeVisible()
})

test('個別予定、献立、購入、調理、食事記録と取消を操作できる', async ({ page }) => {
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('メンバー2の予定').selectOption('out')
  await expect(page.getByText('確定 1 人前')).toBeVisible()
  await page.getByLabel('メンバー1の予定').selectOption('unsure')
  await expect(page.getByText('確定 0 人前')).toBeVisible()
  await expect(page.getByText('未確定の予備 1 人前')).toBeVisible()
  await page.getByLabel('メンバー1の予定').selectOption('late')
  await expect(page.getByText('遅い帰宅分は', { exact: false })).toBeVisible()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByText('週間献立を見る').click()
  await expect(page.getByRole('button', { name: '夕食 · 納豆ごはんとトマト' })).toBeVisible()
  await page.getByText('週間献立を見る').click()
  await page.getByRole('button', { name: '料理を固定' }).click()
  await expect(page.getByRole('button', { name: '別の料理を提案' })).toBeDisabled()
  await page.getByRole('button', { name: '調理完了・在庫を減らす' }).click()
  await expect(page.getByRole('alert')).toContainText('在庫不足')

  const navigation = page.getByRole('navigation')
  await navigation.getByRole('button', { name: '買い物' }).click()
  const purchaseButtons = page.getByRole('button', { name: /を購入済みにする/ })
  await expect(purchaseButtons).toHaveCount(4)
  while (await purchaseButtons.count()) {
    const button = purchaseButtons.first()
    const name = await button.getAttribute('aria-label')
    await button.click()
    await expect(page.getByRole('button', { name: name ?? '' })).toHaveCount(0)
  }
  await expect(page.getByText('この週の献立・追加予定に不足食材はありません。')).toBeVisible()
  await navigation.getByRole('button', { name: '冷蔵庫' }).click()
  await expect(page.getByText('納豆（たれなし）')).toBeVisible()

  await navigation.getByRole('button', { name: '献立', exact: true }).click()
  await page.getByRole('button', { name: '調理完了・在庫を減らす' }).click()
  await expect(page.getByText('調理済み', { exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: 'メンバー1' }).click()
  await expect(page.getByRole('checkbox', { name: 'メンバー1' })).toBeChecked()
  await navigation.getByRole('button', { name: '栄養' }).click()
  await expect(page.getByText('記録カバー率 100%')).toBeVisible()
  await expect(page.getByRole('table', { name: '週間の栄養量（概算）' }).getByRole('row', { name: /エネルギー/ })).toContainText('kcal')
  await expect(page.getByRole('table', { name: '記録・予定・設定目標（概算）' })).toBeVisible()
  expect(await page.getByRole('table', { name: '記録・予定・設定目標（概算）' }).evaluate(el=>{const weekly=Array.from(document.querySelectorAll('table')).find(t=>t.caption?.textContent==='週間の栄養量（概算）');return Boolean(weekly&&(el.compareDocumentPosition(weekly)&Node.DOCUMENT_POSITION_FOLLOWING))})).toBe(true)
  await expect(page.getByRole('table', { name: '記録・予定・設定目標（概算）' }).getByRole('row', { name: /エネルギー/ })).toContainText('kcal')
  await page.getByRole('combobox', { name: 'メンバー', exact: true }).selectOption('m2')
  await expect(page.getByText('記録カバー率 0%')).toBeVisible()
  await page.reload()
  await expect(page.getByText('納豆ごはんとトマト')).toBeVisible()
  await navigation.getByRole('button', { name: '献立', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'メンバー1' })).toBeChecked()
  await page.getByRole('checkbox', { name: 'メンバー1' }).click()
  await expect(page.getByRole('checkbox', { name: 'メンバー1' })).not.toBeChecked()
  await page.getByRole('button', { name: '調理を取り消す' }).click()
  await expect(page.getByText('調理を取り消し、使用分を在庫へ戻しました。')).toBeVisible()
  await navigation.getByRole('button', { name: '冷蔵庫' }).click()
  await page.getByRole('button', { name: '常温' }).click()
  await expect(page.getByText('150 g（概算）')).toBeVisible()
})

test('狭い画面に収まり、キーボードで移動できる', async ({ page }) => {
  const nav = page.getByRole('navigation')
  await expect(nav.getByRole('button')).toHaveCount(5)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: '本文へ移動' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  for (const tab of ['献立', '買い物', '冷蔵庫', '栄養']) {
    await nav.getByRole('button', { name: tab, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: tab })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
    expect(await nav.getByRole('button', { name: tab }).evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  }
})

test('保存が保留中は画面移動とヘルスケアのショートカットを抑止する',async({page})=>{
  const nav=page.getByRole('navigation')
  await nav.getByRole('button',{name:'冷蔵庫',exact:true}).click()
  await page.getByRole('button',{name:/在庫追加/}).click()
  await page.getByRole('combobox',{name:'食材',exact:true}).selectOption('egg')
  await page.getByLabel('正味の数量（g）').fill('150')
  // Keep an earlier real IndexedDB transaction active until the test releases it.
  // This queues the app write without replacing the application's commit code.
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const request=indexedDB.open('meallife-local',1)
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction('household','readwrite')
      const store=tx.objectStore('household')
      let hold=true
      document.addEventListener('test-release-stock-write',()=>{hold=false},{once:true})
      tx.oncomplete=()=>db.close()
      tx.onabort=()=>db.close()
      const loop=()=>{
        const get=store.get('state')
        get.onsuccess=()=>{if(hold)loop()}
      }
      loop();resolve()
    }
  }))
  try{
    await page.getByRole('button',{name:'在庫を保存',exact:true}).click()
    await expect(page.getByText('端末に保存中…',{exact:true})).toBeVisible()
    await expect(nav.getByRole('button',{name:'ホーム',exact:true})).toBeDisabled()
    await expect(page.getByRole('button',{name:'設定',exact:true})).toBeDisabled()
    await expect(page.getByRole('button',{name:'MealLifeのホーム',exact:true})).toBeDisabled()
    await page.evaluate(()=>{location.hash='health-import'})
    await expect.poll(()=>page.evaluate(()=>location.hash)).toBe('')
    await expect(page.getByLabel('正味の数量（g）')).toHaveValue('150')
  }finally{
    await page.evaluate(()=>document.dispatchEvent(new Event('test-release-stock-write')))
  }
  await expect(page.getByText('150 g（概算）',{exact:true})).toBeVisible()
  await expect(nav.getByRole('button',{name:'ホーム',exact:true})).toBeEnabled()
  await nav.getByRole('button',{name:'ホーム',exact:true}).click()
  await expect(page.getByRole('heading',{name:'今日の食卓'})).toBeVisible()
})

test('JSONの形式検証、書き出し、復元を端末で行える', async ({ page }) => {
  await page.getByRole('button', { name: '設定', exact: true }).click()
  const input = page.getByLabel('JSONを読み込む')
  await input.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('broken') })
  await expect(page.getByRole('alert')).toContainText('JSONファイル')
  await page.getByLabel('メンバー1の表示名').fill('テスト')
  await page.getByRole('button', { name: '世帯設定を保存' }).click()
  await expect(page.getByText('テストの除外設定')).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'JSONを書き出す' }).click()
  const backup = await downloaded
  expect(backup.suggestedFilename()).toBe('MealLife-2026-11-23.json')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'この端末のデータを削除' }).click()
  await expect(page.getByText('メンバー1の除外設定')).toBeVisible()
  page.once('dialog', (dialog) => void dialog.accept())
  await input.setInputFiles((await backup.path())!)
  await expect(page.getByText('データを復元しました。')).toBeVisible()
  await expect(page.getByText('テストの除外設定')).toBeVisible()
})

test('初回オンライン起動後はオフラインで再読込と保存ができる', async ({ page }) => {
  // Shut down the origin itself so the service worker must serve the application.
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  try {
    const address = server.httpServer.address()
    if (!address || typeof address === 'string') throw new Error('Preview has no TCP address')
    await page.goto(`http://127.0.0.1:${address.port}/`)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  } finally {
    await server.close()
  }
  await page.reload()
  await expect(page.getByRole('heading', { name: '今日の食卓' })).toBeVisible()
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByRole('button', { name: '週の空き枠を提案' }).click()
  await expect(page.getByText('7 食に料理を提案しました。候補なし 0 食。')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '今日の食卓' })).toBeVisible()
  await expect(page.getByText('料理は未選択')).toHaveCount(0)
})

test('来客の材料確認後だけ購入の対象になり、人数変更で再確認する', async ({ page }) => {
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('来客の追加分').selectOption('1')
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  const approval = page.getByRole('checkbox', { name: /来客全員に/ })
  await expect(approval).toBeVisible()
  await expect(page.getByRole('button', { name: /調理完了/ })).toHaveCount(0)
  await approval.click()
  await expect(page.getByRole('button', { name: /調理完了/ })).toBeVisible()
  await page.getByLabel('来客の追加分').selectOption('2')
  await expect(approval).not.toBeChecked()
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await expect(page.getByRole('button', { name: /を購入済みにする/ })).toHaveCount(0)
})

test('主菜と主食を組み合わせ、URL参照と画像を保存できる', async ({ page }) => {
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('salmon-shio')
  await page.getByLabel('主食').selectOption('plain-rice')
  await expect(page.getByText(/合計19分/)).toBeVisible()
  await page.getByText('材料と作り方').click()
  await expect(page.getByText(/75℃で1分間/)).toBeVisible()
  await page.getByRole('checkbox', { name: 'お気に入り' }).click()
  await expect(page.getByRole('checkbox', { name: 'お気に入り' })).toBeChecked()
  await page.getByText('新しい参照先を登録').click()
  await page.getByLabel('料理名', { exact: true }).fill('参照レシピの例')
  await page.getByLabel('参照URL').fill('https://example.com/recipe')
  const referenceForm = page.locator('form').filter({has:page.getByRole('button',{name:'参照先を保存'})})
  await page.getByLabel('完成イメージ（任意）').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('invalid image')})
  await page.getByRole('button', { name: '参照先を保存' }).click()
  await expect(referenceForm.getByRole('alert')).toContainText('画像の内容が形式と一致しません')
  await expect(referenceForm.getByLabel('料理名',{exact:true})).toHaveValue('参照レシピの例')
  await expect(referenceForm.getByLabel('参照URL')).toHaveValue('https://example.com/recipe')
  await expect(referenceForm.getByRole('button',{name:'参照先を保存'})).toBeEnabled()
  await expect(page.getByRole('link',{name:'参照レシピの例'})).toHaveCount(0)
  await page.getByLabel('完成イメージ（任意）').setInputFiles('public/icon-192.png')
  await page.getByRole('button', { name: '参照先を保存' }).click()
  await expect(page.getByRole('link', { name: '参照レシピの例' })).toHaveAttribute('href', 'https://example.com/recipe')
  await expect(page.getByRole('img', { name: '参照レシピの例の完成イメージ' })).toBeVisible()
})

test('曜日テンプレートと栄養目標、包装単位の在庫を設定できる', async ({ page }) => {
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByText('曜日別食事テンプレート').click()
  await page.getByLabel('通常の予定').selectOption('out')
  await page.getByRole('button', { name: '曜日テンプレートを保存' }).click()
  await expect(page.getByText('曜日テンプレートを保存しました。')).toBeVisible()
  await page.getByText('1日当たりの栄養目標').click()
  await page.getByRole('combobox', { name: '年齢区分' }).selectOption('75歳以上')
  await page.getByRole('combobox', { name: '基準表の性別' }).selectOption('女性')
  await page.getByRole('button', { name: '空欄に参考値を入れる' }).click()
  await expect(page.getByLabel('食物繊維の下限')).toHaveValue('17')
  await page.getByLabel('食塩相当量の上限').fill('6')
  await page.getByRole('button', { name: '栄養目標を保存' }).click()
  await page.getByRole('button', { name: '栄養', exact: true }).click()
  await expect(page.getByText('食塩相当量 6 g以下')).toBeVisible()
  await page.getByRole('button', { name: '献立', exact: true }).click()
  await expect(page.getByLabel('メンバー1の予定')).toHaveValue('out')
  await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
  await page.getByRole('button', { name: /在庫追加/ }).click()
  await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('egg')
  await page.getByLabel('数量の単位').selectOption('個')
  await page.getByLabel('正味の数量（個）').fill('3')
  await page.getByLabel('1 個当たりの可食部（g）').fill('50')
  await page.getByRole('button', { name: '在庫を保存' }).click()
  await expect(page.getByText('150 g（概算）')).toBeVisible()
})

test('販売条件と実売価格を入力し、購入候補と購入実績を区別する', async ({ page }) => {
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('店舗・配送条件を管理', { exact: true }).click()
  await page.getByLabel('店舗・ネットスーパー名').fill('テスト店舗')
  await page.getByLabel('交通費（円）').fill('40')
  await page.getByRole('button', { name: '店舗条件を保存' }).click()
  await expect(page.getByText('店舗の条件を保存しました。')).toBeVisible()
  await page.getByText('購入先・特売情報を開く', { exact: true }).click()
  const storeLink = page.getByRole('link', { name: '公式店舗・チラシを探す', exact: true })
  await expect(storeLink).toBeVisible()
  expect(new URL((await storeLink.getAttribute('href'))!).searchParams.get('q')).toContain('テスト店舗')
  await expect(page.getByRole('link', { name: 'トクバイでスーパーの特売情報を確認' })).toHaveAttribute('href', 'https://tokubai.co.jp/business_categories/supermarket')
  await page.getByText('販売価格を登録', { exact: true }).click()
  for (const food of ['rice', 'natto', 'tomato', 'soy']) {
    await page.getByRole('combobox', { name: '対象食材' }).selectOption(food)
    await page.getByLabel('販売単位の可食部（g）').fill('300')
    await page.getByLabel('販売単位の税込価格（円）').fill('100')
    await page.getByRole('checkbox', { name: '表示・店頭・レシートで価格を確認済み' }).check()
    await page.getByRole('button', { name: '販売価格を保存' }).click()
    await expect(page.getByLabel('販売単位の税込価格（円）')).toHaveValue('')
  }
  await page.getByRole('button', { name: '価格と手間を比較する' }).click()
  await expect(page.getByText(/確認済み価格 ／ 現金支払 440円/)).toBeVisible()
  await page.getByRole('button', { name: 'パックごはんを購入済みにする' }).click()
  await page.getByText('2026-11-23 パックごはん', { exact: true }).click()
  const historyPrice=page.getByLabel('実際に支払った商品代（税込円）')
  await historyPrice.fill('168')
  page.once('dialog',async dialog=>{expect(dialog.message()).toContain('未保存');await dialog.dismiss()})
  await page.getByRole('button',{name:'次の週',exact:true}).click()
  await expect(historyPrice).toHaveValue('168')
  await page.locator('form').filter({has:page.getByRole('button',{name:'購入実績を保存',exact:true})}).locator('select[name="store"]').selectOption({label:'テスト店舗'})
  await page.getByRole('button', { name: '購入実績を保存' }).click()
  await expect(page.getByText(/入力済みの食材支出 168円/)).toBeVisible()
  await page.getByText('共通家計簿へレシート情報を渡す',{exact:true}).click()
  const handoff=page.getByRole('group',{name:'レシートに対応する購入記録'})
  await handoff.getByRole('checkbox').check()
  const selectedSummary=page.getByText('選択中 1件 ／ 食費小計 168円',{exact:true})
  await expect(selectedSummary).toBeVisible()
  await page.getByRole('button',{name:'購入記録の選択をすべて解除'}).click()
  await expect(handoff.getByRole('checkbox')).not.toBeChecked()
  await expect(selectedSummary).toHaveCount(0)
  await handoff.getByRole('checkbox').check()
  await expect(selectedSummary).toBeVisible()
  const receiptTotal=page.getByLabel('元のレシートの支払総額（税込円）')
  await receiptTotal.fill('200')
  for(const name of ['設定','次の週']){
    page.once('dialog',async dialog=>{expect(dialog.message()).toContain('家計簿連携入力');await dialog.dismiss()})
    await page.getByRole('button',{name,exact:true}).click()
    await expect(receiptTotal).toHaveValue('200')
    await expect(handoff.getByRole('checkbox')).toBeChecked()
  }
  await page.getByRole('checkbox',{name:'元のレシートで日付・店舗・税込支払総額・値引き後の食費内訳を確認した'}).check()
  const copy=page.getByRole('button',{name:'家計簿連携データを一括コピー'})
  await expect(copy).toBeVisible()
  const ledgerLink=page.getByRole('link',{name:'家計簿のレシート受付を開く（別画面）'})
  await expect(ledgerLink).toHaveAttribute('href','https://futarikakeibo-f281b.web.app/#receipt-import')
  await expect(ledgerLink).toHaveAttribute('target','_blank')
  await expect(ledgerLink).toHaveAttribute('rel','noopener noreferrer')
  await receiptTotal.fill('201')
  await expect(ledgerLink).toHaveCount(0)
  await expect(copy).toHaveCount(0)
  await receiptTotal.fill('200')
  await page.getByRole('checkbox',{name:'元のレシートで日付・店舗・税込支払総額・値引き後の食費内訳を確認した'}).check()
  await expect(ledgerLink).toBeVisible()
  await expect(page.getByLabel('一括連携用データ')).toBeHidden()
  await expect(page.getByRole('button',{name:'日付・支払総額をコピー',exact:true})).toBeHidden()
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied')}}}))
  await copy.click()
  await expect(page.getByLabel('一括連携用データ')).toBeVisible()
  await expect(page.getByLabel('一括連携用データ')).toHaveValue(/合計 200円/)
  await page.getByText('個別コピー・旧方式',{exact:true}).click()
  await expect(page.getByRole('button',{name:'日付・支払総額をコピー',exact:true})).toBeVisible()
  page.once('dialog',async dialog=>{expect(dialog.message()).toContain('家計簿連携入力');await dialog.dismiss()})
  await page.getByRole('button',{name:'設定',exact:true}).click()
  await expect(receiptTotal).toHaveValue('200')
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}}))
  await copy.click()
  await expect(page.getByText('日付・店舗・支払総額・食費内訳をコピーしました。 家計簿への登録は未確認です。',{exact:true})).toBeVisible()
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise(resolve=>{(window as unknown as {finishHandoffCopy:()=>void}).finishHandoffCopy=()=>resolve(undefined)})}}))
  await copy.click()
  await page.waitForFunction(()=>typeof (window as unknown as {finishHandoffCopy?:()=>void}).finishHandoffCopy==='function')
  const shoppingCopy=page.getByRole('button',{name:/買い物リストをコピー（/})
  await expect(shoppingCopy).toBeDisabled()
  await expect(copy).toBeDisabled()
  await expect(ledgerLink).toHaveCount(0)
  await expect(page.getByRole('button',{name:'日付・支払総額をコピー',exact:true})).toHaveCount(0)
  await receiptTotal.fill('201')
  await expect(copy).toHaveCount(0)
  await page.getByRole('checkbox',{name:'元のレシートで日付・店舗・税込支払総額・値引き後の食費内訳を確認した'}).check()
  await expect(copy).toBeDisabled()
  await expect(ledgerLink).toHaveCount(0)
  await page.evaluate(async()=>{(window as unknown as {finishHandoffCopy:()=>void}).finishHandoffCopy();await Promise.resolve()})
  await expect(copy).toBeEnabled()
  await expect(shoppingCopy).toBeEnabled()
  await expect(ledgerLink).toBeVisible()
  await expect(page.getByText(/家計簿への登録は未確認です。/)).toHaveCount(0)
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise(resolve=>{(window as unknown as {finishShoppingCopy:()=>void}).finishShoppingCopy=()=>resolve(undefined)})}}))
  await shoppingCopy.click()
  await page.waitForFunction(()=>typeof (window as unknown as {finishShoppingCopy?:()=>void}).finishShoppingCopy==='function')
  await expect(shoppingCopy).toBeDisabled()
  await expect(copy).toBeDisabled()
  await expect(ledgerLink).toHaveCount(0)
  await page.evaluate(async()=>{(window as unknown as {finishShoppingCopy:()=>void}).finishShoppingCopy();await Promise.resolve()})
  await expect(copy).toBeEnabled()
  await expect(shoppingCopy).toBeEnabled()
  await expect(ledgerLink).toBeVisible()
  await expect(page.getByText('買い物リストをコピーしました。',{exact:true})).toBeVisible()
  await expect(page.getByText(/家計簿への登録は未確認です。/)).toHaveCount(0)
  page.once('dialog',async dialog=>{expect(dialog.message()).toContain('家計簿連携入力');await dialog.dismiss()})
  await page.getByRole('button',{name:'設定',exact:true}).click()
  await expect(receiptTotal).toHaveValue('201')
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}}))
  await copy.click()
  const receiptCopied=page.getByText(/家計簿への登録は未確認です。/)
  const shoppingCopied=page.getByText('買い物リストをコピーしました。',{exact:true})
  await expect(receiptCopied).toBeVisible()
  await expect(shoppingCopied).toHaveCount(0)
  await shoppingCopy.click()
  await expect(shoppingCopied).toBeVisible()
  await expect(receiptCopied).toHaveCount(0)
  page.once('dialog',async dialog=>{expect(dialog.message()).toContain('家計簿連携入力');await dialog.dismiss()})
  await page.getByRole('button',{name:'設定',exact:true}).click()
  await expect(receiptTotal).toHaveValue('201')
  await copy.click()
  await expect(receiptCopied).toBeVisible()
  await expect(shoppingCopied).toHaveCount(0)
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied')}}}))
  await shoppingCopy.click()
  await expect(page.getByText('コピーできませんでした。下の欄から手動でコピーしてください。',{exact:true})).toBeVisible()
  await expect(receiptCopied).toHaveCount(0)
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}}))
  await copy.click()
  await expect(receiptCopied).toBeVisible()
  await expect(page.getByText('コピーできませんでした。下の欄から手動でコピーしてください。',{exact:true})).toHaveCount(0)
  const prompts:string[]=[]
  const capture=async(dialog:import('@playwright/test').Dialog)=>{prompts.push(dialog.message());await dialog.dismiss()}
  page.on('dialog',capture)
  await page.getByRole('button',{name:'設定',exact:true}).click()
  await expect(page.getByRole('heading',{name:'買い物',exact:true})).toHaveCount(0)
  expect(prompts).toEqual([])
  page.off('dialog',capture)

})


test('未保存の在庫を画面移動・編集切替・閉じる操作で保護する',async({page})=>{
  const nav=page.getByRole('navigation')
  await nav.getByRole('button',{name:'冷蔵庫',exact:true}).click()
  await page.getByRole('button',{name:/在庫追加/}).click()
  await page.getByRole('combobox',{name:'食材',exact:true}).selectOption('egg')
  await page.getByLabel('正味の数量（g）').fill('150')
  page.once('dialog',dialog=>void dialog.dismiss())
  await nav.getByRole('button',{name:'ホーム',exact:true}).click()
  await expect(page.getByLabel('正味の数量（g）')).toHaveValue('150')
  page.once('dialog',dialog=>void dialog.dismiss())
  await page.getByRole('button',{name:'閉じる',exact:true}).click()
  await expect(page.getByLabel('正味の数量（g）')).toHaveValue('150')
  await page.getByRole('button',{name:'在庫を保存',exact:true}).click()
  await expect(page.getByText('150 g（概算）',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:/在庫追加/}).click()
  await page.getByLabel('正味の数量（g）').fill('200')
  page.once('dialog',dialog=>void dialog.dismiss())
  await page.getByRole('button',{name:/の在庫を編集$/}).first().click()
  await expect(page.getByLabel('正味の数量（g）')).toHaveValue('200')
  page.once('dialog',dialog=>void dialog.accept())
  await page.getByRole('button',{name:'閉じる',exact:true}).click()
  await expect(page.getByLabel('正味の数量（g）')).toHaveCount(0)
  await nav.getByRole('button',{name:'ホーム',exact:true}).click()
  await expect(page.getByRole('heading',{name:'今日の食卓'})).toBeVisible()
})


test('在庫検索で保存場所をまたぎ絞り込み、解除で元の一覧へ戻る', async ({ page }) => {
  await page.getByRole('navigation').getByRole('button', { name: '冷蔵庫', exact: true }).click()
  const add = page.getByRole('button', { name: '＋ 在庫追加', exact: true })
  await add.click()
  await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('tomato')
  await page.getByRole('combobox', { name: '保存場所', exact: true }).selectOption('冷凍')
  await page.getByLabel('正味の数量（g）').fill('150')
  await page.getByRole('button', { name: '在庫を保存', exact: true }).click()
  const edit = page.getByRole('button', { name: 'トマトの在庫を編集', exact: true })
  await expect(edit).toBeVisible()
  await expect(page.getByRole('group', { name: '保存場所' }).getByRole('button', { name: '冷凍' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: '保存場所' }).getByRole('button', { name: '冷蔵' }).click()
  await expect(edit).toHaveCount(0)

  const search = page.getByRole('searchbox', { name: '在庫の食材名を検索' })
  await search.fill('  とまと  ')
  await expect(edit).toBeVisible()
  await expect(edit.locator('..')).toContainText('冷凍 ／ 150 g')
  await edit.click()
  await expect(page.getByLabel('正味の数量（g）')).toHaveValue('150')
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await search.fill('存在しない食材')
  await expect(page.getByText('一致する在庫はありません。')).toBeVisible()
  await page.getByRole('button', { name: '在庫検索をクリア' }).click()
  await expect(page.getByRole('group', { name: '保存場所' }).getByRole('button', { name: '冷蔵' })).toHaveAttribute('aria-pressed', 'true')
  await expect(edit).toHaveCount(0)
  await search.fill('存在しない食材')
  await add.click()
  await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('rice')
  await page.getByLabel('正味の数量（g）').fill('150')
  await page.getByRole('button', { name: '在庫を保存', exact: true }).click()
  await expect(search).toHaveValue('')
  const rice=page.getByRole('button',{name:'パックごはんの在庫を編集',exact:true})
  await expect(rice).toBeVisible()
  await expect(page.getByRole('group',{name:'保存場所'}).getByRole('button',{name:'常温'})).toHaveAttribute('aria-pressed','true')
  await search.fill('ごはん')
  await rice.click()
  await page.getByRole('combobox',{name:'保存場所',exact:true}).selectOption('冷凍')
  await page.getByRole('button',{name:'在庫を保存',exact:true}).click()
  await expect(search).toHaveValue('ごはん')
  await expect(rice.locator('..')).toContainText('冷凍 ／ 150 g')
  const riceRow=rice.locator('..')
  await riceRow.getByText('在庫の目安を変更',{exact:true}).click()
  await rice.click()
  await page.getByLabel('正味の数量（g）').fill('180')
  await expect(riceRow.getByRole('button',{name:'なし',exact:true})).toBeDisabled()
  await expect(riceRow.getByText('この在庫は編集中です。数量は編集欄で変更してください。')).toBeVisible()
  page.once('dialog',dialog=>void dialog.accept())
  await page.getByRole('button',{name:'閉じる',exact:true}).click()
  await riceRow.getByRole('button',{name:'なし',exact:true}).click()
  await expect(page.getByText(/パックごはん（冷凍）の在庫を0 g（概算）に更新しました。/)).toBeVisible()
  await expect(rice).toHaveCount(0)
  await page.getByRole('checkbox',{name:'0 gのロットを表示'}).check()
  await expect(rice).toBeVisible()
  await expect(riceRow).toContainText('冷凍 ／ 0 g（概算）')
})

test('レシートの再抽出失敗・取消時に未保存の購入金額を保護する', async ({ page }) => {
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByRole('button', { name: 'パックごはんを購入済みにする' }).click()
  await page.getByText('2026-11-23 パックごはん', { exact: true }).click()
  const amount = page.getByLabel('実際に支払った商品代（税込円）')
  await amount.fill('168')
  await page.getByText('レシートの認識テキストから金額を入力', { exact: true }).click()
  const raw = page.getByLabel('商品名と金額の認識テキスト')
  const analyse = page.getByRole('button', { name: '金額候補を抽出' })
  await raw.fill('金額不明')
  await analyse.click()
  await expect(raw).toHaveValue('金額不明')
  await expect(amount).toHaveValue('168')
  await raw.fill('豆腐 98円')
  await analyse.click()
  await expect(raw).toHaveValue('')
  await expect(amount).toHaveValue('168')
  await expect(page.getByText('豆腐 ／ 98円（候補）')).toBeVisible()
  await raw.fill('豆腐 108円')
  page.once('dialog', dialog => void dialog.dismiss())
  await analyse.click()
  await expect(raw).toHaveValue('豆腐 108円')
  await expect(amount).toHaveValue('168')
  await expect(page.getByText('豆腐 ／ 98円（候補）')).toBeVisible()
  const clear = page.getByRole('button', { name: '認識内容・レシートから反映した金額を消去' })
  page.once('dialog', dialog => void dialog.dismiss())
  await clear.click()
  await expect(raw).toHaveValue('豆腐 108円')
  await expect(amount).toHaveValue('168')
  page.once('dialog', dialog => void dialog.accept())
  await analyse.click()
  await expect(raw).toHaveValue('')
  await expect(amount).toHaveValue('168')
  await expect(page.getByText('豆腐 ／ 108円（候補）')).toBeVisible()
})


test('1食の組み合わせ提案は料理を選択し固定中は実行できない',async({page})=>{
 await page.getByRole('button',{name:'献立を開く'}).click();
 const suggest=page.getByRole('button',{name:'1食の組み合わせを提案',exact:true});
 await expect(suggest).toBeEnabled();
 await suggest.click();
 await expect(page.getByLabel('主菜・一皿料理')).not.toHaveValue('');
 await page.getByRole('button',{name:'料理を固定',exact:true}).click();
 await expect(suggest).toBeDisabled();
 await page.getByRole('button',{name:'固定を解除',exact:true}).click();
 await expect(suggest).toBeEnabled();
 const primary=page.getByLabel('主菜・一皿料理');
 const previous=await primary.inputValue();
 let prompted=false;
 page.once('dialog',dialog=>{prompted=true;return dialog.dismiss()});
 await suggest.click();
 expect(prompted).toBe(true);
 await expect(primary).toHaveValue(previous);
 page.once('dialog',dialog=>dialog.accept());
 await suggest.click();
 await expect(primary).not.toHaveValue('');
});

test('登録済み食材を直接指定し料理検索条件を一括解除できる',async({page})=>{
 await page.getByRole('button',{name:'冷蔵庫',exact:true}).click();
 await page.getByRole('button',{name:/在庫追加/}).click();
 await page.getByRole('combobox',{name:'食材',exact:true}).selectOption('egg');
 await page.getByLabel('数量の単位').selectOption('個');
 await page.getByLabel('正味の数量（個）').fill('3');
 await page.getByLabel('1 個当たりの可食部（g）').fill('50');
 await page.getByRole('button',{name:'在庫を保存'}).click();
 await page.getByRole('button',{name:'献立',exact:true}).click();
 await page.getByText('冷蔵庫・食材から料理を探す',{exact:true}).click();
 const quick=page.getByRole('group',{name:'登録済みの食材から選ぶ'}).getByRole('button',{name:/を使う$/}).first();
 const name=(await quick.innerText()).replace(/ を使う$/,'');
 await quick.click();
 await expect(page.getByRole('button',{name:name+' ×',exact:true})).toBeVisible();
 await page.getByLabel('内蔵料理の名前').fill('架空');
 await page.getByLabel('登録済みの在庫だけで作れる料理').check();
 await page.getByRole('button',{name:'料理検索の条件をすべて解除'}).click();
 await expect(page.getByLabel('内蔵料理の名前')).toHaveValue('');
 await expect(page.getByLabel('登録済みの在庫だけで作れる料理')).not.toBeChecked();
 await expect(page.getByRole('button',{name:name+' ×',exact:true})).toHaveCount(0);
 await expect(quick).toBeVisible();
});

test('買い物リストで実際の購入量と金額を登録できる',async({page})=>{
 await page.getByRole('button',{name:'献立を開く'}).click();
 await page.getByLabel('主菜・一皿料理').selectOption('natto-rice');
 await page.getByRole('button',{name:'買い物',exact:true}).click();
 const row=page.locator('li.summary-row').filter({has:page.getByRole('button',{name:'パックごはんを購入済みにする'})});
 await row.getByText('実際の購入量・金額を入力',{exact:true}).click();
 await page.setViewportSize({width:320,height:700});
 const layout=await row.evaluate(el=>{const detail=el.querySelector('.actual-purchase')!,input=detail.querySelector('input')!;return {fullWidth:detail.getBoundingClientRect().width>=el.getBoundingClientRect().width-2,inputWidth:input.getBoundingClientRect().width,overflow:document.documentElement.scrollWidth>innerWidth}});
 expect(layout.fullWidth).toBe(true);
 expect(layout.inputWidth).toBeGreaterThan(200);
 expect(layout.overflow).toBe(false);
 await row.getByLabel('購入した可食部の量（g）').fill('100');
 await row.getByLabel('支払った商品代（税込円・任意）').fill('120');
 await row.getByRole('button',{name:'入力した購入量で登録'}).click();
 await expect(page.getByText(/入力済みの食材支出 120円/)).toBeVisible();
 await expect(row.getByRole('button',{name:'パックごはんを購入済みにする'})).toBeVisible();
 await expect(row.getByText(/不足 200 g/)).toBeVisible();
});

test('献立の主要操作を検索・週間提案・評価より先に表示する',async({page})=>{
 await page.getByRole('button',{name:'献立を開く'}).click();
 const before=async(a:import('@playwright/test').Locator,b:import('@playwright/test').Locator)=>{
  const target=await b.elementHandle();
  return a.evaluate((el,other)=>Boolean(other&&(el.compareDocumentPosition(other)&Node.DOCUMENT_POSITION_FOLLOWING)),target);
 };
 expect(await before(page.getByLabel('主菜・一皿料理'),page.getByText('冷蔵庫・食材から料理を探す',{exact:true}))).toBe(true);
 expect(await before(page.getByLabel('主菜・一皿料理'),page.getByRole('button',{name:'週の空き枠を提案'}))).toBe(true);
 await page.getByLabel('主菜・一皿料理').selectOption('natto-rice');
 expect(await before(page.getByText('材料と作り方',{exact:true}),page.getByRole('checkbox',{name:'お気に入り'}))).toBe(true);
 expect(await before(page.getByRole('button',{name:'調理完了・在庫を減らす'}),page.getByRole('checkbox',{name:'お気に入り'}))).toBe(true);
});

test('買い物リストは1タップでコピーし失敗時だけ手動コピー欄を開く',async({page})=>{
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{document.documentElement.dataset.copied=text}}}));
 await page.getByRole('button',{name:'献立を開く'}).click();
 await page.getByLabel('主菜・一皿料理').selectOption('natto-rice');
 await page.getByRole('button',{name:'買い物',exact:true}).click();
 const copy=page.getByRole('button',{name:/買い物リストをコピー（/});
 const manual=page.getByLabel('コピー用買い物リスト');
 await expect(manual).toBeHidden();
 await copy.click();
 await expect(page.getByText('買い物リストをコピーしました。',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.dataset.copied)).toContain('パックごはん');
 await expect(manual).toBeHidden();
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied')}}}));
 await copy.click();
 await expect(manual).toBeVisible();
 await expect(page.getByText('コピーできませんでした。下の欄から手動でコピーしてください。',{exact:true})).toBeVisible();
 await expect(manual).toHaveValue(/パックごはん/);
 await expect(page.getByRole('button',{name:'パックごはんを購入済みにする'})).toBeVisible();
});

test('在庫のパック目安を1タップ入力し食材変更時の誤登録を防ぐ',async({page})=>{
 await page.getByRole('button',{name:'冷蔵庫',exact:true}).click();
 await page.getByRole('button',{name:/在庫追加/}).click();
 const food=page.getByRole('combobox',{name:'食材',exact:true});
 const qty=page.getByLabel('正味の数量（g）');
 const measured=page.getByRole('checkbox',{name:'実測した量'});
 const preset=page.getByRole('button',{name:/1パックの目安を入力/});
 await food.selectOption('egg');
 await measured.check();
 await preset.click();
 const eggAmount=(await preset.innerText()).match(/（(\d+) g）/)?.[1];
 expect(Number(eggAmount)).toBeGreaterThan(0);
 await expect(qty).toHaveValue(eggAmount!);
 await expect(measured).not.toBeChecked();
 await food.selectOption('rice');
 await expect(qty).toHaveValue('');
 await food.selectOption('egg');
 await preset.click();
 await expect(qty).toHaveValue(eggAmount!);
 await page.getByRole('button',{name:'在庫を保存'}).click();
 await expect(page.getByText(eggAmount+' g（概算）',{exact:true})).toBeVisible();
});

test('下部タブとホームの順序を変更・再読込・初期化できる',async({page})=>{
 await page.getByRole('button',{name:'設定',exact:true}).click()
 await page.getByText('表示の並べ替え（この端末のみ）',{exact:true}).click()
 await page.getByRole('button',{name:'献立を上へ',exact:true}).click()
 await page.getByRole('button',{name:'今日の食事予定を上へ',exact:true}).click()
 const nav=page.getByRole('navigation',{name:'メインナビゲーション'})
 await expect(nav.getByRole('button').first()).toHaveText(/献立/)
 await nav.getByRole('button',{name:'ホーム',exact:true}).click()
 const headings=await page.locator('#main h1,#main h2').allTextContents()
 expect(headings.indexOf('今日の食事予定')).toBeLessThan(headings.indexOf('今日の食卓'))
 await page.reload()
 await expect(nav.getByRole('button').first()).toHaveText(/献立/)
 await page.getByRole('button',{name:'設定',exact:true}).click()
 await page.getByText('表示の並べ替え（この端末のみ）',{exact:true}).click()
 await page.getByRole('button',{name:'表示順を初期状態に戻す'}).click()
 await expect(nav.getByRole('button').first()).toHaveText(/ホーム/)
 await nav.getByRole('button',{name:'ホーム',exact:true}).click()
 const reset=await page.locator('#main h1,#main h2').allTextContents()
 expect(reset.indexOf('今日の食卓')).toBeLessThan(reset.indexOf('今日の食事予定'))
})

test('別の料理を繰り返し提案すると未提示の料理を確認できる',async({page})=>{
 await page.getByRole('button',{name:'献立を開く'}).click();
 const primary=page.getByLabel('主菜・一皿料理');
 const seen:string[]=[];
 await page.getByRole('button',{name:'料理を提案',exact:true}).click();
 await expect(primary).not.toHaveValue('');
 seen.push(await primary.inputValue());
 for(let index=0;index<2;index++){
  await page.getByRole('button',{name:'別の料理を提案',exact:true}).click();
  await expect(primary).not.toHaveValue(seen.at(-1)!);
  const next=await primary.inputValue();
  expect(seen).not.toContain(next);
  seen.push(next);
 }
 await page.getByRole('button',{name:'料理を固定',exact:true}).click();
 await expect(page.getByRole('button',{name:'別の料理を提案',exact:true})).toBeDisabled();
});


test('更新待ちの通知は編集中の画面を再読み込みしない',async({page})=>{
 await page.addInitScript(()=>{
  const worker=Object.assign(new EventTarget(),{state:'installing'})
  const registration=Object.assign(new EventTarget(),{waiting:null as EventTarget|null,installing:worker})
  const container=Object.assign(new EventTarget(),{ready:Promise.resolve(registration)})
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:container})
  window.addEventListener('meallife-test-update',()=>{
   registration.waiting=worker
   worker.dispatchEvent(new Event('statechange'))
  })
 })
 await page.reload()
 await expect(page.getByRole('heading',{name:'今日の食卓'})).toBeVisible()
 await page.getByRole('button',{name:'献立を開く'}).click()
 await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
 await expect(page.getByText('アプリの更新が準備できました。',{exact:false})).toHaveCount(0)
 await page.evaluate(()=>window.dispatchEvent(new Event('meallife-test-update')))
 await expect(page.getByText('アプリの更新が準備できました。',{exact:false})).toBeVisible()
 await expect(page.getByLabel('主菜・一皿料理')).toHaveValue('natto-rice')
});


test('架空デモは週間を開かず今日と明日の献立を確認して移動できる',async({page},testInfo)=>{
 for(const width of [320,390]){
 await page.setViewportSize({width,height:700})
 await page.goto('/?demo=1')
 await page.getByRole('navigation').getByRole('button',{name:'献立',exact:true}).click()
 const glance=page.getByRole('region',{name:'今日と明日の献立'})
 await expect(glance).toBeVisible()
 await expect(glance.getByRole('button',{name:'今日の夕食を開く'})).toContainText('納豆ごはんとトマト')
 await expect(glance.getByRole('button',{name:'明日の夕食を開く'})).toBeVisible()
 await expect(page.locator('.week-overview')).not.toHaveAttribute('open','')
 const bounds=await page.evaluate(()=>({today:Math.round(document.querySelector('.plan-glance-row')!.getBoundingClientRect().bottom),tomorrow:Math.round(document.querySelectorAll('.plan-glance-row')[1]!.getBoundingClientRect().bottom),nav:Math.round(document.querySelector('.bottom-nav')!.getBoundingClientRect().top)}))
 console.log('DINNER_GLANCE '+JSON.stringify({width,height:700,...bounds}))
 expect(bounds.tomorrow).toBeLessThanOrEqual(bounds.nav)
 await expect(page.locator('[data-review-build]')).toBeVisible()
 console.log('DINNER_BUILD '+JSON.stringify({browser:testInfo.project.name,width,stamp:await page.locator('[data-review-build]').textContent()}))
 await page.screenshot({path:'test-results/ui-review/dinner-demo-'+testInfo.project.name+'-'+width+'.png',animations:'disabled'})
 await glance.getByRole('button',{name:'明日の夕食を開く'}).click()
 await expect(page.getByRole('combobox',{name:'主菜・一皿料理'})).toHaveValue('tuna-rice')
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 }
 await page.goto('/')
 await page.getByRole('navigation').getByRole('button',{name:'献立',exact:true}).click()
 const liveGlance=page.getByRole('region',{name:'今日と明日の献立'})
 await expect(liveGlance).toBeVisible()
 await liveGlance.getByRole('button',{name:'明日の夕食を開く'}).click()
 await expect(page.locator('#daily-plan')).toBeFocused()
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('架空デモでは接続待ちを表示せず明日の夕食と在庫件数を確認できる',async({page,context})=>{
 await page.setViewportSize({width:320,height:700})
 await page.goto('/?demo=1')
 await expect(page.getByText('架空データで操作できます',{exact:true})).toBeVisible()
 await context.setOffline(true)
 try{
  await expect(page.getByText('接続を待っています。',{exact:false})).toHaveCount(0)
  const tomorrow=page.getByRole('button',{name:'明日の夕食の予定を開く',exact:true})
  await expect(tomorrow).toContainText('ツナときゅうりのごはん')
  await expect(tomorrow).toBeEnabled()
  await tomorrow.click()
  await expect(page.getByRole('combobox',{name:'主菜・一皿料理'})).toHaveValue('tuna-rice')
  await page.getByRole('navigation').getByRole('button',{name:'冷蔵庫',exact:true}).click()
  const storage=page.getByRole('group',{name:'保存場所'})
  await expect(storage.getByRole('button',{name:'冷蔵 0件',exact:true})).toHaveText('冷蔵 0')
  await expect(storage.getByRole('button',{name:'冷凍 0件',exact:true})).toHaveText('冷凍 0')
  const pantry=storage.getByRole('button',{name:'常温 1件',exact:true})
  await expect(pantry).toHaveText('常温 1')
  await pantry.click()
  await expect(page.getByRole('button',{name:'＋ 在庫追加',exact:true})).toBeEnabled()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 }finally{await context.setOffline(false)}
})
