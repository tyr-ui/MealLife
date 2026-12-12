import { expect, test, type Page } from '@playwright/test'

async function openStock(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
}
const add = (page: Page) => page.getByRole('button', { name: /在庫追加/ })
const editEgg = (page: Page) => page.getByRole('button', { name: '卵の在庫を編集' })
const quantity = (page: Page) => page.getByLabel('正味の数量（g）', { exact: true })
const save = (page: Page) => page.getByRole('button', { name: '在庫を保存', exact: true })
const close = (page: Page) => page.getByRole('button', { name: '閉じる', exact: true })

async function addEgg(page: Page, grams: string) {
  await add(page).click()
  await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('egg')
  await quantity(page).fill(grams)
  await save(page).click()
}

test('在庫を保存したら追加した行に着地し、編集を閉じたら同じ行に戻る', async ({ page }) => {
  await openStock(page)
  await addEgg(page, '145')
  await expect(editEgg(page)).toBeFocused()
  await expect(editEgg(page)).toBeInViewport()
  await editEgg(page).click()
  await quantity(page).fill('190')
  page.once('dialog', dialog => dialog.dismiss())
  await close(page).click()
  await expect(quantity(page)).toHaveValue('190')
  page.once('dialog', dialog => dialog.accept())
  await close(page).click()
  await expect(editEgg(page)).toBeFocused()
  await expect(page.getByText('145 g（概算）', { exact: true })).toBeVisible()
})

test('0 gで在庫が一覧から隠れるときは保存結果に着地し、追加取消は入口に戻る', async ({ page }) => {
  await openStock(page)
  await add(page).click()
  await close(page).click()
  await expect(add(page)).toBeFocused()
  await addEgg(page, '0')
  const status = page.getByRole('status').filter({ hasText: '通常の一覧には表示されません' })
  await expect(status).toBeFocused()
  await expect(status).toBeInViewport()
  await expect(editEgg(page)).toHaveCount(0)
})
