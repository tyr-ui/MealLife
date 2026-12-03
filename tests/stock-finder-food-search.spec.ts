import { expect, test } from '@playwright/test'

test('料理検索で食材名のかな表記を吸収して登録食材を選べる',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 const summary=page.getByText('冷蔵庫・食材から料理を探す',{exact:true})
 await summary.click()
 const search=page.getByLabel('使いたい食材の検索')
 const choose=page.getByRole('combobox',{name:'使いたい食材（任意）'})
 for(const name of ['とまと','ﾄﾏﾄ']){
  await search.fill(name)
  await expect(choose.locator('option')).toHaveCount(2)
  await expect(choose.locator('option[value="tomato"]')).toHaveText('トマト')
 }
 await choose.selectOption('tomato')
 await expect(page.getByRole('button',{name:'トマト ×',exact:true})).toBeVisible()
 await expect(search).toHaveValue('')
 await search.fill('とうふ')
 await expect(choose.locator('option[value="tofu"]')).toHaveText('絹ごし豆腐')
 await expect(choose.locator('option[value="firmTofu"]')).toHaveText('木綿豆腐')
 await search.fill('存在しない食材')
 await expect(page.getByText('追加できる食材が見つかりません。食材名を変えてください。',{exact:true})).toBeVisible()
 await expect(choose.locator('option')).toHaveCount(1)
})
