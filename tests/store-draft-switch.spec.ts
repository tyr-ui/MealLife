import { expect, test } from '@playwright/test'

test('店舗を切り替える前に未保存の送料と名称を保護する', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('店舗・配送条件を管理', { exact: true }).click()

  const store = page.getByLabel('編集する店舗')
  const name = page.getByLabel('店舗・ネットスーパー名')
  const shipping = page.getByLabel('送料（円）', { exact: true })
  await name.fill('架空店舗A')
  await shipping.fill('250')
  await page.getByRole('button',{name:'店舗条件を保存'}).click()
  await expect(store.getByRole('option',{name:'架空店舗A'})).toHaveCount(1)
  await expect(name).toHaveValue('')
  await store.selectOption({label:'架空店舗A'})
  const storeId=await store.inputValue()
  await expect(shipping).toHaveValue('250')

  await name.fill('架空店舗Aの下書き')
  await shipping.fill('322')
  const cancel=page.waitForEvent('dialog')
  const first=store.selectOption('')
  const cancelDialog=await cancel
  expect(cancelDialog.message()).toContain('未保存の店舗条件')
  await cancelDialog.dismiss()
  await first
  await expect(store).toHaveValue(storeId)
  await expect(name).toHaveValue('架空店舗Aの下書き')
  await expect(shipping).toHaveValue('322')

  page.once('dialog', dialog=>void dialog.accept())
  await store.selectOption('')
  await expect(store).toHaveValue('')
  await expect(name).toHaveValue('')
  await store.selectOption({label:'架空店舗A'})
  await expect(name).toHaveValue('架空店舗A')
  await expect(shipping).toHaveValue('250')
})
