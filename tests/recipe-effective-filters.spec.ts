import { expect, test } from '@playwright/test'

test('文章検索の期限優先と在庫のみが、候補の説明と価格条件に反映される', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByText('冷蔵庫・食材から料理を探す', { exact: true }).click()
  const sales = page.getByRole('checkbox', { name: '期限付きの確認済み価格で買い足せる料理' })
  const expiry = page.getByText(/対象日から2日後までの期限がある在庫の使用量を優先/)
  await sales.check()
  await expect(expiry).toBeHidden()

  await page.getByLabel('料理の条件').fill('期限が近い食材 買い足しなし')
  await page.getByRole('button', { name: '認識した条件で検索' }).click()
  await expect(expiry).toBeVisible()
  await expect(sales).toBeDisabled()
  await expect(sales).not.toBeChecked()
  await expect(page.getByText('在庫のみが適用中のため、期限付き販売価格での絞り込みは使いません。')).toBeVisible()

  await page.getByRole('button', { name: '文章条件を解除' }).click()
  await expect(expiry).toBeHidden()
  await expect(sales).toBeEnabled()
  await expect(sales).toBeChecked()
})
