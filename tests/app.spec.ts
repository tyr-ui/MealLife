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
  await page.getByLabel('サンプルレシピ').selectOption('natto-rice')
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
  await expect(page.getByText('この週の献立に不足食材はありません。')).toBeVisible()
  await navigation.getByRole('button', { name: '冷蔵庫' }).click()
  await expect(page.getByText('納豆（たれなし）')).toBeVisible()

  await navigation.getByRole('button', { name: '献立', exact: true }).click()
  await page.getByRole('button', { name: '調理完了・在庫を減らす' }).click()
  await expect(page.getByText('調理済み', { exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: 'メンバー1' }).click()
  await expect(page.getByRole('checkbox', { name: 'メンバー1' })).toBeChecked()
  await navigation.getByRole('button', { name: '栄養' }).click()
  await expect(page.getByText('記録カバー率 100%')).toBeVisible()
  await expect(page.getByRole('row', { name: /エネルギー/ })).toContainText('kcal')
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
