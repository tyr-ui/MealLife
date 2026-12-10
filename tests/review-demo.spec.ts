import { execFileSync } from 'node:child_process'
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
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim().slice(0,12)
 await expect(page.locator('[data-review-build]')).toContainText('ビルド元：'+sha)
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

test('架空デモで在庫不足による未記録をボタン付近に表示する',async({page})=>{
 await page.setViewportSize({width:320,height:640})
 await page.goto('/?demo=1')
 await page.getByRole('button',{name:'夕食の献立を開く'}).click()
 const cook=page.getByRole('button',{name:'調理完了・在庫を減らす',exact:true})
 const recipe=cook.locator('xpath=ancestor::article')
 const duration=recipe.getByLabel('実際の調理時間（任意・分）')
 await duration.fill('15')
 await cook.click()
 const issue=recipe.getByRole('alert')
 await expect(issue).toContainText('在庫不足です')
 await expect(issue).toContainText('調理は未記録で、在庫は変更していません。')
 await expect(issue).toBeInViewport()
 await expect(issue).toBeFocused()
 await expect(duration).toHaveValue('15')
 await expect(cook).toBeEnabled()
 await expect(recipe.getByText('調理済み',{exact:true})).toHaveCount(0)
})

 test('デモで不足分を確認し登録済み在庫だけ減らして調理を記録・取消できる',async({page})=>{
  await page.setViewportSize({width:320,height:640});await page.goto('/?demo=1');
  await page.getByRole('button',{name:'夕食の献立を開く'}).click();
  await page.getByLabel('実際の調理時間（任意・分）').fill('15');
  await page.getByText('不足がある場合の調理完了（デモ試作）',{exact:true}).click();
  const used=page.getByText(/登録済みの在庫から減らす量：/);
  await expect(used).toBeVisible();
  const originalUse=await used.textContent();
  await expect(page.getByText(/不足・未登録：/)).toBeVisible();
  await page.getByRole('button',{name:'確認して登録済み在庫だけ減らす'}).click();
  await expect(page.getByText('調理済み',{exact:true})).toBeVisible();
  await expect(page.getByText(/実際の調理時間 15分/)).toBeVisible();
  await page.getByRole('button',{name:'調理を取り消す',exact:true}).click();
  await expect(page.getByText('調理済み',{exact:true})).toHaveCount(0);
  await page.getByText('不足がある場合の調理完了（デモ試作）',{exact:true}).click();
  await expect(used).toHaveText(originalUse??'');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 });

 test('在庫ゼロの架空デモでも明示確認後に調理を記録し在庫を作らず取り消せる',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.goto('/?demo=1&stock=empty');
  await page.getByRole('button',{name:'夕食の献立を開く'}).click();
  await page.getByText('不足がある場合の調理完了（デモ試作）',{exact:true}).click();
  await expect(page.getByText('登録済みの在庫から減らす量：なし（在庫を変更しない）',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'確認して在庫を減らさず記録する',exact:true}).click();
  await expect(page.locator('#meal-record')).toContainText('調理済み');
  await expect(page.getByText('減らした登録済み在庫：なし（在庫を変更していません）',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'調理を取り消す',exact:true}).click();
  await expect(page.locator('#meal-record')).toHaveCount(0);
  await page.getByText('不足がある場合の調理完了（デモ試作）',{exact:true}).click();
  await expect(page.getByText('登録済みの在庫から減らす量：なし（在庫を変更しない）',{exact:true})).toBeVisible();
 });
