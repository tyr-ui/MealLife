import { expect, test } from '@playwright/test'

test('画像OCRを拒否した場合や読み取り中に変更したレシート文字は失われない', async ({ page }) => {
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
  await page.getByLabel('レシート画像',{exact:true}).setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71])})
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
})
