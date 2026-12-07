import { expect, test } from '@playwright/test'

test('テキスト変換と取得結果で、手入力した価格JSONを無断で置き換えない', async ({ page }) => {
  const feedUrl = 'https://example.com/synthetic-price-feed.json'
  await page.clock.setFixedTime(new Date('2026-11-24T10:00:00Z'))
  await page.addInitScript((url) => {
    const actual = window.fetch.bind(window)
    window.fetch = (input, init) => {
      if (input !== url) return actual(input, init)
      return new Promise(resolve => {
        window.addEventListener('finish-test-feed', () => resolve(new Response('[]', {
          headers: { 'Content-Type': 'application/json' },
        })), { once: true })
      })
    }
  }, feedUrl)
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('店舗・配送条件を管理', { exact: true }).click()
  await page.getByLabel('店舗・ネットスーパー名').fill('テスト店舗')
  await page.getByRole('button', { name: '店舗条件を保存' }).click()
  await expect(page.getByText('店舗の条件を保存しました。')).toBeVisible()

  await page.getByText('許諾済みの特売価格データを一括取込', { exact: true }).click()
  await page.getByLabel('対象店舗').selectOption({ label: 'テスト店舗' })
  await page.getByText('メール・公式ページの商品情報をテキストで取り込む', { exact: true }).click()
  await page.getByLabel('商品情報').fill('鶏ムネ 300g 税込298円')
  await page.getByLabel('共通の出典URL').fill('https://example.com/item')
  await page.getByRole('checkbox', { name: '利用許可・販売店・販売単位・販売条件を確認した' }).check()

  const json = page.getByLabel('JSONデータ')
  const previous = JSON.stringify([{ foodId: 'tofu', packGrams: 150, price: 98, available: true,
    checkedOn: '2026-11-24', until: '2026-11-24', source: 'https://example.com/item' }])
  await json.fill(previous)
  await page.getByRole('button', { name: '取込内容を確認' }).click()
  const save = page.getByRole('button', { name: '確認した価格を一括保存' })
  await expect(save).toBeVisible()

  const convert = page.getByRole('button', { name: '価格データへ変換' })
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('JSON入力欄に未保存の内容があります')
    await dialog.dismiss()
  })
  await convert.click()
  await expect(json).toHaveValue(previous)
  await expect(save).toBeVisible()
  await expect(page.getByText('入力済みのJSONを残しました。変換結果は反映していません。')).toBeVisible()

  page.once('dialog', dialog => dialog.accept())
  await convert.click()
  await expect(json).toHaveValue(/"price": 298/)
  await expect(save).toBeHidden()

  await page.getByText('利用許可のある公開JSONフィードから直接取得', { exact: true }).click()
  await page.getByLabel('公開JSONフィードURL').fill(feedUrl)
  await page.getByRole('checkbox', { name: '取得・個人アプリへの取込が提供元から許可されていることを確認した' }).check()
  await page.getByRole('button', { name: 'JSONを取得して入力欄へ反映' }).click()
  const latest = previous + ' '
  await json.fill(latest)
  await page.getByRole('button', { name: '取込内容を確認' }).click()
  await page.getByRole('checkbox', { name: '利用許可・対象店舗・販売条件を確認した' }).check()
  await expect(save).toBeDisabled()
  await expect(page.getByText('JSONを取得中です。取得が終了してから一括保存してください。')).toBeVisible()
  page.once('dialog', dialog => dialog.dismiss())
  await page.evaluate(() => window.dispatchEvent(new Event('finish-test-feed')))
  await expect(json).toHaveValue(latest)
  await expect(page.getByText('入力済みのJSONを残しました。取得結果は反映していません。')).toBeVisible()
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.getByText('販売価格を一括保存しました。', {exact:true})).toBeVisible()
  await expect(json).toHaveValue('')
})

test('特売JSONは別店舗へ勝手に持ち越さず、切替を取り消すと確認済みの下書きを保つ', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-24T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('店舗・配送条件を管理', { exact: true }).click()
  for (const name of ['架空A店', '架空B店']) {
    await page.getByLabel('店舗・ネットスーパー名').fill(name)
    await page.getByRole('button', { name: '店舗条件を保存' }).click()
    await expect(page.getByText('店舗の条件を保存しました。')).toBeVisible()
    await expect(page.getByLabel('店舗・ネットスーパー名')).toHaveValue('')
  }
  await page.getByText('許諾済みの特売価格データを一括取込', { exact: true }).click()
  const json = page.getByLabel('JSONデータ')
  const store = page.getByRole('combobox', { name: '対象店舗', exact: true })
  const draft = JSON.stringify([{ foodId: 'tofu', packGrams: 150, price: 98, available: true,
    checkedOn: '2026-11-24', until: '2026-11-24', source: 'https://example.com/a-item' }])
  await json.fill(draft)
  await store.selectOption({ label: '架空A店' })
  await expect(json).toHaveValue(draft)
  const original = await store.inputValue()
  const preview = page.getByRole('button', { name: '取込内容を確認' })
  const reviewed = page.getByRole('checkbox', { name: '利用許可・対象店舗・販売条件を確認した' })
  const save = page.getByRole('button', { name: '確認した価格を一括保存' })
  await preview.click()
  await reviewed.check()
  let confirmed = 0
  page.once('dialog', async dialog => {
    confirmed++
    expect(dialog.message()).toContain('未保存')
    await dialog.dismiss()
  })
  await store.selectOption({ label: '架空B店' })
  expect(confirmed).toBe(1)
  await expect(store).toHaveValue(original)
  await expect(json).toHaveValue(draft)
  await expect(reviewed).toBeChecked()
  await expect(save).toBeEnabled()

  page.once('dialog', dialog => void dialog.accept())
  await store.selectOption({ label: '架空B店' })
  await expect(store.locator('option:checked')).toHaveText('架空B店')
  await expect(json).toHaveValue('')
  await expect(preview).toBeDisabled()
  await expect(save).toHaveCount(0)
})
