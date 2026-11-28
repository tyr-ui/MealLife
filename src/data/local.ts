import { defaultState, stateSchema, type State } from '../domain/state'

export type Update = (state: State) => { state: State; message?: string }
interface Saved {
  revision: number
  state: State
}

export function openLocal(databaseName = 'meallife-local'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('household')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('端末内データを開けませんでした。'))
    request.onblocked = () => reject(new Error('MealLifeの別タブを閉じてから再読み込みしてください。'))
  })
}

function decode(value: unknown): Saved {
  if (value === undefined) return { state: defaultState(), revision: 0 }
  const saved = value as Partial<Saved> | null
  if (!saved || typeof saved.revision !== 'number' || !Number.isSafeInteger(saved.revision)) {
    throw new Error('端末内データの形式が無効です。')
  }
  const result = stateSchema.safeParse(saved.state)
  if (!result.success) throw new Error('端末内データの形式が無効です。')
  return { state: result.data, revision: saved.revision }
}

export function readLocal(db: IDBDatabase): Promise<Saved> {
  return new Promise((resolve, reject) => {
    const request = db.transaction('household').objectStore('household').get('state')
    request.onsuccess = () => {
      try { resolve(decode(request.result)) } catch (error) { reject(error) }
    }
    request.onerror = () => reject(new Error('端末内データを読み込めませんでした。'))
  })
}

export function updateLocal(db: IDBDatabase, update: Update, expectedRevision?: number): Promise<Saved & { message?: string }> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('household', 'readwrite')
    const store = transaction.objectStore('household')
    const request = store.get('state')
    let result: Saved & { message?: string }
    let failure: unknown
    request.onsuccess = () => {
      try {
        const current = decode(request.result)
        if (expectedRevision !== undefined && expectedRevision !== current.revision) {
          throw new Error('別の操作でデータが更新されました。内容を確認して再実行してください。')
        }
        const { state, message } = update(current.state)
        const changed = state !== current.state
        const parsed = changed ? stateSchema.safeParse(state) : null
        if (parsed && !parsed.success) throw new Error('変更内容の形式または数量が無効です。')
        result = { state: parsed?.data ?? current.state, revision: current.revision + Number(changed), message }
        if (changed) store.put({ state: result.state, revision: result.revision }, 'state')
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(failure ?? new Error('端末に保存できませんでした。空き容量やブラウザの設定を確認してください。'))
  })
}
