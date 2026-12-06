import { expect, test } from '@playwright/test'

test('測定日・画面を変えるときに体重と生活目標の下書きを保護する', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-24T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'栄養',exact:true}).click()
  const kg=page.getByLabel('測定体重（kg）',{exact:true})
  const day=page.getByLabel('測定日',{exact:true})
  const goal=page.getByLabel('目標体重（kg・任意）',{exact:true})
  const messages:string[]=[]
  let accept=false
  page.on('dialog',async dialog=>{messages.push(dialog.message());if(accept)await dialog.accept();else await dialog.dismiss()})
  await kg.fill('65.2')
  await day.fill('2026-11-23')
  expect(messages).toHaveLength(1)
  await expect(day).toHaveValue('2026-11-24')
  await expect(kg).toHaveValue('65.2')
  accept=true
  await day.fill('2026-11-23')
  await expect(kg).toHaveValue('')
  accept=false
  await goal.fill('62.1')
  await kg.fill('64.0')
  await page.getByRole('button',{name:'体重を保存',exact:true}).click()
  await expect(page.getByText('最新体重：64.0 kg',{exact:false})).toBeVisible()
  const home=page.getByRole('navigation',{name:'メインナビゲーション'}).getByRole('button',{name:'ホーム',exact:true})
  await home.click()
  expect(messages).toHaveLength(3)
  await expect(goal).toHaveValue('62.1')
  await goal.fill('')
  await home.click()
  await expect(home).toHaveAttribute('aria-current','page')
  expect(messages).toHaveLength(3)
})
