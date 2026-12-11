import { test, expect } from '@playwright/test'

test('タブ通知を開始できなくても端末内在庫を保存し、もう一方のタブはフォーカスで追従する', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', {
      value: class { constructor() { throw new DOMException('Browser restricted notifications', 'SecurityError') } },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
  const peer = await context.newPage()
  await peer.goto('/')
  await peer.getByRole('button', { name: '冷蔵庫', exact: true }).click()
  await expect(peer.getByRole('button', { name: /在庫追加/ })).toBeVisible()
  await peer.getByRole('searchbox', { name: '在庫の食材名を検索' }).fill('ごはん')
  await expect(peer.getByText('一致する在庫はありません。')).toBeVisible()
  await page.getByRole('button', { name: /在庫追加/ }).click()
  await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('rice')
  await page.getByLabel('正味の数量（g）', { exact: true }).fill('60')
  await page.getByRole('button', { name: '在庫を保存' }).click()
  await expect(page.getByText('60 g（概算）', { exact: true })).toBeVisible()
  // The simulated focus event exercises the production listener even in
  // headless WebKit, where switching the active native tab is unavailable.
  await peer.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(peer.getByText(/60 g（概算）/)).toBeVisible()
  await expect(page.getByText('Browser restricted notifications')).toHaveCount(0)
})
