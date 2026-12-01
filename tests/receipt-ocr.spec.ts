import { expect, test } from '@playwright/test'

test('self-hosted OCR recognizes synthetic image text without remote requests', async ({ page }) => {
  test.setTimeout(180000)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '今日の食卓' })).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: '買い物', exact: true }).click()
  await page.getByText('レシートの認識テキストから金額を入力', { exact: true }).click()
  await page.getByText('レシート画像を端末内で読み取る（試験機能）', { exact: true }).click()
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900; canvas.height = 220
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'black'; ctx.font = 'bold 90px sans-serif'
    ctx.fillText('12345', 80, 130)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  const remote: string[] = []
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:4173/')) remote.push(request.url())
  })
  await page.getByLabel('レシート画像', { exact: true }).setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') })
  await page.getByRole('button', { name: '画像の文字を読み取る' }).click()
  await expect(page.getByLabel('商品名と金額の認識テキスト')).toHaveValue(/1\s*2\s*3\s*4\s*5/, { timeout: 165000 })
  expect(remote).toEqual([])
})
