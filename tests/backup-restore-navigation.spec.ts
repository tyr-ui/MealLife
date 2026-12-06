import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function startSlowRestore(page: Page) {
  await page.addInitScript(() => {
    const original = Blob.prototype.text
    Blob.prototype.text = function () {
      if (!(this instanceof File) || this.name !== 'slow.json') return original.call(this)
      return new Promise(resolve => {
        Object.defineProperty(window, 'releaseFakeBackup', {value: async () => resolve(await original.call(this))})
      })
    }
  })
  await page.goto('/')
  const settings = page.getByRole('button', { name: '設定', exact: true })
  await settings.click()
  const incoming = page.waitForEvent('download')
  await page.getByRole('button', { name: 'JSONを書き出す' }).click()
  const backup = await incoming
  const bytes = await readFile((await backup.path())!)
  await page.getByLabel('JSONを読み込む').setInputFiles({name:'slow.json',mimeType:'application/json',buffer:bytes})
  await expect.poll(() => page.evaluate(() => 'releaseFakeBackup' in window)).toBe(true)
}

async function finishSlowRead(page: Page) {
  await page.evaluate(async () => {
    const finish = Reflect.get(window, 'releaseFakeBackup')
    if (typeof finish !== 'function') throw Error('No pending backup read')
    await finish()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
}

test('設定を離れた後は読み込み途中だった復元の確認を表示しない', async ({ page }) => {
  await startSlowRestore(page)
  const prompts: string[] = []
  page.on('dialog', async dialog => { prompts.push(dialog.message()); await dialog.dismiss() })
  await page.getByRole('button', { name: 'MealLifeのホーム', exact: true }).click()
  await expect(page.getByRole('heading', { name: '今日の食卓', exact: true })).toBeVisible()
  await finishSlowRead(page)
  expect(prompts).toEqual([])
})

test('別ファイルを選んだ後は古い読み込み結果を復元に使わない', async ({ page }) => {
  await startSlowRestore(page)
  const prompts: string[] = []
  page.on('dialog', async dialog => { prompts.push(dialog.message()); await dialog.dismiss() })
  await page.getByLabel('JSONを読み込む').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('invalid') })
  await expect(page.getByRole('alert')).toContainText('JSONファイルを読み込めませんでした。')
  await finishSlowRead(page)
  expect(prompts).toEqual([])
  await expect(page.getByRole('alert')).toContainText('JSONファイルを読み込めませんでした。')
})
