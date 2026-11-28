import { useEffect, useRef, useState } from 'react'
import { getDocFromServer, onSnapshot } from 'firebase/firestore'
import { cloudReferences, updateCloudHousehold, type CloudSession } from './cloud'
import { decodePersonal, decodeShared, joinShared } from './sharedState'
import type { Commit } from './useHousehold'

export function cloudError(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
  if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user') {
    return 'ログイン画面を開けませんでした。「画面を切り替えてログイン」を使えます。'
  }
  if (code === 'permission-denied') return 'このアカウントは、まだ世帯への参加を承認されていません。'
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'auth/network-request-failed') {
    return 'サーバーに接続できません。オンラインで再試行してください。'
  }
  return !code && error instanceof Error ? error.message : '共有サービスの接続または設定を確認してください。'
}

type Snapshot = { revision: number; json: string }
type Remote = { shared: Snapshot | null; personal: Snapshot | null; connected: boolean }

export function useCloudHousehold(session: CloudSession) {
  const [snapshot, setSnapshot] = useState<Remote>()
  const [errors, setErrors] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  useEffect(() => {
    const refs = cloudReferences(session)
    let active = true
    let shared: Snapshot | null | undefined
    let personal: Snapshot | null | undefined
    const connected = { shared: false, personal: false }
    function apply() {
      if (active && shared !== undefined && personal !== undefined) {
        setSnapshot({ shared, personal, connected: connected.shared && connected.personal })
      }
    }
    function fail(error: unknown) {
      if (!active) return
      setSnapshot(undefined)
      setErrors(cloudError(error))
    }
    void Promise.all([getDocFromServer(refs.shared), getDocFromServer(refs.personal)]).then(([plan, own]) => {
      if (!active || (shared !== undefined && personal !== undefined)) return
      if (shared === undefined) {
        shared = (plan.data() as Snapshot | undefined) ?? null
        connected.shared = true
      }
      if (personal === undefined) {
        personal = (own.data() as Snapshot | undefined) ?? null
        connected.personal = true
      }
      apply()
    }).catch((error: unknown) => { if (shared === undefined || personal === undefined) fail(error) })
    const options = { includeMetadataChanges: true }
    const stopShared = onSnapshot(refs.shared, options, (value) => {
      connected.shared = !value.metadata.fromCache
      if (connected.shared) shared = (value.data() as Snapshot | undefined) ?? null
      apply()
    }, fail)
    const stopPersonal = onSnapshot(refs.personal, options, (value) => {
      connected.personal = !value.metadata.fromCache
      if (connected.personal) personal = (value.data() as Snapshot | undefined) ?? null
      apply()
    }, fail)
    return () => { active = false; stopShared(); stopPersonal() }
  }, [session])

  let saved
  let invalid = ''
  try {
    if (snapshot?.shared) {
      const shared = decodeShared(snapshot.shared.json)
      const personal = decodePersonal(snapshot.personal?.json)
      saved = { state: joinShared(shared, personal, session.member), revision: snapshot.shared.revision }
    }
  } catch {
    invalid = '共有データの形式が現在のアプリに対応していません。'
  }

  const commit: Commit = async (apply, expectedRevision) => {
    if (!snapshot?.shared || !snapshot.connected || !navigator.onLine || running.current) {
      setErrors('共有データを編集するにはオンラインで接続してください。')
      return false
    }
    const version = snapshot.shared.revision
    if (expectedRevision !== undefined && version !== expectedRevision) {
      setErrors('別の端末で更新されました。最新の内容を確認してください。')
      return false
    }
    running.current = true
    setBusy(true)
    setErrors('')
    setMessage('')
    try {
      const result = await updateCloudHousehold(session, { shared: version, personal: snapshot.personal?.revision ?? 0 }, apply)
      setMessage(result ?? '世帯に保存しました。')
      return true
    } catch (error) {
      setErrors(cloudError(error))
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return {
    saved, commit, busy, message, error: invalid || errors,
    connected: snapshot?.connected === true,
    initialized: Boolean(snapshot?.shared),
    loaded: Boolean(snapshot),
  }
}
