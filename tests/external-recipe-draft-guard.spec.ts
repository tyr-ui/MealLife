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

test('JSONファイルの読み取り失敗・置き換えの取消では貼り付けた原文と読取結果が残る', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'献立を開く'}).click()
  await page.getByRole('button',{name:'＋ 参照レシピの材料を登録'}).click()
  await page.getByText('構造化レシピデータを取り込む（JSON）',{exact:true}).click()
  const json = page.getByRole('textbox',{name:'レシピJSON',exact:true})
  const upload = page.getByLabel('JSONファイル',{exact:true})
  const original = JSON.stringify({'@type':'Recipe',name:'架空の元レシピ',recipeIngredient:['トマト 60g']})
  const replacement = JSON.stringify({'@type':'Recipe',name:'架空のファイル料理',recipeIngredient:['キャベツ 80g']})
  await json.fill(original)
  await page.getByRole('button',{name:'JSONを読み取る',exact:true}).click()
  await expect(page.getByText('料理名：架空の元レシピ',{exact:true})).toBeVisible()
  await upload.setInputFiles({ name:'invalid.json', mimeType:'application/json', buffer:Buffer.from('壊れたJSON') })
  await expect(page.getByText(/JSON形式のレシピデータを指定/)).toBeVisible()
  await expect(json).toHaveValue(original,{timeout:3000})
  await expect(page.getByText('料理名：架空の元レシピ',{exact:true})).toBeVisible()
  const choose = () => upload.setInputFiles({ name:'valid.json', mimeType:'application/json', buffer:Buffer.from(replacement) })
  const confirm = async (accept: boolean) => {
    let prompt = ''
    page.once('dialog',async d=>{prompt=d.message();await (accept?d.accept():d.dismiss())})
    await choose()
    await expect.poll(()=>prompt).toContain('現在のJSON入力と読取結果')
  }
  await confirm(false)
  await expect(json).toBeEnabled()
  await expect(json).toHaveValue(original)
  await expect(page.getByText('料理名：架空の元レシピ',{exact:true})).toBeVisible()
  await confirm(true)
  await expect(json).toHaveValue(replacement)
  await expect(page.getByText('料理名：架空のファイル料理',{exact:true})).toBeVisible()
  await expect(page.getByRole('textbox',{name:'参照料理名',exact:true})).toHaveValue('')
})

test('ファイル読取中は以前のJSONを反映できず、破棄して閉じた後は確認が出ない', async ({page})=>{
  await page.addInitScript(()=>{
    const callbacks:Array<()=>void>=[]
    const real=File.prototype.text
    Object.defineProperty(File.prototype,'text',{value:async function(this:File){
      const text=await real.call(this)
      if(this.name==='slow-recipe.json')await new Promise<void>(resolve=>callbacks.push(resolve))
      return text
    }})
    Object.defineProperty(window,'pendingRecipeRead',{value:()=>callbacks.length})
    Object.defineProperty(window,'finishRecipeRead',{value:()=>callbacks.shift()?.()})
  })
  const finish=async()=>{
    await expect.poll(()=>page.evaluate(()=>Reflect.get(window,'pendingRecipeRead')())).toBe(1)
    await page.evaluate(()=>Reflect.get(window,'finishRecipeRead')())
  }
  await page.goto('/')
  await page.getByRole('button',{name:'献立を開く'}).click()
  await page.getByRole('button',{name:'＋ 参照レシピの材料を登録'}).click()
  await page.getByText('構造化レシピデータを取り込む（JSON）',{exact:true}).click()
  const json=page.getByRole('textbox',{name:'レシピJSON',exact:true})
  const original=JSON.stringify({'@type':'Recipe',name:'架空の元レシピ',recipeIngredient:['トマト 60g']})
  const replacement=JSON.stringify({'@type':'Recipe',name:'架空の新レシピ',recipeIngredient:['キャベツ 80g']})
  const upload=()=>page.getByLabel('JSONファイル',{exact:true}).setInputFiles({name:'slow-recipe.json',mimeType:'application/json',buffer:Buffer.from(replacement)})
  await json.fill(original)
  await page.getByRole('button',{name:'JSONを読み取る',exact:true}).click()
  const apply=page.getByRole('button',{name:'登録欄と材料確認へ反映',exact:true})
  const title=page.getByRole('textbox',{name:'参照料理名',exact:true})
  await upload()
  await expect(json).toBeDisabled()
  await expect(apply).toBeDisabled({timeout:1500})
  await expect(page.getByText('JSONファイルを読み取っています。',{exact:true})).toBeVisible()
  const prompts:string[]=[]
  let discard=false
  page.on('dialog',async d=>{prompts.push(d.message());await (discard?d.accept():d.dismiss())})
  await finish()
  await expect(json).toBeEnabled()
  expect(prompts).toEqual([expect.stringContaining('現在のJSON入力と読取結果')])
  await expect(json).toHaveValue(original)
  await expect(apply).toBeEnabled()
  await expect(title).toHaveValue('')
  await upload()
  await expect(apply).toBeDisabled()
  discard=true
  await page.getByRole('button',{name:'閉じる',exact:true}).click()
  await expect(json).toHaveCount(0)
  discard=false
  await finish()
  await page.getByRole('button',{name:'＋ 参照レシピの材料を登録'}).click()
  await expect(title).toHaveValue('')
  expect(prompts).toEqual([expect.stringContaining('現在のJSON入力と読取結果'),expect.stringContaining('破棄して閉じますか')])
})
