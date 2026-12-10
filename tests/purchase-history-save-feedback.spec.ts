import {expect,test} from '@playwright/test'

test('購入実績の保存に失敗しても対象行に金額と数量を残し、再試行できる',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
 await page.getByRole('button',{name:'買い物',exact:true}).click()
 await page.getByRole('button',{name:'パックごはんを購入済みにする'}).click()
 await page.getByRole('button',{name:'納豆（たれなし）を購入済みにする'}).click()
 const rice=page.locator('details').filter({has:page.getByText(/^2026-11-23 パックごはん/)})
 const natto=page.locator('details').filter({has:page.getByText('2026-11-23 納豆（たれなし）',{exact:true})})
 await rice.locator('summary').click()
 await natto.locator('summary').click()
 const price=rice.getByLabel('実際に支払った商品代（税込円）')
 const grams=rice.getByLabel('購入時の正味量（g）')
 const save=rice.getByRole('button',{name:'購入実績を保存'})
 await price.fill('168')
 await grams.fill('175')
 await page.evaluate(()=>{
  const transaction=IDBDatabase.prototype.transaction
  let failOnce=true
  IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
   if(failOnce&&args[1]==='readwrite'&&this.name==='meallife-local'){
    failOnce=false
    throw Error('架空の購入実績保存エラー')
   }
   return transaction.apply(this,args)
  }
 })
 await save.click()
 await expect(rice.getByRole('alert')).toContainText('この購入実績を保存できませんでした',{timeout:1500})
 await expect(rice.getByRole('alert')).toBeInViewport()
 await expect(natto.getByRole('alert')).toHaveCount(0)
 await expect(price).toHaveValue('168')
 await expect(grams).toHaveValue('175')
 await expect(page.getByText('入力済みの食材支出 0円 ／ 金額未入力 2件',{exact:true})).toBeVisible()
 await save.click()
 await expect(rice.getByRole('alert')).toHaveCount(0)
 await expect(page.getByText('入力済みの食材支出 168円 ／ 金額未入力 1件',{exact:true})).toBeVisible()
})

test('購入実績の保存待ち中は共有するレシート候補と購入欄を操作できず、保存後に再開できる',async({page})=>{
 await page.setViewportSize({width:320,height:568})
 await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
 await page.getByRole('button',{name:'買い物',exact:true}).click()
 await page.getByRole('button',{name:'パックごはんを購入済みにする'}).click()
 const history=page.getByRole('heading',{name:'週の購入履歴',exact:true}).locator('..')
 const rice=history.locator('details').filter({has:page.getByText(/^2026-11-23 パックごはん/)})
 await rice.locator('summary').click()
 await rice.getByLabel('実際に支払った商品代（税込円）').fill('168')
 await page.evaluate(()=>{
  const original=IDBDatabase.prototype.transaction
  const gate={blocked:false,release:()=>{}}
  Object.assign(window,{purchaseSaveGate:gate})
  IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
   const tx=original.apply(this,args)
   if(args[1]==='readwrite'&&this.name==='meallife-local'&&!gate.blocked){
    gate.blocked=true
    const name=tx.objectStoreNames.item(0)
    if(!name)throw Error('Missing store')
    const store=tx.objectStore(name)
    let holding=true
    gate.release=()=>{holding=false}
    const keep=()=>{if(holding){const req=store.count();req.onsuccess=keep}}
    keep()
   }
   return tx
  }
 })
 await rice.getByRole('button',{name:'購入実績を保存'}).click()
 await expect(history.getByRole('status').filter({hasText:'購入実績を保存中です。'})).toBeVisible()
 await expect(history.locator('div[inert][aria-busy="true"]')).toHaveCount(1)
 await page.evaluate(()=>{(window as unknown as {purchaseSaveGate:{release:()=>void}}).purchaseSaveGate.release()})
 await expect(history.getByText('入力済みの食材支出 168円 ／ 金額未入力 0件',{exact:true})).toBeVisible()
 await expect(history.locator('div[inert]')).toHaveCount(0)
 await history.getByText('レシートの認識テキストから金額を入力',{exact:true}).click()
 await history.getByLabel('商品名と金額の認識テキスト').fill('架空食材 100円')
 await expect(history.getByRole('button',{name:'金額候補を抽出'})).toBeEnabled()
})
