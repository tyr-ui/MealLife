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

test('参照レシピの手入力と取込中の文章はタブ移動を取り消すと残る', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'献立を開く'}).click()
  const recipes=page.getByRole('heading',{name:'外部レシピの材料メモ',exact:true}).locator('..')
  const start=recipes.getByRole('button',{name:'＋ 参照レシピの材料を登録'})
  const title=recipes.getByLabel('参照料理名',{exact:true})
  const shopping=page.getByRole('navigation',{name:'メインナビゲーション'}).getByRole('button',{name:'買い物',exact:true})
  const plan=page.getByRole('navigation',{name:'メインナビゲーション'}).getByRole('button',{name:'献立',exact:true})
  await start.click()
  await title.fill('架空料理の未保存入力')
  const prompts:string[]=[]
  let discard=false
  page.on('dialog',async dialog=>{prompts.push(dialog.message());await (discard?dialog.accept():dialog.dismiss())})
  await shopping.click()
  expect(prompts).toEqual([expect.stringContaining('未保存のレシピ入力')])
  await expect(title).toHaveValue('架空料理の未保存入力')
  // With the main fields restored, pasted but unconfirmed material alone still counts.
  await title.fill('')
  await recipes.getByText('材料一覧をまとめて貼り付ける',{exact:true}).click()
  const raw=recipes.getByRole('textbox',{name:'材料一覧',exact:true})
  await raw.fill('トマト 60g')
  await shopping.click()
  expect(prompts).toHaveLength(2)
  await expect(raw).toHaveValue('トマト 60g')
  await raw.fill('')
  await recipes.getByText('構造化レシピデータを取り込む（JSON）',{exact:true}).click()
  const json=recipes.getByRole('textbox',{name:'レシピJSON',exact:true})
  await json.fill('{"name":"架空JSON"}')
  await shopping.click()
  expect(prompts).toHaveLength(3)
  await expect(json).toHaveValue('{"name":"架空JSON"}')
  await json.fill('')
  // Restoring every input allows navigation without a spurious warning.
  await shopping.click()
  await expect(page.getByRole('heading',{name:'買い物',exact:true})).toBeVisible()
  expect(prompts).toHaveLength(3)
  await plan.click()
  await expect(title).toHaveCount(0)
  await start.click()
  await title.fill('架空の破棄する入力')
  discard=true
  await shopping.click()
  expect(prompts).toHaveLength(4)
  await expect(page.getByRole('heading',{name:'買い物',exact:true})).toBeVisible()
  await plan.click()
  await expect(title).toHaveCount(0)
})
