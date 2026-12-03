import { expect, test } from '@playwright/test'

test('買い物の表示週を移動する前に未保存の購入量と金額を確認する', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-24T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('補食・主食の追加購入予定', { exact: true }).click()
  await page.getByLabel('追加する食材').selectOption('banana')
  await page.getByRole('button', { name: '選択をすべて解除' }).click()
  await page.getByRole('group', { name: '追加する日', exact: true }).getByRole('checkbox').first().check()
  await page.getByLabel('繰り返し期間').selectOption('2')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '追加購入予定を登録' }).click()
  await expect(page.getByRole('button', { name: 'バナナの今後の予定を一括取消（2件）' })).toBeVisible()

  const row = page.locator('li.shopping-item').filter({ has: page.getByRole('button', { name: 'バナナを購入済みにする' }) })
  const detail = row.getByText('実際の購入量・金額を入力', { exact: true })
  const grams = row.getByLabel('購入した可食部の量（g）')
  const price = row.getByLabel('支払った商品代（税込円・任意）')
  const next = page.getByRole('button', { name: '次の週', exact: true })
  await detail.click()
  await grams.fill('75')
  await price.fill('120')

  // Tab and settings navigation must use the same discard protection as week navigation.
  for(const name of ['冷蔵庫','設定']){
    page.once('dialog', async dialog => {
      expect(dialog.message()).toContain('未保存の購入量・金額')
      await dialog.dismiss()
    })
    await page.getByRole('button',{name,exact:true}).click()
    await expect(grams).toHaveValue('75')
    await expect(price).toHaveValue('120')
  }

  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('未保存の購入量・金額')
    await dialog.dismiss()
  })
  await next.click()
  await expect(grams).toHaveValue('75')
  await expect(price).toHaveValue('120')

  page.once('dialog', dialog => dialog.accept())
  await next.click()
  await expect(row).toBeVisible()
  await expect(price).toBeHidden()
  await detail.click()
  await expect(price).toHaveValue('')
  await expect(grams).not.toHaveValue('75')
})
