import { expect, test } from '@playwright/test'

test('ヘルスケアの確認済み集計と比較条件はメンバー切替で引き継がない', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.goto('/#health-import')
  const member = page.getByRole('combobox', { name: 'メンバー', exact: true })
  const first = await member.inputValue()
  const second = await member.locator('option').evaluateAll((options, current) =>
    options.map(option => (option as HTMLOptionElement).value).find(value => value !== current), first)
  expect(second).toBeDefined()
  const panel = page.locator('#health-import-panel')
  const input = panel.getByLabel('日別活動集計JSON')
  await input.fill(JSON.stringify({ version: 1, date: '2026-11-30', steps: 8500, activeKcal: 420 }))
  await panel.getByRole('button', { name: '活動データを確認', exact: true }).click()
  await panel.getByLabel('普段のアクティブエネルギー', { exact: false }).fill('300')
  await panel.getByRole('checkbox', { name: '同じ条件で比較できる1日分の集計であることを確認した' }).check()
  await expect(panel.getByText('2026-11-30：歩数 8,500歩', { exact: false })).toBeVisible()
  for (const person of [second!, first]) {
    await member.selectOption(person)
    await expect(member).toHaveValue(person)
    await expect(panel.getByText('8,500歩', { exact: false })).toHaveCount(0)
    await expect(panel.getByLabel('普段のアクティブエネルギー', { exact: false })).toHaveCount(0)
    await expect(input).toHaveValue('')
    await expect(page.getByLabel('対象日', { exact: true })).toHaveValue('2026-12-01')
    await expect(page.getByLabel('通常日からの追加摂取目標（kcal）')).toHaveValue('0')
  }
})
