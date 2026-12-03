import { expect, test, type Locator, type Page } from '@playwright/test'

async function answer(page: Page, button: Locator, expected: string, accept = false) {
  const response=page.waitForEvent('dialog')
  const click=button.click()
  const dialog=await response
  const message=dialog.message()
  if(accept) await dialog.accept()
  else await dialog.dismiss()
  await click
  expect(message).toContain(expected)
}

test('参照レシピの材料下書きは閉じる・切替・削除を取り消しても保持する', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'献立を開く'}).click()
  const recipes=page.getByRole('heading',{name:'外部レシピの材料メモ',exact:true}).locator('..')
  const title=recipes.getByLabel('参照料理名',{exact:true})
  const weight=recipes.getByLabel('正味量（g）',{exact:true})
  for(const name of ['架空料理A','架空料理B']){
    await recipes.getByRole('button',{name:'＋ 参照レシピの材料を登録'}).click()
    await title.fill(name)
    await recipes.getByLabel('レシピの参照URL').fill('https://example.com/made-up')
    await recipes.getByRole('group',{name:'材料 1',exact:true}).getByRole('combobox').selectOption('tomato')
    await weight.fill('120')
    await recipes.getByRole('button',{name:'材料の下書きを保存',exact:true}).click()
    await expect(title).toHaveCount(0)
  }

  const a=recipes.locator('details').filter({has:page.getByText('架空料理A',{exact:true})})
  const b=recipes.locator('details').filter({has:page.getByText('架空料理B',{exact:true})})
  await recipes.getByText('架空料理A',{exact:true}).click()
  await recipes.getByText('架空料理B',{exact:true}).click()
  await a.getByRole('button',{name:'材料を編集'}).click()
  await weight.fill('166')

  await answer(page,recipes.getByRole('button',{name:'閉じる',exact:true}),'未保存のレシピ入力')
  await expect(weight).toHaveValue('166')
  await answer(page,b.getByRole('button',{name:'材料を編集'}),'未保存のレシピ入力')
  await expect(title).toHaveValue('架空料理A')
  await expect(weight).toHaveValue('166')
  await answer(page,a.getByRole('button',{name:'削除',exact:true}),'未保存のレシピ入力も破棄')
  await expect(weight).toHaveValue('166')
  await answer(page,a.getByRole('button',{name:'削除',exact:true}),'未保存のレシピ入力も破棄',true)
  await expect(title).toHaveCount(0)
  await expect(recipes.getByText('架空料理A',{exact:true})).toHaveCount(0)
  await expect(recipes.getByText('架空料理B',{exact:true})).toBeVisible()
})
