import { expect, test } from '@playwright/test'

test('レシート候補の抽出後に元の文字を修正して再抽出できる', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('レシートの認識テキストから金額を入力', { exact: true }).click()

  const raw=page.getByLabel('商品名と金額の認識テキスト')
  const analyse=page.getByRole('button', { name: '金額候補を抽出', exact: true })
  await raw.fill('絹ごし豆腐 98円')
  await analyse.click()
  await expect(raw).toHaveValue('絹ごし豆腐 98円')
  await expect(analyse).toBeDisabled()
  const initial=page.getByText(/^絹ごし豆腐 ／ 98円（候補）/)
  await expect(initial).toBeVisible()

  await raw.fill('絹ごし豆腐 198円')
  await expect(analyse).toBeEnabled()
  page.once('dialog', dialog => void dialog.dismiss())
  await analyse.click()
  await expect(initial).toBeVisible()
  await expect(raw).toHaveValue('絹ごし豆腐 198円')

  page.once('dialog', dialog => void dialog.accept())
  await analyse.click()
  await expect(page.getByText(/^絹ごし豆腐 ／ 198円（候補）/)).toBeVisible()
  await expect(initial).toHaveCount(0)
  await expect(raw).toHaveValue('絹ごし豆腐 198円')
  await expect(analyse).toBeDisabled()

  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: '認識内容・未保存の金額入力を消去' }).click()
  await expect(raw).toHaveValue('')
  await expect(page.getByText(/^絹ごし豆腐 ／ 198円（候補）/)).toHaveCount(0)
})
