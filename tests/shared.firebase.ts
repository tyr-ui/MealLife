import { test, expect, type Page } from '@playwright/test'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'

async function sampleGoogleLogin(page: Page, email: string) {
  await page.bringToFront()
  await page.goto('/')
  const opened = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Googleでログイン' }).click()
  const popup = await opened
  await popup.getByRole('button', { name: /add new account/i }).click()
  await popup.getByLabel(/email/i).fill(email)
  await popup.getByRole('button', { name: /sign in with google/i }).click()
  if (!popup.isClosed()) await popup.waitForEvent('close', { timeout: 10_000 })
  await page.bringToFront()
  await expect(page.getByLabel('自分のUID')).toBeVisible({ timeout: 15_000 })
  return page.getByLabel('自分のUID').inputValue()
}

test('HostingとGoogle認証のエミュレーターで2ブラウザが共有し、ログアウトする', async ({ browser }) => {
  const first = await browser.newContext()
  const second = await browser.newContext()
  const admin = await initializeTestEnvironment({ projectId: 'demo-meallife' })
  try {
    const ownerPage = await first.newPage()
    const partnerPage = await second.newPage()
    const ownerUid = await sampleGoogleLogin(ownerPage, 'sample-owner@example.test')
    const partnerUid = await sampleGoogleLogin(partnerPage, 'sample-partner@example.test')
    await admin.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc('households/sample-browser-household').set({ ownerUid, partnerUid })
    })
    await ownerPage.bringToFront()
    await ownerPage.reload()
    await partnerPage.bringToFront()
    await partnerPage.reload()
    await ownerPage.bringToFront()
    ownerPage.once('dialog', (dialog) => dialog.accept())
    await ownerPage.getByRole('button', { name: '空の世帯を作成' }).click()
    for (const page of [ownerPage, partnerPage]) {
      await page.bringToFront()
      await page.getByRole('button', { name: '食事制約を確認して参加' }).click()
      await expect(page.getByRole('button', { name: '食事制約を確認して参加' })).toHaveCount(0)
    }
    await ownerPage.bringToFront()
    await ownerPage.getByRole('button', { name: '献立を開く' }).click()
    await ownerPage.getByRole('combobox', { name: '主菜・一皿料理' }).selectOption('natto-rice')
    await expect(partnerPage.getByText('納豆ごはんとトマト')).toBeVisible()
    await partnerPage.bringToFront()
    await partnerPage.getByRole('button', { name: '買い物', exact: true }).click()
    await partnerPage.getByRole('button', { name: 'パックごはんを購入済みにする' }).click()
    await ownerPage.bringToFront()
    await ownerPage.getByRole('button', { name: '買い物', exact: true }).click()
    await expect(ownerPage.getByRole('button', { name: 'パックごはんを購入済みにする' })).toHaveCount(0)
    await ownerPage.getByRole('button', { name: 'ログアウト' }).click()
    await expect(ownerPage.getByRole('button', { name: 'Googleでログイン' })).toBeVisible()
    await expect(ownerPage.getByText('世帯共有モード')).toHaveCount(0)
  } finally {
    await admin.cleanup()
  }
})
