import { expect, test } from '@playwright/test'

test('調理の保存失敗を操作した場所で知らせ、入力した時間を残して再試行できる', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  const purchases = page.getByRole('button', { name: /を購入済みにする/ })
  await expect(purchases).toHaveCount(4)
  for (let remaining=4; remaining>0; remaining--) {
    await purchases.first().click()
    await expect(purchases).toHaveCount(remaining-1)
  }
  await page.getByRole('navigation').getByRole('button', { name: '献立', exact: true }).click()
  const cook = page.getByRole('button', { name: '調理完了・在庫を減らす', exact: true })
  const recipe = cook.locator('xpath=ancestor::article')
  const duration = recipe.getByLabel('実際の調理時間（任意・分）')
  await duration.fill('23')
  await page.evaluate(() => {
    const tx = IDBDatabase.prototype.transaction
    let failOnce = true
    IDBDatabase.prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      if (failOnce && args[1] === 'readwrite' && this.name === 'meallife-local') {
        failOnce = false
        throw Error('架空の調理保存エラー')
      }
      return tx.apply(this, args)
    }
  })
  await cook.click()
  const feedback = recipe.getByRole('alert')
  await expect(feedback).toContainText('調理完了の保存を確認できませんでした。', { timeout: 2500 })
  await expect(feedback).toBeInViewport()
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(duration).toHaveValue('23')
  await expect(page.getByText('調理済みとして記録しました。', { exact: true })).toHaveCount(0)
  await expect(cook).toBeEnabled()
  await cook.click()
  await expect(page.getByText('調理済みとして記録しました。', { exact: true })).toBeVisible()
  await expect(page.getByText('実際の調理時間 23分')).toBeVisible()
  await expect(feedback).toHaveCount(0)
})

test('在庫不足の食材を調理ボタンの近くに表示し、未保存の調理時間を残す', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  const cook = page.getByRole('button', { name: '調理完了・在庫を減らす', exact: true })
  const recipe = cook.locator('xpath=ancestor::article')
  const duration = recipe.getByLabel('実際の調理時間（任意・分）')
  await duration.fill('14')
  await cook.click()
  const issue = recipe.getByRole('alert')
  await expect(issue).toContainText(/在庫不足です（.+ g/)
  await expect(issue).toContainText('調理は未記録で、在庫は変更していません。')
  await expect(issue).toBeFocused()
  await expect(issue).toBeInViewport()
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(duration).toHaveValue('14')
  await expect(page.getByText('調理済みとして記録しました。', { exact: true })).toHaveCount(0)
})
