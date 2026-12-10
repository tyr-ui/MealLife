import { expect, test } from '@playwright/test'

test('レシピの参照先を入力中は画面移動を取り消せ、保存後は確認なしで移動できる', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  const library = page.getByRole('heading', { name: 'レシピの参照先', exact: true }).locator('..')
  await library.getByText('新しい参照先を登録', { exact: true }).click()
  const title = library.getByLabel('料理名', { exact: true })
  const url = library.getByLabel('参照URL', { exact: true })
  await title.fill('架空の献立メモ')
  await url.fill('https://example.invalid/recipe')
  const messages: string[] = []
  page.on('dialog', async dialog => {
    messages.push(dialog.message())
    await dialog.dismiss()
  })
  const shopping = page.getByRole('navigation', { name: 'メインナビゲーション' }).getByRole('button', { name: '買い物', exact: true })
  await shopping.click()
  expect(messages).toEqual([expect.stringContaining('未保存のレシピの参照先')])
  await expect(title).toHaveValue('架空の献立メモ')
  await expect(url).toHaveValue('https://example.invalid/recipe')
  await library.getByRole('button', { name: '参照先を保存' }).click()
  await expect(library.getByRole('link', { name: '架空の献立メモ' })).toBeVisible()
  await expect(title).toHaveValue('')
  await shopping.click()
  await expect(page.getByRole('heading', { name: '買い物', exact: true })).toBeVisible()
  expect(messages).toHaveLength(1)
})

test('参照先の画像だけを選択しても警告し、画像を外した後は警告しない', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  const library = page.getByRole('heading', { name: 'レシピの参照先', exact: true }).locator('..')
  await library.getByText('新しい参照先を登録', { exact: true }).click()
  const image = library.getByLabel('完成イメージ（任意）', { exact: true })
  await image.setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from('dummy; never saved') })
  const messages: string[] = []
  page.on('dialog', async dialog => { messages.push(dialog.message()); await dialog.dismiss() })
  const shopping = page.getByRole('navigation', { name: 'メインナビゲーション' }).getByRole('button', { name: '買い物', exact: true })
  await shopping.click()
  expect(messages).toEqual([expect.stringContaining('未保存のレシピの参照先')])
  await expect.poll(() => image.evaluate(input => (input as HTMLInputElement).files?.[0]?.name)).toBe('fixture.png')
  await image.setInputFiles([])
  await shopping.click()
  await expect(page.getByRole('heading', { name: '買い物', exact: true })).toBeVisible()
  expect(messages).toHaveLength(1)
})


test('画像の読み込み中に参照先の入力を破棄すると、後から旧画面の保存が実行されない', async ({ page }) => {
  await page.addInitScript(() => {
    const original = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'delayed-recipe.png') return original.call(this)
      return new Promise<ArrayBuffer>(resolve => {
        const release = () => { resolve(new Uint8Array([137,80,78,71,13,10,26,10]).buffer) }
        window.addEventListener('finish-delayed-recipe', release, { once: true })
        document.documentElement.dataset.recipeReadPending = 'yes'
      })
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  const library = page.getByRole('heading', { name: 'レシピの参照先', exact: true }).locator('..')
  await library.getByText('新しい参照先を登録', { exact: true }).click()
  await library.getByLabel('料理名', { exact: true }).fill('架空の破棄する参照先')
  await library.getByLabel('参照URL', { exact: true }).fill('https://example.invalid/discarded')
  await library.getByLabel('完成イメージ（任意）', { exact: true }).setInputFiles({ name: 'delayed-recipe.png', mimeType: 'image/png', buffer: Buffer.from([137,80,78,71,13,10,26,10]) })
  await library.getByRole('button', { name: '参照先を保存' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-recipe-read-pending', 'yes')
  page.once('dialog', async dialog => { expect(dialog.message()).toContain('未保存のレシピの参照先'); await dialog.accept() })
  await page.getByRole('navigation', { name: 'メインナビゲーション' }).getByRole('button', { name: '買い物', exact: true }).click()
  await expect(page.getByRole('heading', { name: '買い物', exact: true })).toBeVisible()
  await page.evaluate(async () => { window.dispatchEvent(new Event('finish-delayed-recipe')); await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  await page.getByRole('navigation', { name: 'メインナビゲーション' }).getByRole('button', { name: '献立', exact: true }).click()
  await expect(library).toBeVisible()
  await expect(library.getByRole('link', { name: '架空の破棄する参照先' })).toHaveCount(0)
  await expect(page.getByText('レシピの参照先を保存しました。', { exact: true })).toHaveCount(0)
})

test('レシピ参照先の削除を確認し、取消・保存失敗では参照先と下書きを残す',async({page})=>{
 await page.setViewportSize({width:320,height:568})
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 const library=page.getByRole('heading',{name:'レシピの参照先',exact:true}).locator('..')
 await library.getByText('新しい参照先を登録',{exact:true}).click()
 const title=library.getByLabel('料理名',{exact:true})
 const url=library.getByLabel('参照URL',{exact:true})
 for(const id of ['A','B']){
  await title.fill('架空レシピ'+id)
  await url.fill('https://example.invalid/recipe-'+id)
  await library.getByRole('button',{name:'参照先を保存'}).click()
  await expect(library.getByRole('link',{name:'架空レシピ'+id})).toBeVisible()
 }
 await title.fill('あとで登録する架空レシピ')
 const row=library.getByRole('listitem').filter({has:page.getByRole('link',{name:'架空レシピA'})})
 const remove=row.getByRole('button',{name:'架空レシピAの参照先を削除'})
 let prompt=''
 page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.dismiss()})
 await remove.click()
 expect(prompt).toContain('架空レシピA')
 await expect(row).toBeVisible()
 await page.evaluate(()=>{
  const transaction=IDBDatabase.prototype.transaction
  let fail=true
  IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
   if(fail&&args[1]==='readwrite'&&this.name==='meallife-local'){fail=false;throw Error('架空の削除保存エラー')}
   return transaction.apply(this,args)
  }
 })
 page.once('dialog',dialog=>dialog.accept())
 await remove.click()
 await expect(row.getByRole('alert')).toContainText('削除できませんでした')
 await expect(title).toHaveValue('あとで登録する架空レシピ')
 page.once('dialog',dialog=>dialog.accept())
 await remove.click()
 await expect(row).toHaveCount(0)
 await expect(library.getByRole('link',{name:'架空レシピB'})).toBeVisible()
 await expect(title).toHaveValue('あとで登録する架空レシピ')
})
