import { expect, test, type Page } from '@playwright/test'

async function openActivity(page:Page){
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  const nav=page.getByRole('navigation',{name:'メインナビゲーション'})
  await nav.getByRole('button',{name:'栄養',exact:true}).click()
  return {
    date:page.getByLabel('対象日',{exact:true}),
    kind:page.getByRole('combobox',{name:'活動区分',exact:true}),
    save:page.getByRole('button',{name:'活動記録を保存',exact:true}),
    shop:nav.getByRole('button',{name:'買い物',exact:true}),
  }
}

test('対象日を切り替えるとき、取消なら未保存の活動記録を保持する',async({page})=>{
  const {date,kind}=await openActivity(page)
  await date.fill('2026-11-21')
  await kind.selectOption('training')
  let dialogText=''
  let confirm=false
  page.on('dialog',async d=>{dialogText=d.message();await (confirm?d.accept():d.dismiss())})
  await date.fill('2026-11-22')
  await expect(date).toHaveValue('2026-11-21',{timeout:3000})
  expect(dialogText).toContain('未保存の活動入力')
  await expect(kind).toHaveValue('training')
  confirm=true
  await date.fill('2026-11-22')
  await expect(date).toHaveValue('2026-11-22')
  await expect(kind).toHaveValue('usual')
})

test('活動入力はメンバー変更とタブ移動で保持し、保存後は警告しない',async({page})=>{
  const {kind,save,shop}=await openActivity(page)
  const member=page.getByRole('combobox',{name:'メンバー',exact:true})
  const selected=await member.inputValue()
  const next=await member.locator('option').evaluateAll((options,current)=>{
    return options.map(o=>(o as HTMLOptionElement).value).find(value=>value!==current)
  },selected)
  expect(next).toBeDefined()
  await kind.selectOption('active')
  const prompts:string[]=[]
  page.on('dialog',async d=>{prompts.push(d.message());await d.dismiss()})
  await member.selectOption(next!)
  await expect(member).toHaveValue(selected)
  await shop.click()
  await expect(kind).toHaveValue('active')
  expect(prompts).toEqual([
    expect.stringContaining('未保存の活動入力'),
    expect.stringContaining('未保存の活動入力'),
  ])
  await save.click()
  await expect(page.getByText('保存しました。',{exact:true})).toBeVisible()
  await shop.click()
  await expect(page.getByRole('heading',{name:'買い物',exact:true})).toBeVisible()
  expect(prompts).toHaveLength(2)
})
