import { expect, test } from '@playwright/test'

test('買い物リストの再利用中も、購入するとコピー用テキストが更新される', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('コピー用テキストを表示', { exact: true }).click()
  const snapshot = page.getByLabel('コピー用買い物リスト')
  await expect(snapshot).toHaveValue(/パックごはん/)
  await expect(snapshot).toHaveValue(/納豆/)
  const purchase = page.getByRole('button', { name: 'パックごはんを購入済みにする', exact: true })
  await purchase.click()
  await expect(purchase).toHaveCount(0)
  await expect(snapshot).not.toHaveValue(/パックごはん/)
  await expect(snapshot).toHaveValue(/納豆/)
})
