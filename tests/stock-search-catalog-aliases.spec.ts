import { expect, test } from '@playwright/test'

test('冷蔵庫は食材名の別名と半角カナで保存場所をまたいで検索できる', async ({ page }) => {
  await page.setViewportSize({width:390,height:844})
  await page.goto('/')
  await page.getByRole('button', { name: '冷蔵庫', exact: true }).click()
  const add = page.getByRole('button', { name: '＋ 在庫追加', exact: true })
  const food = page.getByRole('combobox', { name: '食材', exact: true })
  const save = page.getByRole('button', { name: '在庫を保存', exact: true })
  const quantity = page.getByLabel('正味の数量（g）')
  const refrigerated = page.getByRole('button', { name: '絹ごし豆腐の在庫を編集' })
  const frozen = page.getByRole('button', { name: '木綿豆腐の在庫を編集' })

  await add.click()
  await food.selectOption('tofu')
  await quantity.fill('150')
  await save.click()
  await expect(refrigerated).toBeVisible()
  await add.click()
  await food.selectOption('firmTofu')
  await page.getByRole('combobox', { name: '保存場所' }).selectOption('冷凍')
  await quantity.fill('140')
  await save.click()
  await expect(frozen).toBeVisible()
  await expect(refrigerated).toHaveCount(0)

  const search = page.getByRole('searchbox', { name: '在庫の食材名を検索' })
  for (const value of ['とうふ', 'ﾄｳﾌ']) {
    await search.fill(value)
    await expect(refrigerated).toBeVisible()
    await expect(frozen).toBeVisible()
  }
  await refrigerated.click()
  await quantity.fill('100')
  await save.click()
  await expect(search).toHaveValue('ﾄｳﾌ')
  await expect(refrigerated).toBeVisible()
  await expect(frozen).toBeVisible()
  await page.getByRole('button', { name: '在庫検索をクリア' }).click()
  const selected=page.getByRole('group',{name:'保存場所'}).getByRole('button',{name:'冷凍 1件'})
  await expect(selected).toBeFocused()
  await expect(selected).toBeInViewport()
  await expect(frozen).toBeVisible()
  await expect(refrigerated).toHaveCount(0)
})

test('同じ食材の多数ロットは検索語ごとに一度だけ照合し、保存場所と数量条件を維持する',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'冷蔵庫',exact:true}).click()
 await page.getByRole('button',{name:'＋ 在庫追加',exact:true}).click()
 await page.getByRole('combobox',{name:'食材',exact:true}).selectOption('tofu')
 await page.getByLabel('正味の数量（g）').fill('150')
 await page.getByRole('button',{name:'在庫を保存',exact:true}).click()
 await expect(page.getByRole('button',{name:'絹ごし豆腐の在庫を編集'})).toBeVisible()
 await page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open('meallife-local',1)
   req.onsuccess=()=>resolve(req.result)
   req.onerror=()=>reject(req.error)
  })
  try{
   await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('household','readwrite')
    tx.oncomplete=()=>resolve()
    tx.onerror=tx.onabort=()=>reject(tx.error)
    const storage=tx.objectStore('household')
    const get=storage.get('state')
    get.onsuccess=()=>{
     const saved=get.result, first=saved.state.lots[0]
     saved.state.lots=Array.from({length:80},(_,i)=>({...first,id:crypto.randomUUID(),location:i%2===0?'冷蔵':'冷凍',grams:i===79?0:150}))
     saved.revision++
     storage.put(saved,'state')
    }
   })
  }finally{db.close()}
 })
 await page.reload()
 await page.getByRole('button',{name:'冷蔵庫',exact:true}).click()
 await expect(page.getByRole('button',{name:'絹ごし豆腐の在庫を編集'})).toHaveCount(40)
 await page.evaluate(()=>{
  const original=String.prototype.normalize
  document.body.dataset.stockSearchNormalizations='0'
  String.prototype.normalize=function(...args:Parameters<string['normalize']>){
   if(String(this)==='絹ごし')document.body.dataset.stockSearchNormalizations=String(1+Number(document.body.dataset.stockSearchNormalizations))
   return original.apply(this,args)
  }
 })
 const search=page.getByRole('searchbox',{name:'在庫の食材名を検索'})
 await search.fill('絹ごし')
 const edits=page.getByRole('button',{name:'絹ごし豆腐の在庫を編集'})
 await expect(edits).toHaveCount(79)
 const count=async()=>Number(await page.locator('body').getAttribute('data-stock-search-normalizations'))
 const lookup=await count()
 console.log('SYNTHETIC_STOCK_SEARCH_NORMALIZATIONS',lookup)
 expect(lookup).toBeGreaterThan(0)
 expect(lookup).toBeLessThanOrEqual(4)
 await page.getByRole('checkbox',{name:'0 gのロットを表示'}).check()
 await expect(edits).toHaveCount(80)
 await page.getByRole('button',{name:'在庫検索をクリア'}).click()
 await expect(edits).toHaveCount(40)
})
