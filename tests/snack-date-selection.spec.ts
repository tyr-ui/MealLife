import { expect, test, type Dialog } from '@playwright/test'

test('補食の予定日をまとめて解除し、必要な1日だけ登録できる', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-24T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('補食・主食の追加購入予定', { exact: true }).click()
  await page.getByLabel('追加する食材').selectOption('banana')

  const group = page.getByRole('group', { name: '追加する日', exact: true })
  const checked = group.getByRole('checkbox', { checked: true })
  const clear = group.getByRole('button', { name: '選択をすべて解除' })
  const all = group.getByRole('button', { name: 'この週をすべて選択' })
  const save = page.getByRole('button', { name: '追加購入予定を登録' })
  await expect(checked).toHaveCount(6)
  await expect(all).toBeDisabled()
  await clear.click()
  await expect(checked).toHaveCount(0)
  await expect(save).toBeDisabled()
  await group.getByRole('checkbox').first().check()
  await expect(checked).toHaveCount(1)
  await all.click()
  await expect(checked).toHaveCount(6)
  await clear.click()
  await group.getByRole('checkbox').first().check()

  const amount=page.getByLabel('1日当たりの可食部（g）')
  const panel=page.locator('details.panel').filter({
    has: page.getByText('補食・主食の追加購入予定', { exact: true }),
  })
  const member=panel.getByLabel(/^対象者/)
  await expect(member).toHaveValue('m1')
  await expect(member.locator('option[value="m2"]')).toHaveText('メンバー2')
  await amount.fill('120')
  const dismiss=async (name: RegExp, action: () => Promise<unknown>) => {
    let message=''
    let handled: Promise<void> | undefined
    const listener=(dialog: Dialog)=>{
      message=dialog.message()
      handled=dialog.dismiss()
    }
    page.once('dialog',listener)
    try {
      await action()
      await handled
      expect(message).toMatch(name)
    } finally {
      page.off('dialog',listener)
    }
  }
  await dismiss(/未保存の追加購入予定/,()=>member.selectOption('m2'))
  await expect(member).toHaveValue('m1')
  await dismiss(/未保存の追加購入予定/,()=>page.getByRole('button',{name:'次の週',exact:true}).click())
  await dismiss(/追加購入予定/,()=>page.getByRole('button',{name:'冷蔵庫',exact:true}).click())
  await expect(page.getByLabel('追加する食材')).toHaveValue('banana')
  await expect(amount).toHaveValue('120')
  await expect(checked).toHaveCount(1)

  page.once('dialog', dialog => dialog.accept())
  await save.click()
  await expect(page.getByRole('button', { name: 'バナナの今後の予定を一括取消（1件）' })).toBeVisible()
  await expect(page.getByText(/バナナ 120g/)).toHaveCount(1)
  await page.getByRole('button',{name:'冷蔵庫',exact:true}).click()
  await expect(page.getByRole('heading',{name:'冷蔵庫',level:1})).toBeVisible()
})
