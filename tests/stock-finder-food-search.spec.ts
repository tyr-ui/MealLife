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

test('冷蔵庫で候補を確認する間に別操作で取り消した献立を上書きしない',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 const main=page.getByLabel('主菜・一皿料理')
 await main.selectOption('natto-rice')
 await expect(main).toHaveValue('natto-rice')
 const cooking=page.getByRole('heading',{name:'料理',exact:true,level:2}).locator('..')
 const summary=cooking.locator(':scope > details > summary').filter({hasText:/^冷蔵庫・食材から料理を探す$/})
 await expect(summary).toHaveCount(1)
 await summary.click()
 const selectCandidate=summary.locator('..').getByRole('button',{name:'この料理を選択',exact:true}).first()
 await expect(selectCandidate).toBeVisible()
 // Simulate a second writer committing during confirmation. Its IDB transaction
 // is queued first without refreshing the tab that still shows the old plan.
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
 await selectCandidate.click()
 await expect(page.getByText('献立が更新されました。内容を確認してから候補を選び直してください。',{exact:true})).toBeVisible()
 await page.reload()
 await page.getByRole('button',{name:'献立を開く'}).click()
 await expect(page.getByLabel('主菜・一皿料理')).toHaveValue('')
})

test('文章ですでに適用した食材は重ねて追加できず、条件を解除すると選べる',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 const summary=page.getByText('冷蔵庫・食材から料理を探す',{exact:true})
 await summary.click()
 const finder=summary.locator('..')
 const phrase=finder.getByLabel('料理の条件')
 const search=finder.getByLabel('使いたい食材の検索')
 const select=finder.getByRole('combobox',{name:'使いたい食材（任意）'})
 const egg=select.locator('option[value="egg"]')
 await phrase.fill('鶏卵')
 await search.fill('たまご')
 await expect(egg).toHaveCount(1)
 await finder.getByRole('button',{name:'認識した条件で検索'}).click()
 await expect(egg).toHaveCount(0)
 await expect(finder.getByRole('status')).toContainText('一致する食材は条件に追加済みです。')
 await expect(finder.getByText('文章から適用中の食材：鶏卵',{exact:true})).toBeVisible()
 await expect(finder.getByRole('button',{name:'鶏卵 ×',exact:true})).toHaveCount(0)

 await finder.getByRole('button',{name:'文章条件を解除'}).click()
 await expect(egg).toHaveCount(1)
 await select.selectOption('egg')
 await expect(finder.getByRole('button',{name:'鶏卵 ×',exact:true})).toBeVisible()
 await search.fill('たまご')
 await expect(egg).toHaveCount(0)
 await expect(finder.getByRole('status')).toContainText('一致する食材は条件に追加済みです。')
})
