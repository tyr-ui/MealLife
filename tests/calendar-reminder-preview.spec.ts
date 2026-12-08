import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
test('open reminder panel moves its start preview after the selected local time', async ({ page }) => {
  await page.clock.install({time:new Date('2026-12-08T08:59:45Z')})
  await page.clock.pauseAt(new Date('2026-12-08T08:59:55Z'))
  await page.goto('/')
  const details=page.getByText('iPhoneで定時リマインダーを受け取る',{exact:true})
  await details.click()
  await expect(page.getByText(/開始予定/)).toContainText('12月8日')
  await page.clock.fastForward(6000)
  await expect(page.getByText(/開始予定/)).toContainText('12月9日',{timeout:1500})
  const started = page.waitForEvent('download')
  await page.getByRole('button',{name:'カレンダーファイルを保存'}).click()
  expect(await readFile(await (await started).path(),'utf8')).toContain('DTSTART:20261209T090000Z')
  await expect(page.getByRole('status').filter({hasText:'ファイルの保存を開始'})).toContainText('12月9日')
  await page.getByLabel('通知時刻（日本時間）').selectOption('19:00')
  await expect(page.getByText(/開始予定/)).toContainText('12月8日')
})
