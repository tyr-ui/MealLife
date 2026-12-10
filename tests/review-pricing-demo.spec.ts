import {test,expect} from '@playwright/test'
test('初回の架空デモで価格比較を確認でき保存通知を閉じられる',async({page})=>{
 await page.setViewportSize({width:390,height:700})
 const remote:string[]=[]
 await page.route('**/*',route=>{if(new URL(route.request().url()).origin==='http://127.0.0.1:4173')return route.continue();remote.push(route.request().url());return route.abort()})
 await page.goto('/?demo=1')
 await expect(page.getByText(/レビュー用デモ（架空データ/)).toBeVisible()
 await page.getByRole('navigation',{name:'メインナビゲーション'}).getByRole('button',{name:'買い物',exact:true}).click()
 await page.getByRole('button',{name:'価格と手間を比較する',exact:true}).click()
 await expect(page.getByText(/比較できた購入先の組み合わせ：[1-9]/)).toBeVisible()
 await expect(page.getByText('比較する購入先（2件）',{exact:true})).toBeVisible()
 await page.getByRole('button',{name:'設定',exact:true}).click()
 await page.getByLabel('メンバー1の表示名').fill('架空の変更')
 await page.getByRole('button',{name:'世帯設定を保存'}).click()
 await page.getByRole('button',{name:'保存通知を閉じる',exact:true}).click()
 await expect(page.getByRole('button',{name:'保存通知を閉じる',exact:true})).toHaveCount(0)
 expect(remote).toEqual([])
})
