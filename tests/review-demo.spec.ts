import {test,expect} from '@playwright/test'
test('架空の世帯共有画面を認証・端末DBなしでレビューできる',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(window,'indexedDB',{get(){throw Error('demo must not read IndexedDB')}})
  Object.defineProperty(window,'BroadcastChannel',{get(){throw Error('demo must not open BroadcastChannel')}})
 })
 const remote:string[]=[]
 await page.route('**/*',route=>{
  if(new URL(route.request().url()).origin==='http://127.0.0.1:4173')return route.continue()
  remote.push(route.request().url());return route.abort()
 })
 await page.goto('/?demo=1')
 await expect(page.getByText(/レビュー用デモ（架空データ/)).toBeVisible()
 await expect(page.getByRole('heading',{name:'今日の食卓'})).toBeVisible()
 await expect(page.getByText('納豆ごはんとトマト',{exact:true})).toBeVisible()
 const nav=page.getByRole('navigation',{name:'メインナビゲーション'})
 for(const name of ['献立','買い物','冷蔵庫','栄養']){await nav.getByRole('button',{name,exact:true}).click();await expect(nav.getByRole('button',{name,exact:true})).toHaveAttribute('aria-current','page')}
 await page.getByRole('button',{name:'設定',exact:true}).click()
 await expect(page.getByLabel('メンバー1の表示名')).toHaveValue('架空メンバー1')
 await page.getByLabel('メンバー1の表示名').fill('架空の変更')
 await page.getByRole('button',{name:'世帯設定を保存'}).click()
 await expect(page.getByText(/保存しました。/).first()).toBeVisible()
 await page.reload()
 await page.getByRole('button',{name:'設定',exact:true}).click()
 await expect(page.getByLabel('メンバー1の表示名')).toHaveValue('架空メンバー1')
 expect(remote).toEqual([])
})
