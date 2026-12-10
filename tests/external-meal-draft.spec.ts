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

test('別タブで食事記録が更新・削除されたら、編集中の内容を残し古い保存を止める',async({page,context})=>{
  const date=new Date('2026-11-23T10:00:00Z')
  const open=async(p:Page)=>{
    await p.clock.setFixedTime(date)
    await p.goto('/')
    await p.getByRole('button',{name:'栄養',exact:true}).click()
    return p.getByRole('heading',{name:/外食・間食・コンビニ食/}).locator('..')
  }
  const external=await open(page)
  const name=external.getByLabel('食事名')
  const save=external.getByRole('button',{name:'食事記録を保存',exact:true})
  const initial='架空の食事'
  const latest='別タブで保存した架空の食事'
  const draft='手元の未保存の食事'
  const record=(section:Locator,title:string)=>section.locator('article').filter({hasText:title})
  await external.getByRole('button',{name:'外食・間食を記録'}).click()
  await name.fill(initial)
  await save.click()
  await record(external,initial).getByRole('button',{name:'編集',exact:true}).click()
  await name.fill(draft)
  const peer=await context.newPage()
  try{
    const other=await open(peer)
    await record(other,initial).getByRole('button',{name:'編集',exact:true}).click()
    await other.getByLabel('食事名').fill(latest)
    await other.getByRole('button',{name:'食事記録を保存',exact:true}).click()
    await expect(record(other,latest)).toBeVisible()
    await page.bringToFront()
    await expect(record(external,latest)).toBeVisible()
    await expect(name).toHaveValue(draft)
    await expect(save).toBeDisabled({timeout:1500})
    await expect(external.getByRole('alert')).toContainText('別の画面で変更')
    const reload=external.getByRole('button',{name:'最新の食事記録を読み込む',exact:true})
    await answerDialog(page,reload,'未保存の食事入力')
    await expect(name).toHaveValue(draft)
    await answerDialog(page,reload,'未保存の食事入力',true)
    await expect(name).toHaveValue(latest)
    await expect(save).toBeEnabled()
    await name.fill(draft)
    await peer.bringToFront()
    await answerDialog(peer,record(other,latest).getByRole('button',{name:'削除',exact:true}),'食事記録を削除',true)
    await expect(record(other,latest)).toHaveCount(0)
    await page.bringToFront()
    await expect(external.getByRole('alert')).toContainText('見つかりません')
    await expect(name).toHaveValue(draft)
    await expect(save).toBeDisabled()
    await expect(reload).toHaveCount(0)
  }finally{await peer.close()}
})

test('外食の保存待ち中は同じ下書きに追記できず、保存失敗後は入力を直して再試行できる',async({page})=>{
  await page.setViewportSize({width:320,height:568})
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
  await page.goto('/')
  await page.getByRole('button',{name:'栄養',exact:true}).click()
  const external=page.getByRole('heading',{name:/外食・間食・コンビニ食/}).locator('..')
  await external.getByRole('button',{name:'外食・間食を記録'}).click()
  const name=external.getByLabel('食事名')
  const kcal=external.getByLabel('エネルギー（kcal）',{exact:true})
  await name.fill('架空の保存待ち外食')
  await kcal.fill('175')
  await page.evaluate(()=>{
    const transaction=IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
      const tx=transaction.apply(this,args)
      if(args[1]==='readwrite'&&this.name==='meallife-local'){
        IDBDatabase.prototype.transaction=transaction
        const storeName=tx.objectStoreNames.item(0)
        if(!storeName)throw Error('Missing store')
        const store=tx.objectStore(storeName)
        let holding=true
        Object.assign(window,{abortExternalMealSave:()=>{holding=false;tx.abort()}})
        const keep=()=>{if(holding){const req=store.count();req.onsuccess=keep}}
        keep()
      }
      return tx
    }
  })
  const save=external.getByRole('button',{name:'食事記録を保存',exact:true})
  try{
    await save.click()
    await expect(save).toBeDisabled()
    await expect(name).toBeDisabled({timeout:1500})
    await expect(kcal).toBeDisabled()
    await expect(external.getByRole('status')).toHaveText('食事記録を保存中…')
    await expect(external.getByRole('status')).toBeInViewport()
  }finally{
    await page.evaluate(()=>{(window as unknown as {abortExternalMealSave?:()=>void}).abortExternalMealSave?.()})
  }
  await expect(external.getByRole('alert')).toContainText('保存できませんでした')
  await expect(external.getByRole('alert')).toBeInViewport()
  await expect(name).toHaveValue('架空の保存待ち外食')
  await expect(kcal).toHaveValue('175')
  await expect(external.getByText('食事記録を保存中…',{exact:true})).toHaveCount(0)
  await expect(name).toBeEnabled()
  await kcal.fill('200')
  await save.click()
  const saved=external.locator('article').filter({hasText:'架空の保存待ち外食'})
  await expect(saved).toContainText('200 kcal')
  await expect(external.locator('article')).toHaveCount(1)
})
