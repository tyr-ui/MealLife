import { expect, test } from '@playwright/test'

test('static shortcut entry opens health review and requires explicit clipboard action', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: async () => JSON.stringify({ version: 1, date: '2026-11-30', steps: 8500, activeKcal: 420 }),
    } })
  })
  await page.goto('/#health-import')
  await expect(page.getByRole('heading', { name: '栄養', exact: true })).toBeVisible()
  const panel = page.locator('#health-import-panel')
  await expect(panel.getByRole('button', { name: 'クリップボードから活動データを確認' })).toBeVisible()
  await expect(panel.getByText('2026-11-30：歩数', { exact: false })).toHaveCount(0)
  await panel.getByRole('button', { name: 'クリップボードから活動データを確認' }).click()
  await expect(panel.getByText('2026-11-30：歩数 8,500歩', { exact: false })).toBeVisible()
  await panel.getByRole('button', { name: 'この日付を活動フォームで開く' }).click()
  await expect(page.getByLabel('対象日', { exact: true })).toHaveValue('2026-11-30')
  await expect(page.getByLabel('通常日からの追加摂取目標（kcal）')).toHaveValue('0')
  await panel.getByRole('button', { name: '取込データを消去' }).click()
  await expect(panel.getByText('2026-11-30：歩数', { exact: false })).toHaveCount(0)
})

test('clipboard rejection leaves manual input available', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: async () => { throw Error('denied') },
    } })
  })
  await page.goto('/#health-import')
  const panel = page.locator('#health-import-panel')
  await panel.getByRole('button', { name: 'クリップボードから活動データを確認' }).click()
  await expect(panel.getByRole('alert')).toContainText('手動でペースト')
  await panel.getByLabel('日別活動集計JSON').fill(JSON.stringify({ version: 1, date: '2026-11-30', steps: 8500, activeKcal: null }))
  await panel.getByRole('button', { name: '活動データを確認', exact: true }).click()
  await expect(panel.getByText('8,500歩', { exact: false })).toBeVisible()
})
