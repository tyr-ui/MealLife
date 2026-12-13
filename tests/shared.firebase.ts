import { execFileSync } from 'node:child_process'
import { test, expect, type Page } from '@playwright/test'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import { archiveTestRules } from './support/archiveTrialRules'
import { buildArchiveSnapshots } from '../src/data/archiveSnapshot'
import { defaultState,getSlot,saveSlot } from '../src/domain/state'
import { encodeShared } from '../src/data/sharedState'
import { buildPagedCatalog } from '../src/data/pagedGenerationCatalog'
import { appendGeneration } from '../src/data/generationHistory'

// Synthetic emulator test only. Record state markers, not UID, email, storage or actual records.
async function reportSharedScreen(label:string,page:Page) {
  try {
    const state=await page.evaluate(()=>{
      const main=document.querySelector('main')
      const body=main?.textContent??''
      return {
        ready:document.readyState,visibility:document.visibilityState,online:navigator.onLine,
        hasHeader:Boolean(document.querySelector('.app-header')),
        hasNav:Boolean(document.querySelector('.bottom-nav')),
        home:Boolean(main?.querySelector('.home-hero')),
        hasAlert:Boolean(main?.querySelector('[role="alert"]')),
        login:body.includes('MealLife 共有ベータ'),
        loginAction:body.includes('Googleでログイン'),
        authPending:body.includes('ログイン状態を確認中'),
        membershipRecheck:body.includes('参加状況を再確認'),
        createHousehold:body.includes('空の世帯を作成'),
        waitingForOwner:body.includes('世帯の管理者が共有データを作ると参加できます'),
        trialRouting:body.includes('試験用保存先を確認中'),
        joining:body.includes('食事制約を確認して参加'),
        waiting:body.includes('もう1人が表示名と食事制約を確認すると開始できます。'),
        connecting:body.includes('世帯に接続中'),
        localLoading:body.includes('端末内データを読み込んでいます'),
        localReturn:body.includes('世帯共有を開く'),
        readOnly:body.includes('接続を待っています。'),
      }
    })
    console.log('SHARED_UI_DIAGNOSTIC',label,JSON.stringify(state))
  }catch{console.log('SHARED_UI_DIAGNOSTIC',label,'unavailable')}
}

async function sampleGoogleLogin(page: Page, email: string) {
  await page.bringToFront()
  await page.goto('/')
  const opened = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Googleでログイン' }).click()
  const popup = await opened
  await popup.getByRole('button', { name: /add new account/i }).click()
  await popup.getByLabel(/email/i).fill(email)
  await popup.getByRole('button', { name: /sign in with google/i }).click()
  if (!popup.isClosed()) await popup.waitForEvent('close', { timeout: 10_000 })
  await page.bringToFront()
  await expect(page.getByLabel('自分のUID')).toBeVisible({ timeout: 15_000 })
  return page.getByLabel('自分のUID').inputValue()
}

test('HostingとGoogle認証のエミュレーターで2ブラウザが共有し、ログアウトする', async ({ browser }) => {
  test.setTimeout(120_000)
  const first = await browser.newContext()
  const second = await browser.newContext()
  const admin = await initializeTestEnvironment({ projectId: 'demo-meallife',firestore:{rules:archiveTestRules(readFileSync('firestore.rules','utf8'))} })
  try {
    const ownerPage = await first.newPage()
    const partnerPage = await second.newPage()
    const ownerUid = await sampleGoogleLogin(ownerPage, 'sample-owner@example.test')
    const partnerUid = await sampleGoogleLogin(partnerPage, 'sample-partner@example.test')
    await admin.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc('households/sample-browser-household').set({ ownerUid, partnerUid })
    })
    // Wait for each foreground tab to finish its authenticated reload before
    // switching tabs. Keep the reload/persistence assertion, not a re-login.
    await ownerPage.bringToFront()
    await ownerPage.reload()
    const create=ownerPage.getByRole('button',{name:'空の世帯を作成',exact:true})
    await expect(create).toBeVisible({timeout:15_000})
    await expect(create).toBeEnabled({timeout:15_000})
    await partnerPage.bringToFront()
    await partnerPage.reload()
    await expect(partnerPage.getByText('世帯の管理者が共有データを作ると参加できます。',{exact:true})).toBeVisible({timeout:15_000})
    await ownerPage.bringToFront()
    ownerPage.once('dialog', (dialog) => dialog.accept())
    await create.click()
    for (const page of [ownerPage, partnerPage]) {
      await page.bringToFront()
      await page.getByRole('button', { name: '食事制約を確認して参加' }).click()
      await expect(page.getByRole('button', { name: '食事制約を確認して参加' })).toHaveCount(0)
    }
    await ownerPage.bringToFront()
    await ownerPage.getByRole('button', { name: '献立を開く' }).click()
    await ownerPage.getByRole('combobox', { name: '主菜・一皿料理' }).selectOption('natto-rice')
    await expect(partnerPage.getByText('納豆ごはんとトマト')).toBeVisible()
    const planWeek=ownerPage.locator('.week-nav span')
    const originalPlanWeek=await planWeek.textContent()
    const setPlanOffline=(offline:boolean)=>ownerPage.evaluate((offline)=>{
      if(offline)Object.defineProperty(navigator,'onLine',{value:false,configurable:true})
      else Reflect.deleteProperty(navigator,'onLine')
      window.dispatchEvent(new Event(offline?'offline':'online'))
    },offline)
    await setPlanOffline(true)
    await expect(ownerPage.getByRole('combobox',{name:'主菜・一皿料理'})).toBeDisabled()
    await ownerPage.getByRole('button',{name:'前の週'}).click()
    await expect(planWeek).not.toHaveText(originalPlanWeek??'')
    await ownerPage.getByRole('button',{name:'今日に戻る',exact:true}).click()
    await expect(planWeek).toHaveText(originalPlanWeek??'')
    await expect(ownerPage.getByRole('combobox',{name:'主菜・一皿料理'})).toBeDisabled()
    await setPlanOffline(false)
    await expect(ownerPage.getByRole('combobox',{name:'主菜・一皿料理'})).toBeEnabled()

    await partnerPage.bringToFront()
    await partnerPage.getByRole('button', { name: '買い物', exact: true }).click()
    const buyPack = partnerPage.getByRole('button', { name: 'パックごはんを購入済みにする' })
    await expect(buyPack).toBeEnabled()
    const weekText=partnerPage.locator('.week-nav span')
    const currentWeek=await weekText.textContent()
    await partnerPage.evaluate(()=>{
      Object.defineProperty(navigator,'onLine',{value:false,configurable:true})
      window.dispatchEvent(new Event('offline'))
    })
    await expect(partnerPage.getByText('最後に同期した買い物リストの表示週を切り替えられます。',{exact:false})).toBeVisible()
    await expect(buyPack).toBeDisabled()
    await partnerPage.getByRole('button',{name:'前の週'}).click()
    await expect(weekText).not.toHaveText(currentWeek??'')
    await partnerPage.getByRole('button',{name:'今週に戻る',exact:true}).click()
    await expect(weekText).toHaveText(currentWeek??'')
    await expect(buyPack).toBeDisabled()
    await partnerPage.evaluate(()=>{
      Reflect.deleteProperty(navigator,'onLine')
      window.dispatchEvent(new Event('online'))
    })
    await expect(buyPack).toBeEnabled()
    await buyPack.click()
    await expect(partnerPage.getByText('購入分を概算の在庫として登録しました。',{exact:true})).toBeVisible()
    await expect(partnerPage.getByRole('button',{name:'パックごはんを購入済みにする'})).toHaveCount(0)
    await ownerPage.bringToFront()
    await ownerPage.getByRole('button', { name: '買い物', exact: true }).click()
    await expect(ownerPage.getByRole('button', { name: 'パックごはんを購入済みにする' })).toHaveCount(0)
    await ownerPage.getByRole('button',{name:'栄養',exact:true}).click()
    const nutritionWeek=ownerPage.locator('.week-nav span')
    const originalNutritionWeek=await nutritionWeek.textContent()
    const recordFood=ownerPage.getByRole('button',{name:'外食・間食を記録'})
    const setOffline=(offline:boolean)=>ownerPage.evaluate((offline)=>{
      if(offline)Object.defineProperty(navigator,'onLine',{value:false,configurable:true})
      else Reflect.deleteProperty(navigator,'onLine')
      window.dispatchEvent(new Event(offline?'offline':'online'))
    },offline)
    await setOffline(true)
    await expect(recordFood).toBeDisabled()
    await ownerPage.getByRole('button',{name:'前の週'}).click()
    await expect(nutritionWeek).not.toHaveText(originalNutritionWeek??'')
    await ownerPage.getByRole('button',{name:'今週に戻る',exact:true}).click()
    await expect(nutritionWeek).toHaveText(originalNutritionWeek??'')
    await setOffline(false)
    await recordFood.click()
    const foodName=ownerPage.getByLabel('食事名',{exact:true})
    await foodName.fill('未保存の架空食事')
    await setOffline(true)
    await expect(ownerPage.getByRole('button',{name:'前の週'})).toBeDisabled()
    await expect(ownerPage.getByRole('button',{name:'食事記録を保存'})).toBeDisabled()
    await setOffline(false)
    await expect(foodName).toHaveValue('未保存の架空食事')
    ownerPage.once('dialog',dialog=>dialog.accept())
    await ownerPage.getByRole('button',{name:'閉じる',exact:true}).click()
    await ownerPage.getByRole('button',{name:'冷蔵庫',exact:true}).click()
    const stockSearch=ownerPage.getByRole('searchbox',{name:'在庫の食材名を検索'})
    const ambient=ownerPage.getByRole('button',{name:/^常温 \d+件$/})
    const riceEditor=ownerPage.getByRole('button',{name:'パックごはんの在庫を編集',exact:true})
    const stockAdd=ownerPage.getByRole('button',{name:/在庫追加/})
    await stockSearch.fill('パックごはん')
    await riceEditor.click()
    const quantity=ownerPage.getByLabel('正味の数量（g）',{exact:true})
    await quantity.fill('175')
    await setOffline(true)
    await expect(quantity).toBeDisabled()
    await expect(ownerPage.getByRole('button',{name:'在庫を保存'})).toBeDisabled()
    await expect(stockAdd).toBeDisabled()
    await expect(riceEditor).toBeDisabled()
    await stockSearch.fill('存在しない架空食材')
    await expect(ownerPage.getByText('一致する在庫はありません。',{exact:true})).toBeVisible()
    await ownerPage.getByRole('button',{name:'在庫検索をクリア'}).click()
    await ambient.click()
    await expect(riceEditor).toBeDisabled()
    const riceRow=ownerPage.locator('li').filter({has:riceEditor})
    await riceRow.getByText('在庫の目安を変更',{exact:true}).click()
    await expect(riceRow.getByRole('button',{name:'半分',exact:true})).toBeDisabled()
    await expect(quantity).toHaveValue('175')
    await setOffline(false)
    await expect(quantity).toBeEnabled()
    await expect(quantity).toHaveValue('175')
    await setOffline(true)
    const closeStock=ownerPage.getByRole('button',{name:'閉じる',exact:true})
    await expect(closeStock).toBeEnabled()
    ownerPage.once('dialog',dialog=>dialog.dismiss())
    await closeStock.click()
    await expect(quantity).toHaveValue('175')
    await expect(ownerPage.getByRole('button',{name:'在庫を保存'})).toBeDisabled()
    ownerPage.once('dialog',dialog=>dialog.accept())
    await closeStock.click()
    await expect(quantity).toHaveCount(0)
    await expect(ownerPage.getByRole('heading',{name:'冷蔵庫',exact:true})).toBeFocused()
    await expect(stockAdd).toBeDisabled()
    await expect(riceRow).not.toContainText('175 g')
    await setOffline(false)
    await ownerPage.getByRole('button',{name:'設定',exact:true}).click()
    // A real second emulator member must not replace the first member's unsaved form.
    await partnerPage.getByRole('button',{name:'設定',exact:true}).click()
    const mine=ownerPage.getByLabel('平日（分）',{exact:true})
    const theirs=partnerPage.getByLabel('休日（分）',{exact:true})
    const mineDraft=(await mine.inputValue())==='71'?'72':'71'
    const peerSaved=(await theirs.inputValue())==='73'?'74':'73'
    await ownerPage.bringToFront()
    await mine.fill(mineDraft)
    await partnerPage.bringToFront()
    await theirs.fill(peerSaved)
    await partnerPage.getByRole('button',{name:'世帯設定を保存'}).click()
    await expect(partnerPage.getByText('世帯に保存しました。',{exact:true})).toBeVisible()
    await ownerPage.bringToFront()
    await expect(ownerPage.getByText('別の画面で世帯設定が更新されました。',{exact:false})).toBeVisible()
    await expect(mine).toHaveValue(mineDraft)
    await expect(ownerPage.getByRole('button',{name:'世帯設定を保存'})).toBeDisabled()
    ownerPage.once('dialog',dialog=>dialog.accept())
    await ownerPage.getByRole('button',{name:'最新の世帯設定を読み込む'}).click()
    await expect(ownerPage.getByLabel('休日（分）',{exact:true})).toHaveValue(peerSaved)
    const verify=ownerPage.getByLabel('保存したJSONの形式を確認')
    await verify.setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('broken')})
    await expect(ownerPage.getByRole('alert')).toContainText('JSONファイル')
    await verify.setInputFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(defaultState()))})
    await expect(ownerPage.getByText(/形式確認済み：予定/)).toBeVisible()
    await expect(ownerPage.getByText(/現在の世帯データは変更していません/)).toBeVisible()
    await ownerPage.getByRole('button',{name:'買い物',exact:true}).click()
    await expect(ownerPage.getByRole('button',{name:'パックごはんを購入済みにする'})).toHaveCount(0)
    // Use only fabricated history in the local emulator. Preserve legacy flow above.
    const state=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-03','dinner'),recipeId:'natto-rice'})
    state.members=state.members.map(member=>({...member,sharingReady:true}))
    state.members[0]!.externalMeals=[{id:crypto.randomUUID(),date:'2026-05-03',title:'本人だけの架空食事A',kind:'restaurant',accuracy:'estimate',amounts:{kcal:400}}]
    state.members[1]!.externalMeals=[{id:crypto.randomUUID(),date:'2026-05-03',title:'本人だけの架空食事B',kind:'restaurant',accuracy:'estimate',amounts:{kcal:500}}]
    const a=await buildArchiveSnapshots(state,'2026-12-01','m1',{shared:1,personal:1})
    const b=await buildArchiveSnapshots(state,'2026-12-01','m2',{shared:1,personal:1})
    const env=admin
    try {
      await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore(),base='households/sample-browser-household',id='browser-history'
        for(const [path,snapshot] of [[base+'/archiveTrials/'+id,a.shared],[base+'/private/'+ownerUid+'/archiveTrials/'+id,a.personal],[base+'/private/'+partnerUid+'/archiveTrials/'+id,b.personal]] as const){
          await db.doc(path).set({json:JSON.stringify(snapshot.manifest)})
          for(const [key,json] of Object.entries(snapshot.parts))await db.doc(path+'/parts/'+key).set({json})
        }
        const active=JSON.parse(a.shared.manifest.header).active
        await db.doc(base+'/dailyTrials/'+id).set({revision:1,...encodeShared(active,'m1'),m2:JSON.stringify(active.members[1])})
        for(const [uid,snapshot] of [[ownerUid,a.personal],[partnerUid,b.personal]] as const){
          await db.doc(base+'/private/'+uid+'/dailyTrials/'+id).set({revision:1,json:JSON.stringify(JSON.parse(snapshot.manifest.header).active)})
        }
        const cutoff=a.shared.manifest.cutoff
        const paged=await buildPagedCatalog([{id,cutoff}])
        await db.doc(base+'/migrationControl/lock').set({trial:id,mode:'daily',cutoff,index:{...paged.root,tail:paged.pages.at(-1)!}})
      })
      for(const [page,own,other] of [[ownerPage,'本人だけの架空食事A','本人だけの架空食事B'],[partnerPage,'本人だけの架空食事B','本人だけの架空食事A']] as const){
        await page.bringToFront()
        await expect(page.getByText(/分割保存（試験版）：/)).toBeVisible()
        await page.getByRole('button',{name:'設定',exact:true}).click()
        await page.getByRole('button',{name:'月別履歴（試験版）を開く'}).click()
        const monthInput=page.getByLabel('履歴の年月')
        await monthInput.fill('2026-05')
        await monthInput.blur()
        await expect(monthInput).toHaveValue('2026-05')
        const readPanel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'月別履歴（分割保存・試験版）',exact:true})})
        const error=readPanel.getByRole('alert')
        const result=page.getByRole('heading',{name:'2026-05の献立・調理履歴',exact:true})
        await page.getByRole('button',{name:'履歴を読み込む',exact:true}).click()
        // The read uses multiple server requests. Wait for an explicit terminal
        // state, with the same 15s budget as other archive operations.
        try {
          await expect(result.or(error)).toBeVisible({timeout:15_000})
          await expect(error).toHaveCount(0)
          await expect(result).toBeVisible()
          await expect(page.getByText('納豆ごはんとトマト')).toBeVisible()
        } catch (cause) {
          // Only fabricated fixture UI; never include account IDs or documents.
          const loading=readPanel.getByText('履歴を取得中…',{exact:true})
          const busy=await loading.isVisible()
          const phase=busy?await loading.getAttribute('data-read-phase',{timeout:1000}).catch(()=>null):null
          const details={browserOrdinal:page===ownerPage?1:2,
            monthMatch:await monthInput.inputValue({timeout:1000}).then(value=>value==='2026-05').catch(()=>false),
            loading:busy,phase,alertVisible:await error.isVisible(),
            resultVisible:await result.isVisible()}
          throw new Error('月別履歴の取得試験失敗: '+JSON.stringify(details),{cause})
        }
        await expect(page.getByText(own,{exact:false})).toBeVisible()
        await expect(page.getByText(other,{exact:false})).toHaveCount(0)
        await page.getByText('正規化履歴の準備・容量比較（試験版）',{exact:true}).click()
        await page.getByRole('button',{name:'確定世代を取得'}).click()
        const generationInput=page.getByLabel('対象世代')
        await expect(generationInput).toHaveValue('browser-history')
        async function assertArchiveStep(step:'normalize'|'certify-index'|'read-index',buttonName:string,successText:string){
          const action=page.getByRole('button',{name:buttonName,exact:true})
          const result=page.getByText(successText,{exact:true})
          let started=false
          try {
            await action.click()
            started=true // Playwright dispatched the click; busy is observed separately.
            await expect(result.or(error).first()).toBeVisible({timeout:15_000})
            if(!await result.isVisible()||await error.isVisible())throw new Error('月別履歴の試験操作が成功しませんでした。')
          } catch(cause) {
            const [disabled,success,alertVisible,busy,monthMatch,alerts]=await Promise.all([
              action.isDisabled({timeout:1_000}).catch(()=>null),result.isVisible(),error.isVisible(),
              readPanel.getByText('履歴を取得中…',{exact:true}).isVisible(),
              monthInput.inputValue({timeout:1_000}).then(value=>value==='2026-05').catch(()=>false),error.allTextContents(),
            ])
            // Emit only fixed categories and state flags, never alert text, month, IDs or records.
            const alertCategory=alerts.includes('このアカウントは、まだ世帯への参加を承認されていません。')?'permission':
              alerts.includes('サーバーに接続できません。オンラインで再試行してください。')?'connection':
              alerts.includes('共有サービスの接続または設定を確認してください。')?'service':
              alerts.some(text=>['元の履歴が変更されました。','履歴世代が変更されました。','最新文書が変更されました。月別索引を再照合してください。','現行の保存世代が変更されたか、本人文書がありません。'].includes(text))?'source-changed':
              alerts.some(text=>['既存の正規化履歴が一致しません。','正規化履歴の索引が一致しません。','正規化履歴の本文が一致しません。','月別索引が変更されました。','月別索引の履歴が検証元と一致しません。'].includes(text))?'candidate-mismatch':
              alertVisible?'other':'none'
            const details={step,browserOrdinal:page===ownerPage?1:2,started,disabled,busy,success,
              phase:alertVisible?'terminal-alert':success?'success':busy?'still-busy':'no-terminal-state',monthMatch,alertCategory}
            throw new Error('月別履歴の終端確認失敗: '+JSON.stringify(details),{cause})
          }
        }
        await assertArchiveStep('normalize','選択世代の正規化候補を準備','共有・本人の正規化候補を照合しました。元履歴は変更していません。')
        await page.getByRole('button',{name:'選択世代の容量を照合'}).click()
        await expect(page.getByText('論理JSONのみの比較で、実際の保存容量や課金量ではありません。削除不可。')).toBeVisible({timeout:15_000})
        await assertArchiveStep('certify-index','月別索引を作成して照合','月別索引を保存し、従来方式との全内容一致を確認しました。')
        await assertArchiveStep('read-index','月別索引から直接取得','月別索引から履歴を取得しました。旧manifestの再取得はありません。')
        await expect(page.getByText(own,{exact:false})).toBeVisible()
        await expect(page.getByText(other,{exact:false})).toHaveCount(0)
        await page.getByRole('button',{name:'通常画面に戻る'}).click()
        await expect(page.getByText('世帯共有モード')).toBeVisible()
      }
      await ownerPage.bringToFront()
      await ownerPage.getByRole('button',{name:'献立を開く'}).click()
      await ownerPage.getByRole('combobox',{name:'主菜・一皿料理'}).selectOption('natto-rice')
      await expect(partnerPage.getByText('納豆ごはんとトマト')).toBeVisible()
      await partnerPage.bringToFront()
      await partnerPage.getByRole('button',{name:'買い物',exact:true}).click()
      await partnerPage.getByRole('button',{name:'パックごはんを購入済みにする'}).click()
      await expect(partnerPage.getByText('購入分を概算の在庫として登録しました。',{exact:true})).toBeVisible()
      await expect(partnerPage.getByRole('button',{name:'パックごはんを購入済みにする'})).toHaveCount(0)
      await ownerPage.bringToFront()
      await ownerPage.getByRole('button',{name:'買い物',exact:true}).click()
      await expect(ownerPage.getByRole('button',{name:'パックごはんを購入済みにする'})).toHaveCount(0)
      await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore(),base='households/sample-browser-household'
        const daily=(await db.doc(base+'/dailyTrials/browser-history').get()).data()!
        expect(daily.revision).toBeGreaterThan(1)
        expect(JSON.parse(daily.json).lots.length).toBeGreaterThan(0)
        await db.doc(base+'/migrationControl/lock').set({trial:'browser-history',mode:'rollover'})
      })
      await expect(ownerPage.getByText(/編集を停止しています/)).toBeVisible()
      await expect(partnerPage.getByText(/編集を停止しています/)).toBeVisible()
      await env.withSecurityRulesDisabled(async ctx=>{
        const cutoff=a.shared.manifest.cutoff
        await ctx.firestore().doc('households/sample-browser-household/migrationControl/lock').set({trial:'browser-history',mode:'daily',cutoff,index:appendGeneration(undefined,{id:'browser-history',cutoff})})
      })
      await expect(ownerPage.getByText(/分割保存（試験版）：/)).toBeVisible()
    } finally { /* outer finally owns emulator cleanup */ }
    await ownerPage.bringToFront()
    await ownerPage.getByRole('button', { name: 'ログアウト' }).click()
    await expect(ownerPage.getByRole('button', { name: 'Googleでログイン' })).toBeVisible()
    await expect(ownerPage.getByText('世帯共有モード')).toHaveCount(0)
  } catch(error) {
    await Promise.all([...first.pages().map(page=>reportSharedScreen('owner',page)),...second.pages().map(page=>reportSharedScreen('partner',page))])
    throw error
  } finally {
    await admin.cleanup()
    await Promise.all([first.close(),second.close()])
  }
})

test('端末内から世帯共有を開く前に共有されないことを確認できる', async ({page}) => {
  try {
    await page.goto('/')
    await page.getByRole('button', {name:'この端末だけで使う'}).click()
    const open = page.getByRole('button', {name:'世帯共有を開く'})
    await expect(open).toBeVisible()
    await expect(open).toHaveAccessibleDescription('開くだけで端末内の献立が相手に共有されることはありません。')
    await open.click()
    await expect(page.getByRole('heading', {name:'MealLife 共有ベータ'})).toBeVisible()
    // The local entry must not move as the status is replaced by login actions.
    await expect(page.getByRole('button', {name:'Googleでログイン',exact:true})).toBeVisible()
    await expect(page.getByRole('main').getByRole('button').first()).toHaveText('この端末だけで使う')
  }catch(error){
    await reportSharedScreen('local-transition',page)
    throw error
  }
})


test('Hosting用ビルドのデモは実際のチェックアウトの短縮SHAを表示する',async({page})=>{
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim().slice(0,12)
 const remote:string[]=[]
 await page.route('**/*',route=>{if(new URL(route.request().url()).origin==='http://127.0.0.1:5009')return route.continue();remote.push(route.request().url());return route.abort()})
 await page.goto('/?demo=1')
 await expect(page.locator('[data-review-build]')).toContainText('ビルド元：'+sha)
 expect(remote).toEqual([])
})
