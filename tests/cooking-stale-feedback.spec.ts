import { expect, test, type Page } from '@playwright/test'

async function savedDatabase(page: Page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const opening = indexedDB.open('meallife-local', 1)
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const tx = db.transaction('household')
      const read = tx.objectStore('household').get('state')
      tx.oncomplete = () => { db.close(); resolve(read.result) }
      tx.onerror = () => { db.close(); reject(tx.error) }
    }
  }))
}

test('別タブで処理済みの調理完了・取消は在庫を再変更せず、その旨を表示する', async ({ page, context }) => {
  const date = new Date('2026-11-23T10:00:00Z')
  const cook = (tab: Page) => tab.getByRole('button', { name: '調理完了・在庫を減らす', exact: true })
  const undo = (tab: Page) => tab.getByRole('button', { name: '調理を取り消す', exact: true })
  await page.clock.setFixedTime(date)
  await page.addInitScript(() => {
    // 表示更新だけ遅れたタブを再現。保存処理とIndexedDBは実物を使う。
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined })
    window.addEventListener('focus', event => event.stopImmediatePropagation(), true)
  })
  await page.goto('/')
  await page.getByRole('button', { name: '献立を開く' }).click()
  await page.getByLabel('主菜・一皿料理').selectOption('natto-rice')
  await page.getByRole('button', { name: '買い物', exact: true }).click()
  const purchases = page.getByRole('button', { name: /を購入済みにする/ })
  await expect(purchases).toHaveCount(4)
  for (let remaining=4; remaining>0; remaining--) {
    await purchases.first().click()
    await expect(purchases).toHaveCount(remaining-1)
  }
  await page.getByRole('navigation').getByRole('button', { name: '献立', exact: true }).click()
  await expect(cook(page)).toBeVisible()

  const peer = await context.newPage()
  try {
    await peer.clock.setFixedTime(date)
    await peer.goto('/')
    await peer.getByRole('button', { name: '献立を開く' }).click()
    await cook(peer).click()
    await expect(peer.getByText('調理済みとして記録しました。', { exact: true })).toBeVisible()
    const cooked = await savedDatabase(peer)

    await expect(cook(page)).toBeVisible()
    await cook(page).click()
    await expect(page.getByText('この食事はすでに調理済みです。在庫は変更していません。', { exact: true })).toBeVisible()
    await expect(page.getByText('調理済みとして記録しました。', { exact: true })).toHaveCount(0)
    expect(await savedDatabase(page)).toEqual(cooked)
    await expect(undo(page)).toBeVisible()

    await undo(peer).click()
    await expect(peer.getByText('調理を取り消し、使用分を在庫へ戻しました。', { exact: true })).toBeVisible()
    const uncooked = await savedDatabase(peer)
    expect(uncooked).not.toEqual(cooked)

    await expect(undo(page)).toBeVisible()
    await undo(page).click()
    await expect(page.getByText('この調理はすでに取り消されています。在庫は変更していません。', { exact: true })).toBeVisible()
    await expect(page.getByText('調理を取り消し、使用分を在庫へ戻しました。', { exact: true })).toHaveCount(0)
    expect(await savedDatabase(page)).toEqual(uncooked)
    await expect(cook(page)).toBeVisible()
  } finally { await peer.close() }
})
