import { expect, test } from '@playwright/test'

test('主菜を外す操作で、登録済みの主食も外すか確認する', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  const main = page.getByLabel('主菜・一皿料理', { exact: true })
  const staple = page.getByLabel('主食', { exact: true })
  await main.selectOption('salmon-shio')
  await staple.selectOption('plain-rice')
  await expect(page.getByText(/合計19分/)).toBeVisible()

  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('登録済みの副菜・汁物・主食も外れます')
    await dialog.dismiss()
  })
  await main.selectOption('')
  await expect(main).toHaveValue('salmon-shio')
  await expect(staple).toHaveValue('plain-rice')

  page.once('dialog', dialog => dialog.accept())
  await main.selectOption('')
  await expect(staple).toHaveCount(0)
  await expect(main).toHaveValue('')
})
