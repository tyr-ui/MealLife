import { expect, test } from '@playwright/test'

test('画像OCRを拒否した場合や読み取り中に変更したレシート文字は失われない', async ({ page }) => {
  await page.setViewportSize({width:320,height:568})
  await page.addInitScript(() => {
    Reflect.set(window,'Tesseract',{createWorker:async()=>({
      recognize:()=>new Promise(resolve=>{
        Reflect.set(window,'finishReceiptOcr',()=>{
          Reflect.deleteProperty(window,'finishReceiptOcr')
          resolve({data:{text:'豆腐 298円'}})
        })
      }),
      terminate:async()=>{},
    })})
    // Mock only the OCR script's load event, not the application controls.
    // WebKit can leave a routed script pending in this app's PWA context.
    const append=Element.prototype.append
    Element.prototype.append=function(this:Element,...nodes:(Node|string)[]){
      if(this===document.head&&nodes.length===1&&nodes[0] instanceof HTMLScriptElement&&
         new URL(nodes[0].src).pathname.endsWith('/ocr/tesseract.min.js')){
        const script=nodes[0]
        queueMicrotask(()=>script.dispatchEvent(new Event('load')))
        return
      }
      append.apply(this,nodes)
    }
  })
  await page.goto('/')
  await page.getByRole('button',{name:'買い物',exact:true}).click()
  await page.getByText('レシートの認識テキストから金額を入力',{exact:true}).click()
  await page.getByText('レシート画像を端末内で読み取る（試験機能）',{exact:true}).click()
  const raw=page.getByLabel('商品名と金額の認識テキスト')
  const read=page.getByRole('button',{name:'画像の文字を読み取る',exact:true})
  await page.getByLabel('レシート画像',{exact:true}).setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])})
  await expect(read).toBeEnabled()
  // The chosen image is already a draft, even before recognition starts.
  for (const destination of ['冷蔵庫','次の週']) {
    page.once('dialog',async dialog=>{expect(dialog.message()).toContain('未保存');await dialog.dismiss()})
    await page.getByRole('button',{name:destination,exact:true}).click()
    await expect(read).toBeEnabled()
  }
  await raw.fill('編集中の豆腐 120円')
  const original=await raw.inputValue()
  let message=''
  page.once('dialog',dialog=>{message=dialog.message();return dialog.dismiss()})
  await read.click()
  expect(message).toContain('入力済みの認識テキスト')
  await expect(raw).toHaveValue(original)
  await expect(read).toBeEnabled()

  const waitForOcr=()=>expect.poll(()=>page.evaluate(()=>typeof Reflect.get(window,'finishReceiptOcr'))).toBe('function')
  const finishOcr=()=>page.evaluate(()=>Reflect.get(window,'finishReceiptOcr')())
  // Leave only the final retry to exercise acceptance of replacement.
  await raw.fill('')
  await read.click()
  await expect(page.getByText('文字認識中。端末や通信状況によって時間がかかります。')).toBeVisible()
  await waitForOcr()
  page.once('dialog',async dialog=>{expect(dialog.message()).toContain('未保存');await dialog.dismiss()})
  await page.getByRole('button',{name:'冷蔵庫',exact:true}).click()
  await expect(page.getByText('文字認識中。端末や通信状況によって時間がかかります。')).toBeVisible()
  await raw.fill('読み取り中に追記した豆腐 150円')
  await finishOcr()
  await expect(page.getByRole('alert')).toContainText('入力を保持しました')
  await expect(raw).toHaveValue('読み取り中に追記した豆腐 150円')
  await expect(read).toBeEnabled()

  page.once('dialog',dialog=>dialog.accept())
  await read.click()
  await waitForOcr()
  await finishOcr()
  await expect(raw).toHaveValue('豆腐 298円')
  await expect(read).toBeDisabled()
  const panel=page.getByText('レシート画像を端末内で読み取る（試験機能）',{exact:true}).locator('..')
  await expect(panel.getByRole('status')).toContainText('読み取りが完了しました',{timeout:1500})
  const review=panel.getByRole('button',{name:'読み取った文字を確認する',exact:true})
  await review.click()
  await expect(raw).toBeFocused()
  await expect(raw).toBeInViewport()
  await expect(page.getByRole('button',{name:'金額候補を抽出',exact:true})).toBeEnabled()
  await expect(page.getByText(/^豆腐 ／ 298円（候補）/)).toHaveCount(0)
  await raw.fill('')
  await expect(review).toHaveCount(0)
  await page.getByLabel('レシート画像',{exact:true}).setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])})
  await page.getByRole('button',{name:'画像の選択を解除',exact:true}).click()
  await expect(read).toBeDisabled()
  await page.getByRole('button',{name:'冷蔵庫',exact:true}).click()
  await expect(page.getByRole('heading',{name:'冷蔵庫',exact:true})).toBeVisible()
})

test('空または商品候補のないレシートOCRを一度再試行し、入力文字は確認対象のまま',async({page})=>{
 await page.addInitScript(()=>{
  let workers=0
  const passes:Array<[number,string]>=[]
  Reflect.set(window,'receiptPasses',passes)
  Reflect.set(window,'Tesseract',{createWorker:async()=>{
   const id=++workers
   let mode='default'
   return {
    setParameters:async(p:Record<string,string>)=>{mode=p.tessedit_pageseg_mode!},
    recognize:async()=>{
     passes.push([id,mode])
     return {data:{text:id===1&&mode==='default'?' ':id===3?'':id===4&&mode==='default'?'合計 298円':(id===5||id===7)?'案内のみ':'豆腐 298円'}}
    },
    terminate:async()=>{},
   }
  }})
  const append=Element.prototype.append
  Element.prototype.append=function(this:Element,...nodes:(Node|string)[]){
   if(this===document.head&&nodes.length===1&&nodes[0] instanceof HTMLScriptElement&&
      new URL(nodes[0].src).pathname.endsWith('/ocr/tesseract.min.js')){
    const script=nodes[0]
    queueMicrotask(()=>script.dispatchEvent(new Event('load')))
    return
   }
   append.apply(this,nodes)
  }
 })
 await page.goto('/')
 await page.getByRole('button',{name:'買い物',exact:true}).click()
 await page.getByText('レシートの認識テキストから金額を入力',{exact:true}).click()
 await page.getByText('レシート画像を端末内で読み取る（試験機能）',{exact:true}).click()
 const raw=page.getByLabel('商品名と金額の認識テキスト')
 const read=page.getByRole('button',{name:'画像の文字を読み取る',exact:true})
 const image=page.getByLabel('レシート画像',{exact:true})
 const fake={name:'sample.png',mimeType:'application/octet-stream',buffer:Buffer.from([137,80,78,71,13,10,26,10])}
 const passes=()=>page.evaluate(()=>Reflect.get(window,'receiptPasses'))
 await image.setInputFiles({name:'fake.png',mimeType:'image/png',buffer:Buffer.from('%PDF')})
 await expect(page.getByRole('alert')).toContainText('JPEG・PNG・WebP画像を選んでください')
 await expect(read).toBeDisabled()
 expect(await passes()).toEqual([])
 await image.setInputFiles(fake)
 await read.click()
 await expect(raw).toHaveValue('豆腐 298円')
 await expect(read).toBeDisabled()
 expect(await passes()).toEqual([[1,'default'],[1,'11']])
 await raw.fill('')
 await image.setInputFiles(fake)
 await read.click()
 await expect(raw).toHaveValue('豆腐 298円')
 await expect(read).toBeDisabled()
 expect(await passes()).toEqual([[1,'default'],[1,'11'],[2,'default']])
 await raw.fill('')
 await image.setInputFiles(fake)
 await read.click()
 await expect(page.getByRole('alert')).toContainText('文字が認識できませんでした。')
 await expect(raw).toHaveValue('')
 await expect(read).toBeEnabled()
 expect(await image.evaluate(el=>(el as HTMLInputElement).files?.length)).toBe(1)
 expect(await passes()).toEqual([[1,'default'],[1,'11'],[2,'default'],[3,'default'],[3,'11']])
 await image.setInputFiles({name:'fake.png',mimeType:'image/png',buffer:Buffer.from('%PDF')})
 await expect(page.getByRole('alert')).toContainText('以前の画像は保持しました')
 await expect(page.getByText('読み取り対象の画像：sample.png',{exact:true})).toBeVisible()
 await expect(read).toBeEnabled()
 page.once('dialog',async dialog=>{expect(dialog.message()).toContain('選択中の画像を破棄');await dialog.dismiss()})
 await image.setInputFiles({...fake,name:'replacement.png'})
 await expect(read).toBeEnabled()
 await expect(page.getByText('読み取り対象の画像：sample.png',{exact:true})).toBeVisible()
 await read.click()
 await expect(raw).toHaveValue('豆腐 298円')
 await expect(read).toBeDisabled()
 await raw.fill('')
 await image.setInputFiles(fake)
 await read.click()
 await expect(raw).toHaveValue('案内のみ')
 await expect(page.getByRole('alert')).toContainText('商品名と金額の候補を特定できませんでした')
 await expect(read).toBeEnabled()
 expect(await image.evaluate(el=>(el as HTMLInputElement).files?.length)).toBe(1)
 page.once('dialog',dialog=>dialog.accept())
 await read.click()
 await expect(raw).toHaveValue('豆腐 298円')
 await expect(read).toBeDisabled()
 expect(await passes()).toEqual([[1,'default'],[1,'11'],[2,'default'],[3,'default'],[3,'11'],[4,'default'],[4,'11'],[5,'default'],[5,'11'],[6,'default']])

 // A retry which can identify no items must not replace a usable manual draft.
 await raw.fill('手動で整えた豆腐 198円')
 await image.setInputFiles(fake)
 await expect(read).toBeEnabled()
 page.once('dialog',dialog=>dialog.accept())
 await read.click()
 await expect(page.getByRole('alert')).toContainText('入力済みのテキストを保持しました')
 await expect(raw).toHaveValue('手動で整えた豆腐 198円')
 await expect(read).toBeEnabled()
 await expect(page.getByText('読み取り対象の画像：sample.png',{exact:true})).toBeVisible()
 expect((await passes()).slice(-2)).toEqual([[7,'default'],[7,'11']])
 page.once('dialog',dialog=>dialog.accept())
 await read.click()
 await expect(raw).toHaveValue('豆腐 298円')
 await expect(read).toBeDisabled()
})

test('画像が対応外でもワンタップで貼り付けに移り、入力・候補と前の画像を残す',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'買い物',exact:true}).click()
  await page.getByText('レシートの認識テキストから金額を入力',{exact:true}).click()
  const raw=page.getByLabel('商品名と金額の認識テキスト')
  await raw.fill('絹豆腐 98円')
  await page.getByRole('button',{name:'金額候補を抽出',exact:true}).click()
  const candidate=page.getByText(/^絹豆腐 ／ 98円（候補）/)
  await expect(candidate).toBeVisible()
  await raw.fill('入力途中の鶏むね 298円')
  const summary=page.getByText('レシート画像を端末内で読み取る（試験機能）',{exact:true})
  await summary.click()
  const panel=summary.locator('..')
  const image=panel.getByLabel('レシート画像',{exact:true})
  await image.setInputFiles({name:'previous.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])})
  await expect(panel.getByText('読み取り対象の画像：previous.png',{exact:true})).toBeVisible()
  await image.setInputFiles({name:'sample.heic',mimeType:'image/heic',buffer:Buffer.from([0,0,0,20,102,116,121,112,104,101,105,99])})
  await expect(panel.getByRole('alert')).toContainText('以前の画像は保持しました')
  await panel.getByRole('button',{name:'文字の貼り付け欄へ移動',exact:true}).click({timeout:2000})
  await expect(raw).toBeFocused()
  await expect(raw).toBeInViewport()
  await expect(raw).toHaveValue('入力途中の鶏むね 298円')
  await expect(candidate).toBeVisible()
  await expect(panel.getByText('読み取り対象の画像：previous.png',{exact:true})).toBeVisible()
  await expect(panel.getByRole('button',{name:'画像の文字を読み取る',exact:true})).toBeEnabled()
})
