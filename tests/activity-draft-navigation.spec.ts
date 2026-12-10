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

test('活動記録が別タブで変わったら、未保存入力を残して上書きを防ぐ',async({page,context})=>{
  const {kind,save}=await openActivity(page)
  await kind.selectOption('rest')
  await save.click()
  await expect(page.getByText(/休養日 ／ 設定/)).toBeVisible()
  const peer=await context.newPage()
  const remote=await openActivity(peer)
  await expect(remote.kind).toHaveValue('rest')
  await kind.selectOption('active')
  await remote.kind.selectOption('training')
  await remote.save.click()
  await expect(peer.getByText(/運動・筋トレ日 ／ 設定/)).toBeVisible()
  await page.bringToFront()
  await expect(page.getByText(/運動・筋トレ日 ／ 設定/)).toBeVisible()
  await expect(kind).toHaveValue('active')
  await expect(page.getByRole('alert')).toContainText('この日の活動記録が別の画面で変更されました')
  await expect(save).toBeDisabled()
  await expect(page.getByRole('button',{name:'削除',exact:true})).toBeDisabled()
  const restore=page.getByRole('button',{name:'最新の活動記録を読み込む',exact:true})
  page.once('dialog',dialog=>dialog.dismiss())
  await restore.click()
  await expect(kind).toHaveValue('active')
  await expect(save).toBeDisabled()
  page.once('dialog',dialog=>dialog.accept())
  await restore.click()
  await expect(kind).toHaveValue('training')
  await expect(save).toBeEnabled()
  await kind.selectOption('usual')
  await save.click()
  await peer.bringToFront()
  await expect(peer.getByText(/通常日 ／ 設定/)).toBeVisible()
})

test('活動記録の保存中は日付と活動区分を編集できず、完了後に入力を再開できる',async({page})=>{
 const {date,kind,save}=await openActivity(page)
 // Hold IndexedDB writes before opening a transaction; do not modify production data.
 await page.evaluate(()=>{
  const original=IDBDatabase.prototype.transaction
  const state={blocked:false,release:()=>{}}
  Object.assign(window,{activitySaveGate:state})
  IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
   const tx=original.apply(this,args)
   if(args[1]==='readwrite'&&!state.blocked){
    state.blocked=true
    const name=tx.objectStoreNames.item(0)
    if(!name)throw Error('No object store in test transaction')
    const store=tx.objectStore(name)
    let holding=true
    state.release=()=>{holding=false}
    const keep=()=>{if(holding){const req=store.count();req.onsuccess=keep}}
    keep()
   }
   return tx
  }
 })
 await kind.selectOption('training')
 await save.click()
 await expect(page.getByText('活動記録を保存中です。',{exact:true})).toBeVisible()
 await expect(date).toBeDisabled();await expect(kind).toBeDisabled();await expect(save).toBeDisabled()
 await page.evaluate(()=>{(window as unknown as {activitySaveGate:{release:()=>void}}).activitySaveGate.release()})
 await expect(page.getByText(/運動・筋トレ日 ／ 設定/)).toBeVisible()
 await expect(date).toBeEnabled();await expect(kind).toBeEnabled();await expect(save).toBeEnabled()
 await expect(kind).toHaveValue('training')
})
