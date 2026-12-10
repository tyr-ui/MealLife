import { expect, test } from '@playwright/test'

test('static shortcut entry opens health review and requires explicit clipboard action', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: async () => JSON.stringify({ version: 1, date: '2026-11-30', steps: 8500, activeKcal: 420 }),
    } })
  })
  await page.goto('/#health-import')
  await expect(page.getByRole('heading', { name: '栄養', exact: true })).toBeVisible()
  const panel = page.locator('#health-import-panel')
  await expect(panel.getByRole('button', { name: 'クリップボードから活動データを確認' })).toBeVisible()
  await expect(panel.getByText('2026-11-30：歩数', { exact: false })).toHaveCount(0)
  await panel.getByRole('button', { name: 'クリップボードから活動データを確認' }).click()
  await expect(panel.getByText('2026-11-30：歩数 8,500歩', { exact: false })).toBeVisible()
  await panel.getByRole('button', { name: 'この日付を活動フォームで開く' }).click()
  await expect(page.getByLabel('対象日', { exact: true })).toHaveValue('2026-11-30')
  await expect(page.getByLabel('通常日からの追加摂取目標（kcal）')).toHaveValue('0')
  await panel.getByRole('button', { name: '取込データを消去' }).click()
  await expect(panel.getByText('2026-11-30：歩数', { exact: false })).toHaveCount(0)
})

test('clipboard rejection leaves manual input available', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: async () => { throw Error('denied') },
    } })
  })
  await page.goto('/#health-import')
  const panel = page.locator('#health-import-panel')
  await panel.getByRole('button', { name: 'クリップボードから活動データを確認' }).click()
  await expect(panel.getByRole('alert')).toContainText('手動でペースト')
  await panel.getByLabel('日別活動集計JSON').fill(JSON.stringify({ version: 1, date: '2026-11-30', steps: 8500, activeKcal: null }))
  await panel.getByRole('button', { name: '活動データを確認', exact: true }).click()
  await expect(panel.getByText('8,500歩', { exact: false })).toBeVisible()
})

test('a failed shortcut re-import keeps the confirmed activity and its comparison inputs', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.addInitScript(() => {
    let attempt = 0
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: async () => {
        attempt += 1
        if (attempt === 1) throw Error('denied')
        if (attempt === 2) return 'not a daily summary'
        return JSON.stringify({ version: 1, date: '2026-12-01', steps: 9000, activeKcal: 500 })
      },
    } })
  })
  await page.goto('/#health-import')
  const panel = page.locator('#health-import-panel')
  await panel.getByLabel('日別活動集計JSON').fill(JSON.stringify({ version: 1, date: '2026-11-30', steps: 8500, activeKcal: 420 }))
  await panel.getByRole('button', { name: '活動データを確認', exact: true }).click()
  const previous = panel.getByText('2026-11-30：歩数 8,500歩', { exact: false })
  const usual = panel.getByLabel('普段のアクティブエネルギー', { exact: false })
  const complete = panel.getByRole('checkbox', { name: '同じ条件で比較できる1日分の集計であることを確認した' })
  const read = panel.getByRole('button', { name: 'クリップボードから活動データを確認' })
  await usual.fill('300')
  await complete.check()
  for (const detail of ['手動でペースト', 'JSON形式を確認']) {
    await read.click()
    await expect(panel.getByRole('alert')).toContainText(detail)
    await expect(previous).toBeVisible({ timeout: 1500 })
    await expect(usual).toHaveValue('300')
    await expect(complete).toBeChecked()
    await expect(panel.getByRole('alert')).toContainText('前に確認した集計を表示しています')
  }
  await read.click()
  await expect(previous).toHaveCount(0)
  await expect(panel.getByText('2026-12-01：歩数 9,000歩', { exact: false })).toBeVisible()
  await expect(usual).toHaveValue('300')
  await expect(complete).not.toBeChecked()
  await expect(panel.getByRole('alert')).toHaveCount(0)
})

test('活動取込の同じリンクを、破棄取消や別タブへの移動後でも開き直せる',async({page})=>{
 await page.goto('/')
 const nav=page.getByRole('navigation',{name:'メインナビゲーション'})
 const stock=nav.getByRole('button',{name:'冷蔵庫',exact:true})
 await stock.click()
 await page.getByRole('button',{name:/在庫追加/}).click()
 await page.getByRole('combobox',{name:'食材',exact:true}).selectOption('egg')
 const grams=page.getByLabel('正味の数量（g）',{exact:true})
 await grams.fill('42')
 const openShortcut=()=>page.evaluate(()=>{location.hash='health-import'})
 page.once('dialog',async dialog=>{
  expect(dialog.message()).toContain('未保存の在庫入力')
  await dialog.dismiss()
 })
 await openShortcut()
 await expect(grams).toHaveValue('42')
 await expect(page).not.toHaveURL(/#health-import$/,{timeout:1800})
 page.once('dialog',async dialog=>{
  expect(dialog.message()).toContain('未保存の在庫入力')
  await dialog.accept()
 })
 await openShortcut()
 const nutrition=page.getByRole('heading',{name:'栄養',exact:true})
 await expect(nutrition).toBeVisible()
 await expect(page.locator('#health-import-panel')).toBeAttached()
 await stock.click()
 await expect(page.getByRole('heading',{name:'冷蔵庫',exact:true})).toBeVisible()
 await expect(page).not.toHaveURL(/#health-import$/,{timeout:1800})
 await openShortcut()
 await expect(nutrition).toBeVisible()
})


test('活動データの読み取りを中止して再試行し、遅れて届いた旧データを無視する',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
 await page.addInitScript(()=>{
  let attempt=0
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:()=>{
   attempt++
   if(attempt===1)return new Promise<string>(resolve=>{Object.assign(window,{releaseHealthRead:()=>resolve(JSON.stringify({version:1,date:'2026-11-29',steps:1234,activeKcal:100}))})})
   return Promise.resolve(JSON.stringify({version:1,date:'2026-12-01',steps:9000,activeKcal:500}))
  }}})
 })
 await page.goto('/#health-import')
 const panel=page.locator('#health-import-panel'),read=panel.getByRole('button',{name:'クリップボードから活動データを確認'}),input=panel.getByLabel('日別活動集計JSON')
 await input.fill('確認前の入力')
 page.once('dialog',d=>d.accept())
 await read.click();await expect(panel.getByRole('status')).toContainText('応答を待っています');await expect(input).toBeDisabled()
 await panel.getByRole('button',{name:'読み取りを中止'}).click();await expect(input).toHaveValue('確認前の入力');await expect(input).toBeEnabled();await expect(read).toBeEnabled()
 page.once('dialog',d=>d.accept())
 await read.click();await expect(panel.getByText('2026-12-01：歩数 9,000歩',{exact:false})).toBeVisible()
 await page.evaluate(()=>{(window as unknown as {releaseHealthRead:()=>void}).releaseHealthRead()})
 await expect(panel.getByText('2026-12-01：歩数 9,000歩',{exact:false})).toBeVisible();await expect(panel.getByText('1,234歩',{exact:false})).toHaveCount(0)
 await expect(read).toBeEnabled();await expect(panel.getByRole('alert')).toHaveCount(0)
})


test('手動入力が不正でも確認済み集計を保持し、新しい入力の確認前は反映しない',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
 await page.goto('/#health-import')
 const panel=page.locator('#health-import-panel'),input=panel.getByLabel('日別活動集計JSON'),review=panel.getByRole('button',{name:'活動データを確認',exact:true}),open=panel.getByRole('button',{name:'この日付を活動フォームで開く'}),old=panel.getByText('2026-11-30：歩数 8,500歩',{exact:false})
 await input.fill(JSON.stringify({version:1,date:'2026-11-30',steps:8500,activeKcal:420}));await review.click();await expect(old).toBeVisible()
 const usual=panel.getByLabel('普段のアクティブエネルギー',{exact:false}),complete=panel.getByRole('checkbox',{name:'同じ条件で比較できる1日分の集計であることを確認した'})
 await usual.fill('300');await complete.check();await input.fill('不正な集計');await expect(open).toBeDisabled();await review.click();await expect(panel.getByRole('alert')).toContainText('JSON形式を確認');await expect(old).toBeVisible();await expect(usual).toHaveValue('300');await expect(complete).toBeChecked();await expect(open).toBeDisabled()
 await input.fill('');await expect(open).toBeEnabled();await open.click();await expect(page.getByLabel('対象日',{exact:true})).toHaveValue('2026-11-30')
 await input.fill(JSON.stringify({version:1,date:'2026-12-01',steps:9000,activeKcal:500}));await expect(open).toBeDisabled();await review.click();await expect(old).toHaveCount(0);await expect(panel.getByText('2026-12-01：歩数 9,000歩',{exact:false})).toBeVisible();await expect(complete).not.toBeChecked();await expect(open).toBeEnabled()
})


test('未確認の手入力はクリップボード取込の取消・失敗で保持する',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
 await page.addInitScript(()=>{
  let attempts=0
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>{
   attempts++;document.documentElement.dataset.healthReads=String(attempts)
   return attempts===1?'invalid JSON':JSON.stringify({version:1,date:'2026-12-01',steps:9000,activeKcal:500})
  }}})
 })
 await page.goto('/#health-import')
 const panel=page.locator('#health-import-panel'),input=panel.getByLabel('日別活動集計JSON'),read=panel.getByRole('button',{name:'クリップボードから活動データを確認'})
 const draft=JSON.stringify({version:1,date:'2026-11-30',steps:8500,activeKcal:420})
 await input.fill(draft)
 page.once('dialog',async d=>{expect(d.message()).toContain('未確認の手入力');await d.dismiss()});await read.click()
 await expect(input).toHaveValue(draft);await expect(page.locator('html')).not.toHaveAttribute('data-health-reads','1')
 page.once('dialog',d=>d.accept());await read.click();await expect(panel.getByRole('alert')).toContainText('JSON形式を確認');await expect(input).toHaveValue(draft)
 page.once('dialog',d=>d.accept());await read.click();await expect(panel.getByText('2026-12-01：歩数 9,000歩',{exact:false})).toBeVisible();await expect(input).toHaveValue('')
})

test('未確認の活動集計と読取中の画面移動を保護し、明示破棄後は引き継がない',async({page})=>{
 await page.setViewportSize({width:320,height:568})
 await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:()=>new Promise<string>(resolve=>Object.assign(window,{finishHealthRead:()=>resolve(JSON.stringify({version:1,date:'2026-11-30',steps:1234,activeKcal:100}))}))}})
 })
 await page.goto('/#health-import')
 const panel=page.locator('#health-import-panel'),input=panel.getByLabel('日別活動集計JSON')
 const shop=page.getByRole('navigation',{name:'メインナビゲーション'}).getByRole('button',{name:'買い物',exact:true})
 const member=page.getByRole('combobox',{name:'メンバー',exact:true})
 const current=await member.inputValue()
 const next=await member.locator('option').evaluateAll((options,value)=>options.map(o=>(o as HTMLOptionElement).value).find(v=>v!==value),current)
 expect(next).toBeDefined()
 const draft=JSON.stringify({version:1,date:'2026-11-30',steps:8500,activeKcal:420})
 await input.fill(draft)
 page.once('dialog',async d=>{expect(d.message()).toContain('未保存の活動入力');await d.dismiss()})
 await member.selectOption(next!);await expect(member).toHaveValue(current);await expect(input).toHaveValue(draft)
 page.once('dialog',async d=>{expect(d.message()).toContain('未保存の活動入力');await d.dismiss()})
 await shop.click();await expect(input).toHaveValue(draft)
 await panel.getByRole('button',{name:'活動データを確認',exact:true}).click()
 await expect(panel.getByText(/8,500歩/)).toBeVisible()
 // Confirmed summaries are transient reference data; only pending input/read is protected.
 await panel.getByRole('button',{name:'クリップボードから活動データを確認'}).click()
 await expect(panel.getByRole('status')).toContainText('応答を待っています')
 page.once('dialog',async d=>{expect(d.message()).toContain('未保存の活動入力');await d.dismiss()})
 await shop.click();await expect(panel.getByRole('status')).toContainText('応答を待っています')
 page.once('dialog',d=>d.accept())
 await shop.click();await expect(page.getByRole('heading',{name:'買い物',exact:true})).toBeVisible()
 await page.evaluate(()=>{(window as unknown as {finishHealthRead:()=>void}).finishHealthRead()})
 await page.evaluate(()=>{location.hash='health-import'})
 await expect(panel.getByRole('button',{name:'活動データを確認',exact:true})).toBeVisible()
 await expect(input).toHaveValue('')
 await expect(panel.getByText(/8,500歩|1,234歩/)).toHaveCount(0)
 await shop.click();await expect(page.getByRole('heading',{name:'買い物',exact:true})).toBeVisible()
})
