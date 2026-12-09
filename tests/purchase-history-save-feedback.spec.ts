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
