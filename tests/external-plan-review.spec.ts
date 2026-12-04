import { expect, test } from '@playwright/test'

test('外部レシピの調理時間を変更したら献立登録前に確認し直す', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'献立を開く'}).click()
  const recipes=page.getByRole('heading',{name:'外部レシピの材料メモ',exact:true}).locator('..')
  await recipes.getByRole('button',{name:'＋ 参照レシピの材料を登録'}).click()
  await recipes.getByLabel('参照料理名',{exact:true}).fill('架空の外部献立')
  await recipes.getByLabel('レシピの参照URL').fill('https://example.com/made-up')
  await recipes.getByRole('group',{name:'材料 1',exact:true}).getByRole('combobox').selectOption('tomato')
  await recipes.getByLabel('正味量（g）',{exact:true}).fill('120')
  await recipes.getByRole('button',{name:'材料の下書きを保存',exact:true}).click()
  const panel=page.locator('summary').getByText('登録した外部レシピを献立へ',{exact:true})
  const picker=panel.locator('..')
  await panel.click()
  const recipe=picker.getByRole('combobox')
  await expect(recipe.getByRole('option',{name:'架空の外部献立',exact:true})).toHaveCount(1)
  await recipe.selectOption({label:'架空の外部献立'})
  const minutes=picker.getByLabel('調理時間（分）',{exact:true})
  const reviewed=picker.getByRole('checkbox',{name:'全材料・正味量・原材料表示・調理条件を確認した'})
  const submit=picker.getByRole('button',{name:'選択中の献立に登録',exact:true})
  await expect(reviewed).toBeDisabled()
  await minutes.fill('12')
  await reviewed.check()
  await expect(submit).toBeEnabled()
  await minutes.fill('18')
  await expect(reviewed).not.toBeChecked()
  await expect(submit).toBeDisabled()
  await reviewed.check()
  await expect(submit).toBeEnabled()
})


test('外部レシピの確定中に取り消された献立を上書きしない', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'献立を開く'}).click()
  const main=page.getByLabel('主菜・一皿料理')
  await main.selectOption('natto-rice')
  await expect(main).toHaveValue('natto-rice')
  const recipes=page.getByRole('heading',{name:'外部レシピの材料メモ',exact:true}).locator('..')
  await recipes.getByRole('button',{name:'＋ 参照レシピの材料を登録'}).click()
  await recipes.getByLabel('参照料理名',{exact:true}).fill('架空の外部献立')
  await recipes.getByLabel('レシピの参照URL').fill('https://example.com/made-up')
  await recipes.getByRole('group',{name:'材料 1',exact:true}).getByRole('combobox').selectOption('tomato')
  await recipes.getByLabel('正味量（g）',{exact:true}).fill('120')
  await recipes.getByRole('button',{name:'材料の下書きを保存',exact:true}).click()
  const cooking=page.getByRole('heading',{name:'料理',exact:true,level:2}).locator('..')
  const panel=cooking.locator(':scope > details > summary').filter({hasText:/^登録した外部レシピを献立へ$/})
  await panel.click()
  const picker=panel.locator('..')
  await picker.getByRole('combobox').selectOption({label:'架空の外部献立'})
  await picker.getByLabel('調理時間（分）',{exact:true}).fill('12')
  await picker.getByRole('checkbox',{name:'全材料・正味量・原材料表示・調理条件を確認した'}).check()
  const submit=picker.getByRole('button',{name:'選択中の献立に登録',exact:true})
  // Queue an independent IndexedDB save before the confirmed update.
  await page.evaluate(async()=>{
   const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('meallife-local',1)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
   })
   window.confirm=()=>{
    const tx=db.transaction('household','readwrite')
    tx.oncomplete=()=>db.close()
    const store=tx.objectStore('household')
    const request=store.get('state')
    request.onsuccess=()=>{
     const saved=request.result
     const slot=saved?.state.slots.find((item:{recipeId:string|null})=>item.recipeId==='natto-rice')
     if(!slot){tx.abort();return}
     slot.recipeId=null
     slot.componentIds=[]
     saved.revision++
     store.put(saved,'state')
    }
    return true
   }
  })
  await submit.click()
  await expect(page.getByText('献立が更新されました。内容を確認してから外部レシピを選び直してください。',{exact:true})).toBeVisible()
  await page.reload()
  await page.getByRole('button',{name:'献立を開く'}).click()
  await expect(page.getByLabel('主菜・一皿料理')).toHaveValue('')
})
