import { expect, test, type Locator, type Page } from '@playwright/test'

async function answerDialog(page:Page, button:Locator, wording:string, accept=false){
  const response=page.waitForEvent('dialog')
  const click=button.click()
  const dialog=await response
  const message=dialog.message()
  if(accept)await dialog.accept()
  else await dialog.dismiss()
  await click
  expect(message).toContain(wording)
}

test('外食の下書きは閉じる・切替・削除の取消では消えない', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'栄養',exact:true}).click()
  const external=page.getByRole('heading',{name:/外食・間食・コンビニ食/}).locator('..')
  const newEntry=external.getByRole('button',{name:'外食・間食を記録'})
  const name=external.getByLabel('食事名')
  await newEntry.click()
  await name.fill('架空の外食')
  await external.getByRole('button',{name:'食事記録を保存',exact:true}).click()
  const row=external.locator('article').filter({hasText:'架空の外食'})
  await expect(row).toBeVisible()
  await row.getByRole('button',{name:'編集',exact:true}).click()
  await name.fill('未保存の架空の外食')
  await answerDialog(page,external.getByRole('button',{name:'閉じる',exact:true}),'未保存の食事入力')
  await expect(name).toHaveValue('未保存の架空の外食')
  await answerDialog(page,newEntry,'未保存の食事入力')
  await expect(name).toHaveValue('未保存の架空の外食')
  await answerDialog(page,page.getByRole('button',{name:'買い物',exact:true}),'未保存の食事入力')
  await expect(name).toHaveValue('未保存の架空の外食')
  const member=page.getByLabel('メンバー',{exact:true})
  const options=await member.locator('option').evaluateAll(nodes=>nodes.map(node=>(node as HTMLOptionElement).value))
  const current=await member.inputValue()
  expect(options.length).toBeGreaterThan(1)
  const response=page.waitForEvent('dialog')
  const change=member.selectOption(options.find(value=>value!==current)!)
  const dialog=await response
  expect(dialog.message()).toContain('未保存の食事入力')
  await dialog.dismiss();await change
  await expect(member).toHaveValue(current)
  await expect(name).toHaveValue('未保存の架空の外食')
  const remove=row.getByRole('button',{name:'削除',exact:true})
  await answerDialog(page,remove,'未保存の食事入力も破棄')
  await expect(name).toHaveValue('未保存の架空の外食')
  await answerDialog(page,remove,'未保存の食事入力も破棄',true)
  await expect(name).toHaveCount(0)
  await expect(row).toHaveCount(0)
  await newEntry.click()
  await name.fill('保存する外食')
  await external.getByRole('button',{name:'食事記録を保存',exact:true}).click()
  await expect(name).toHaveCount(0)
  const prompts:string[]=[]
  const capture=async(dialog:import('@playwright/test').Dialog)=>{prompts.push(dialog.message());await dialog.dismiss()}
  page.on('dialog',capture)
  await page.getByRole('button',{name:'買い物',exact:true}).click()
  await expect(page.getByRole('heading',{name:'買い物',exact:true})).toBeVisible()
  expect(prompts).toEqual([])
  page.off('dialog',capture)
})
