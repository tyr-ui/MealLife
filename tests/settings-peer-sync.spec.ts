import { expect, test, type Page } from '@playwright/test'

async function openSettings(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: '設定', exact: true }).click()
}

for (const peerField of ['休日（分）', '平日（分）']) {
  test(`別タブで${peerField}を保存しても入力途中の平日時間を消さない`, async ({ page, context }) => {
    const peer = await context.newPage()
    await Promise.all([openSettings(page), openSettings(peer)])
    const weekday = page.getByLabel('平日（分）', { exact: true })
    const theirField = peer.getByLabel(peerField, { exact: true })
    const weekdayBefore = await weekday.inputValue()
    const theirsBefore = await theirField.inputValue()
    const mine = weekdayBefore === '41' ? '42' : '41'
    const theirs = theirsBefore === '57' ? '58' : '57'
    await weekday.fill(mine)
    await theirField.fill(theirs)
    await peer.getByRole('button', { name: '世帯設定を保存' }).click()
    await expect(peer.getByText('保存しました。', { exact: true })).toBeVisible()
    await page.bringToFront()

    const warning = page.getByText('別の画面で世帯設定が更新されました。', { exact: false })
    await expect.poll(async () => {
      if (await warning.count()) return 'preserved'
      if (await page.getByLabel(peerField, { exact: true }).inputValue() === theirs) return 'lost draft'
      return 'not synced'
    }).toBe('preserved')
    await expect(weekday).toHaveValue(mine)
    await expect(page.getByRole('button', { name: '世帯設定を保存' })).toBeDisabled()
    page.once('dialog', dialog => dialog.dismiss())
    await page.getByRole('button', { name: 'MealLifeのホーム', exact: true }).click()
    await expect(weekday).toHaveValue(mine)

    page.once('dialog', dialog => dialog.dismiss())
    await page.getByRole('button', { name: '最新の世帯設定を読み込む' }).click()
    await expect(weekday).toHaveValue(mine)
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: '最新の世帯設定を読み込む' }).click()
    await expect(warning).toHaveCount(0)
    await expect(page.getByLabel(peerField, { exact: true })).toHaveValue(theirs)

    const cleanUpdate = '63'
    await theirField.fill(cleanUpdate)
    await peer.getByRole('button', { name: '世帯設定を保存' }).click()
    await expect(theirField).toHaveValue(cleanUpdate)
    await page.bringToFront()
    await expect(page.getByLabel(peerField, { exact: true })).toHaveValue(cleanUpdate)
    await expect(warning).toHaveCount(0)
  })
}
