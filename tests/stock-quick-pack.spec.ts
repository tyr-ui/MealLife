import { expect, test } from '@playwright/test'

test('在庫の目安は保存前に重量を示し、別タブで1パック量が変わったら古い操作を止める', async ({ page, context }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined })
    window.addEventListener('focus', event => event.stopImmediatePropagation(), true)
  })
  await page.goto('/')
  await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
  await page.getByRole('button', { name: /在庫追加/ }).click()
  await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('egg')
  await page.getByLabel('正味の数量（g）').fill('145')
  await page.getByRole('button', { name: '在庫を保存', exact: true }).click()
  const row = page.getByRole('button', { name: '卵の在庫を編集' }).locator('xpath=ancestor::li')
  await row.getByText('在庫の目安を変更', { exact: true }).click()
  const half = row.getByRole('button', { name: '半分', exact: true })
  const peer = await context.newPage()
  try {
    await peer.goto('/')
    await peer.getByRole('button', { name: '設定', exact: true }).click()
    await peer.getByText('購入パック量を変更', { exact: true }).click()
    await peer.locator('input[name="pack-egg"]').fill('202')
    await peer.getByRole('button', { name: '世帯設定を保存', exact: true }).click()
    await expect(peer.getByText('保存しました。', { exact: true })).toBeVisible()
    await half.click()
    await expect(row.getByRole('alert')).toContainText('1パック量が更新されました。', { timeout: 2200 })
    await expect(row.getByText('145 g（概算）', { exact: true })).toBeVisible()
    await page.reload()
    await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
    await row.getByText('在庫の目安を変更', { exact: true }).click()
    await expect(half).toHaveAccessibleDescription('101 gに変更')
    await expect(row.getByText('101 gに変更', { exact: true })).toBeVisible()
    await half.click()
    await expect(row.getByText('101 g（概算）', { exact: true })).toBeVisible()
  } finally {
    await peer.close()
  }
})
