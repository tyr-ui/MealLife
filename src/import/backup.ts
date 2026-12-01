import { stateSchema, type State } from '../domain/state'

export const maximumBackupBytes = 8 * 1024 * 1024

export async function loadBackup(file: Blob) {
  if (file.size > maximumBackupBytes) throw new Error('バックアップは8 MBまで読み込めます。')
  let input: unknown
  try {
    input = JSON.parse(await file.text())
  } catch {
    throw new Error('JSONファイルを読み込めませんでした。')
  }
  const decoded = stateSchema.safeParse(input)
  if (!decoded.success) throw new Error('バックアップの形式、バージョン、または内容が無効です。')
  return decoded.data
}

export function backupJson(state: State) {
  return JSON.stringify(state)
}

export function exportBackup(state: State, date: string) {
  const data = new Blob([backupJson(state)], { type: 'application/json' })
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = `MealLife-${date}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
