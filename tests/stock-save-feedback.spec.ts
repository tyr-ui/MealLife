import {expect,test,type Page} from '@playwright/test'

async function failNextSave(page:Page){
 await page.evaluate(()=>{
   const transaction=IDBDatabase.prototype.transaction
   let failOnce=true
   IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
     if(failOnce&&args[1]==='readwrite'&&this.name==='meallife-local'){
       failOnce=false
       throw Error('架空の在庫保存エラー')
     }
     return transaction.apply(this,args)
   }
 })
}

test('在庫保存失敗を入力欄で案内し、値を保持して再試行する',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'冷蔵庫',exact:true}).click()
 await page.getByRole('button',{name:/在庫追加/}).click()
 await page.getByRole('combobox',{name:'食材',exact:true}).selectOption('egg')
 const qty=page.getByLabel('正味の数量（g）',{exact:true})
 const expiry=page.getByLabel('期限',{exact:true})
 const save=page.getByRole('button',{name:'在庫を保存',exact:true})
 const form=save.locator('xpath=ancestor::form')
 await qty.fill('145')
 await expiry.fill('2028-01-15')
 await failNextSave(page)
 await save.click()
 await expect(form.getByRole('alert')).toContainText('在庫の保存を確認できませんでした')
 await expect(form.getByRole('alert')).toBeInViewport()
 await expect(qty).toHaveValue('145')
 await expect(expiry).toHaveValue('2028-01-15')
 await expect(page.getByRole('button',{name:'卵の在庫を編集'})).toHaveCount(0)
 await save.click()
 await expect(page.getByRole('button',{name:'卵の在庫を編集'})).toHaveCount(1)
 await expect(page.getByText('145 g（概算）',{exact:true})).toBeVisible()
 await expect(form).toHaveCount(0)
 const row=page.getByRole('button',{name:'卵の在庫を編集'}).locator('xpath=ancestor::li')
 await row.getByText('在庫の目安を変更',{exact:true}).click()
 await failNextSave(page)
 await row.getByRole('button',{name:'半分',exact:true}).click()
 await expect(row.getByRole('alert')).toContainText('在庫の変更を確認できませんでした')
 await expect(row.getByRole('alert')).toBeInViewport()
 await expect(row.getByText('145 g（概算）',{exact:true})).toBeVisible()
 await row.getByRole('button',{name:'半分',exact:true}).click()
 await expect(row.getByRole('alert')).toHaveCount(0)
 await expect(row.getByText('145 g（概算）',{exact:true})).toHaveCount(0)
 await expect(page.getByRole('status').filter({hasText:'の在庫を'})).toBeVisible()
})
