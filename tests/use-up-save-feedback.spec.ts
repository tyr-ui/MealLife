import { expect, test, type Page } from '@playwright/test'

async function failNextSave(page: Page) {
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction
    let failOnce = true
    IDBDatabase.prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      if (failOnce && this.name === 'meallife-local' && args[1] === 'readwrite') {
        failOnce = false
        throw Error('架空の使い切り献立保存エラー')
      }
      return transaction.apply(this, args)
    }
  })
}

for (const from of ['期限が近い食材', '購入パックの余り'] as const) {
  test(`${from}の試算の保存が失敗しても操作した場所に表示し、同じ候補でやり直せる`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
    await page.goto('/')
    if (from === '期限が近い食材') {
      await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
      await page.getByRole('button', { name: /在庫追加/ }).click()
      await page.getByRole('combobox', { name: '食材', exact: true }).selectOption('egg')
      await page.getByLabel('正味の数量（g）', { exact: true }).fill('450')
      await page.getByLabel('期限', { exact: true }).fill('2026-11-27')
      await page.getByRole('button', { name: '在庫を保存', exact: true }).click()
      await expect(page.getByRole('button', { name: '卵の在庫を編集' })).toBeVisible()
      await page.getByRole('navigation').getByRole('button', { name: '献立', exact: true }).click()
    } else {
      await page.getByRole('button', { name: '設定', exact: true }).click()
      await page.getByText('購入パック量を変更', { exact: true }).click()
      await page.locator('input[name="pack-rice"]').fill('500')
      await page.getByRole('button', { name: '世帯設定を保存' }).click()
      await expect(page.getByText('保存しました。', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '買い物', exact: true }).click()
      const snackSummary = page.getByText('補食・主食の追加購入予定', { exact: true })
      await snackSummary.click()
      const snacks = snackSummary.locator('..')
      await snacks.getByLabel('追加する食材').selectOption('rice')
      await snacks.getByLabel('1日当たりの可食部（g）').fill('100')
      await snacks.getByRole('button', { name: '選択をすべて解除' }).click()
      await snacks.getByRole('group', { name: '追加する日' }).getByRole('checkbox').first().check()
      page.once('dialog', dialog => dialog.accept())
      await snacks.getByRole('button', { name: '追加購入予定を登録' }).click()
      await expect(snacks.getByText(/白米.*100g|ごはん.*100g/)).toBeVisible()
      await snackSummary.click()
    }
    const buying = from === '購入パックの余り'
    const summary = page.getByText(buying ? '購入パックの余りを使う献立' : '期限が近い食材を使い切る献立', { exact: true })
    await summary.click()
    const panel = summary.locator('..')
    if (buying) {
      const food = panel.getByRole('combobox', { name: '食材', exact: true })
      await food.selectOption('rice')
    }
    await panel.getByRole('button', { name: buying ? '購入前の使い切りを試算' : '使い切り献立を試算', exact: true }).click()
    const save = panel.getByRole('button', { name: buying ? '確認して献立だけ登録' : '確認して空き枠へ登録' })
    await expect(save).toBeEnabled()
    const preview = panel.locator('ul').first().locator('li')
    const before = await preview.allTextContents()
    await failNextSave(page)
    page.once('dialog', dialog => dialog.accept())
    await save.click()
    const issue = panel.getByRole('alert')
    await expect(issue).toContainText('使い切り献立を保存できませんでした', { timeout: 1500 })
    await expect(issue).toBeInViewport()
    await expect(preview).toHaveText(before)
    await expect(save).toBeEnabled()
    page.once('dialog', dialog => dialog.accept())
    await save.click()
    await expect(panel.getByRole('alert')).toHaveCount(0)
    await expect(save).toHaveCount(0)
    await expect(panel.getByRole('status')).toContainText('使い切り献立を登録しました')
  })
}
