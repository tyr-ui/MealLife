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

test('日付をまたいでも補食の入力を保ち、過去になった日を取り除いて登録できる', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T14:59:00Z'))
  await page.goto('/')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('補食・主食の追加購入予定', { exact: true }).click()
  const food = page.getByLabel('追加する食材')
  const amount = page.getByLabel('1日当たりの可食部（g）')
  const group = page.getByRole('group', { name: '追加する日', exact: true })
  const save = page.getByRole('button', { name: '追加購入予定を登録' })
  await food.selectOption('banana')
  await amount.fill('125')
  await group.getByRole('button', { name: '選択をすべて解除' }).click()
  await group.getByRole('checkbox').nth(0).check()
  await group.getByRole('checkbox').nth(1).check()

  await page.clock.setFixedTime(new Date('2026-11-23T15:01:00Z'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(group.getByRole('checkbox')).toHaveCount(6)
  await expect(food).toHaveValue('banana')
  await expect(amount).toHaveValue('125')
  await expect(save).toBeDisabled()
  await expect(page.getByText(/過ぎた日が1件/)).toBeVisible()
  page.once('dialog', dialog => void dialog.dismiss())
  await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
  await expect(amount).toHaveValue('125')

  await group.getByRole('button', { name: '過ぎた日を選択から外す' }).click()
  await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(1)
  await expect(save).toBeEnabled()
  page.once('dialog', dialog => void dialog.accept())
  await save.click()
  await expect(page.getByText(/バナナ 125g/)).toHaveCount(1)
  await expect(page.getByText(/バナナ 125g/)).not.toContainText('過去')
})

test('補食予定の数量が未入力・範囲外・刻み不正なら登録前に案内する',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-11-24T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'買い物',exact:true}).click()
  await page.getByText('補食・主食の追加購入予定',{exact:true}).click()
  await page.getByLabel('追加する食材').selectOption('banana')
  const amount=page.getByLabel('1日当たりの可食部（g）')
  const save=page.getByRole('button',{name:'追加購入予定を登録'})
  for(const value of ['','9','251','100.1']){
    await amount.fill(value)
    await expect(save).toBeDisabled()
    await expect(page.getByText('1日当たりの可食部は10〜250gの範囲で、0.25g刻みで入力してください。')).toBeVisible()
    await expect(page.getByText(/合計 6日 ／ 数量未確定/)).toBeVisible()
  }
  await amount.fill('100.25')
  await expect(save).toBeEnabled()
  await expect(page.getByText(/合計 6日 ／ 601.5g/)).toBeVisible()
  page.once('dialog',dialog=>void dialog.accept())
  await save.click()
  await expect(page.getByRole('button',{name:'バナナの今後の予定を一括取消（6件）'})).toBeVisible()
})
