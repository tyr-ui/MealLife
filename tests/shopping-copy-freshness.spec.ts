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

test('古いコピー操作の失敗で、新しい買い物リストや結果へフォーカスを移さない', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  const copy = page.getByRole('button', { name: /買い物リストをコピー（/ })
  const manual = page.getByLabel('コピー用買い物リスト')
  const success = page.getByText('買い物リストをコピーしました。', { exact: true })
  const rejected = page.getByText(/コピーできませんでした/)
  type PendingCopies = Window & { pendingCopies: Array<() => void> }
  await page.evaluate(() => {
    const calls: Array<() => void> = []
    ;(window as unknown as PendingCopies).pendingCopies = calls
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => new Promise<void>((_, reject) => {
        calls.push(() => reject(new Error('denied')))
      }) },
    })
  })
  await copy.click()
  const purchase = page.getByRole('button', { name: 'パックごはんを購入済みにする', exact: true })
  await purchase.click()
  await expect(purchase).toHaveCount(0)
  await expect(copy).toBeVisible()
  async function finishOlderCopy() {
    await page.evaluate(async () => {
      const next = (window as unknown as PendingCopies).pendingCopies.shift()
      if (!next) throw new Error('Clipboard attempt was not captured')
      next()
      await Promise.resolve()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    })
  }
  await finishOlderCopy()
  await expect(manual).toBeHidden()
  await expect(rejected).toHaveCount(0)

  await copy.click()
  await expect(copy).toBeDisabled()
  await expect.poll(()=>page.evaluate(()=>(window as unknown as PendingCopies).pendingCopies.length)).toBe(1)
  await finishOlderCopy()
  await expect(copy).toBeEnabled()
  await expect(rejected).toBeVisible()
  await expect(manual).toBeVisible()
  await page.getByText('コピー用テキストを表示',{exact:true}).click()
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async () => {} },
  }))
  await copy.click()
  await expect(success).toBeVisible()
  await expect(rejected).toHaveCount(0)
  await expect(manual).toBeHidden()
})
