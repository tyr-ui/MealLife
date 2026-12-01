import { expect, test } from '@playwright/test'

test('狭幅端末で日付・予定入力・栄養表を操作できる',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-11-23T10:00:00Z'))
 await page.setViewportSize({width:320,height:720})
 await page.goto('/')
 await page.getByRole('button',{name:'献立を開く'}).click()
 const days=page.getByRole('group',{name:'献立の日付'}).getByRole('button')
 await expect(days).toHaveCount(7)
 for(const day of await days.all()){
  const size=await day.boundingBox()
  expect(size!.width).toBeGreaterThanOrEqual(44)
  expect(size!.height).toBeGreaterThanOrEqual(44)
 }
 const attendance=page.getByLabel('メンバー1の予定')
 expect(await attendance.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
 await attendance.selectOption('late')
 await expect(attendance).toHaveValue('late')
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
 await page.getByRole('navigation').getByRole('button',{name:'栄養',exact:true}).click()
 const table=page.getByRole('table',{name:'週間の栄養量（概算）'})
 await expect(table).toBeVisible()
 const wrapper=table.locator('..')
 expect(await wrapper.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
 const viewport=await page.locator('meta[name="viewport"]').getAttribute('content')
 expect(viewport).not.toContain('user-scalable=no')
 expect(viewport).not.toContain('maximum-scale')
})
