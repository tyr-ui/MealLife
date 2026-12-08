import { expect, test } from '@playwright/test'

test('外食入力を閉じても別の補食下書きはメンバー・タブ切替から保護される', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '栄養', exact: true }).click()
  const person = page.getByRole('combobox', { name: 'メンバー', exact: true })
  const originalPerson = await person.inputValue()
  const summary = page.getByText('在庫から食べた補食を記録', { exact: true })
  const food = page.getByLabel('補食の食材')
  const grams = page.getByLabel('実際に食べた可食部（g）')
  await summary.click()
  await food.selectOption('banana')
  await grams.fill('50')

  await page.getByRole('button', { name: '外食・間食を記録', exact: true }).click()
  const external = page.locator('form').filter({ has: page.getByRole('button', { name: '食事記録を保存', exact: true }) })
  await external.getByLabel('食事名').fill('合成テスト用の外食')
  page.once('dialog', dialog => dialog.accept())
  await external.getByRole('button', { name: '閉じる', exact: true }).click()
  await expect(external).toHaveCount(0)
  await expect(grams).toHaveValue('50')

  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('未保存の食事入力')
    await dialog.dismiss()
  })
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  await expect(food).toHaveValue('banana')
  await expect(grams).toHaveValue('50')

  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('未保存の食事入力')
    await dialog.dismiss()
  })
  await person.selectOption({ label: 'メンバー2' })
  await expect(person).toHaveValue(originalPerson)
  await expect(grams).toHaveValue('50')

  page.once('dialog', dialog => dialog.accept())
  await person.selectOption({ label: 'メンバー2' })
  await expect(person).not.toHaveValue(originalPerson)
  await summary.click()
  await expect(food).toHaveValue('')
  await expect(grams).toHaveValue('')
})

test('補食の食材を変えるときは別の食材に入力済みの量を流用しない',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'栄養',exact:true}).click()
 await page.getByText('在庫から食べた補食を記録',{exact:true}).click()
 const food=page.getByRole('combobox',{name:'補食の食材',exact:true})
 const grams=page.getByLabel('実際に食べた可食部（g）',{exact:true})
 const prompts:string[]=[]
 let accept=false
 page.on('dialog',async d=>{prompts.push(d.message());await (accept?d.accept():d.dismiss())})
 await food.selectOption('rice')
 await food.selectOption('banana')
 expect(prompts).toEqual([])
 await grams.fill('50')
 await food.selectOption('rice')
 expect(prompts).toEqual([expect.stringContaining('入力した可食部の量')])
 await expect(food).toHaveValue('banana')
 await expect(grams).toHaveValue('50')
 accept=true
 await food.selectOption('rice')
 expect(prompts).toHaveLength(2)
 await expect(food).toHaveValue('rice')
 await expect(grams).toHaveValue('')
 await expect(page.getByRole('button',{name:'補食を記録して在庫を減らす',exact:true})).toBeDisabled()
})
