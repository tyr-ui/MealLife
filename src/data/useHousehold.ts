import { useCallback, useEffect, useRef, useState } from 'react'
import { openLocal, readLocal, updateLocal, type Update } from './local'

function errorText(error: unknown) {
  return error instanceof Error ? error.message : '処理を完了できませんでした。'
}

export function useHousehold() {
  const database = useRef<IDBDatabase | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof readLocal>>>()
  const [message, setMessage] = useState('')
  const dismissSavedMessage = useCallback(() => setMessage(current => current === '保存しました。' ? '' : current), [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)

  useEffect(() => {
    let disposed = false
    function refresh() {
      const db = database.current
      if (!db) return
      void readLocal(db).then((result) => {
        if (!disposed) setSaved((current) => !current || result.revision >= current.revision ? result : current)
      }).catch((error: unknown) => {
        if (!disposed) setError(errorText(error))
      })
    }
    void openLocal().then((db) => {
      if (disposed) return db.close()
      database.current = db
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          channel.current = new BroadcastChannel('meallife-local')
          channel.current.onmessage = refresh
        }
      } catch {
        // Notifications can be unavailable even when IndexedDB is usable.
        // Initial loading and focus-based refresh do not need a channel.
      }
      window.addEventListener('focus', refresh)
      refresh()
    }).catch((error: unknown) => { if (!disposed) setError(errorText(error)) })
    return () => {
      disposed = true
      channel.current?.close()
      database.current?.close()
      channel.current = null
      database.current = null
      window.removeEventListener('focus', refresh)
    }
  }, [])

  async function commit(update: Update, expectedRevision?: number, onFailure?: (message: string) => void) {
    if (!database.current || writing.current) return false
    writing.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await updateLocal(database.current, update, expectedRevision)
      setSaved((current) => !current || result.revision >= current.revision ? result : current)
      setMessage(result.message ?? '保存しました。')
      try {
        channel.current?.postMessage(result.revision)
      } catch {
        // A tab can lose its notification channel after IndexedDB has committed.
        // Other tabs still refresh from IndexedDB on focus.
      }
      return true
    } catch (error) {
      (onFailure ?? setError)(errorText(error))
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  return { saved, commit, error, message, busy, dismissSavedMessage }
}

export type Commit = ReturnType<typeof useHousehold>['commit']
