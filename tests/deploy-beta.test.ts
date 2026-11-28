import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const appId = '1:123:web:a1b2c3'
const sdkConfig = { projectId: 'meallife', authDomain: 'meallife.firebaseapp.com', appId, apiKey: 'fake-web-api-key' }
const database = { name: 'projects/meallife/databases/(default)', type: 'FIRESTORE_NATIVE', databaseEdition: 'STANDARD' }

const fakeCli = `
const { appendFileSync } = require('node:fs')
const args = process.argv.slice(2)
const fixture = JSON.parse(process.env.MEALLIFE_TEST_FIREBASE)
const config = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('VITE_')))
appendFileSync('calls', JSON.stringify({ args, config, debugDirectory: process.env.FIREBASE_DEBUG_PATH }) + '\\n')
if (args[0] === 'deploy') {
  process.exit(fixture.deployStatus || 0)
}
console.log(JSON.stringify({ status: 'success', result: fixture[args[0]] }))
`

interface CliCall {
  args: string[]
  config: Record<string, string>
  debugDirectory: string
}

let workspace: string

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'meallife-test-deploy-'))
  mkdirSync(join(workspace, 'scripts'))
  copyFileSync(new URL('../scripts/deploy-beta.mjs', import.meta.url), join(workspace, 'scripts/deploy-beta.mjs'))
  const cliDirectory = join(workspace, 'node_modules/firebase-tools/lib/bin')
  mkdirSync(cliDirectory, { recursive: true })
  writeFileSync(join(cliDirectory, 'firebase.js'), fakeCli)
})

afterEach(() => rmSync(workspace, { recursive: true, force: true }))

function run(args: string[], overrides?: Record<string, unknown>) {
  const stdoutFile = join(workspace, 'stdout')
  const stderrFile = join(workspace, 'stderr')
  const stdoutFd = openSync(stdoutFile, 'w')
  const stderrFd = openSync(stderrFile, 'w')
  let result
  try {
    result = spawnSync(process.execPath, [join(workspace, 'scripts/deploy-beta.mjs'), ...args], {
      stdio: ['ignore', stdoutFd, stderrFd],
      env: {
        PATH: process.env.PATH,
        VITE_MEALLIFE_EMULATORS: '1',
        MEALLIFE_TEST_FIREBASE: JSON.stringify({
          'apps:list': [{ appId }],
          'apps:sdkconfig': { sdkConfig },
          'firestore:databases:list': [database],
          ...overrides,
        }),
      },
    })
  } finally {
    closeSync(stdoutFd)
    closeSync(stderrFd)
  }
  if (result.error) throw result.error
  const trace = join(workspace, 'calls')
  const calls: CliCall[] = existsSync(trace) ? readFileSync(trace, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)) : []
  return { status: result.status, stdout: readFileSync(stdoutFile, 'utf8'), stderr: readFileSync(stderrFile, 'utf8'), calls }
}

describe('iPhone beta deployment command', () => {
  it('requires an explicit check or deploy and refuses emulator project IDs', () => {
    const missing = run([])
    expect(missing.status).toBe(1)
    expect(missing.calls).toHaveLength(0)
    const demo = run(['--deploy', '--project', 'demo-meallife'])
    expect(demo.status).toBe(1)
    expect(demo.calls).toHaveLength(0)
  })

  it('checks a sole Web app and default native Standard database without printing config or deploying', () => {
    const result = run(['--check'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('meallife')
    expect(result.stdout).not.toContain(sdkConfig.apiKey)
    expect(result.calls.map(({ args }) => args)).toEqual([
      ['apps:list', 'WEB', '--project', 'meallife', '--json'],
      ['apps:sdkconfig', 'WEB', appId, '--project', 'meallife', '--json'],
      ['firestore:databases:list', '--project', 'meallife', '--json'],
    ])
    expect(result.calls.every(({ config }) => !config.VITE_FIREBASE_API_KEY)).toBe(true)
    const firstCall = result.calls[0]
    assert(firstCall)
    expect(existsSync(firstCall.debugDirectory)).toBe(false)
  })

  it.each([
    ['multiple apps', { 'apps:list': [{ appId }, { appId: '1:123:web:12345' }] }, 'Web アプリが複数あります'],
    ['wrong project', { 'apps:sdkconfig': { sdkConfig: { ...sdkConfig, projectId: 'another-project' } } }, '公開設定が指定のプロジェクトと一致しません'],
    ['wrong auth domain', { 'apps:sdkconfig': { sdkConfig: { ...sdkConfig, authDomain: 'wrong.firebaseapp.com' } } }, '公開設定が指定のプロジェクトと一致しません'],
    ['missing default database', { 'firestore:databases:list': [] }, '既定の Cloud Firestore'],
    ['Enterprise database', { 'firestore:databases:list': [{ ...database, databaseEdition: 'ENTERPRISE' }] }, '既定の Cloud Firestore'],
  ])('refuses to deploy with %s', (_reason, overrides, message) => {
    const result = run(['--deploy'], overrides)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(message)
    expect(result.calls.some(({ args }) => args[0] === 'deploy')).toBe(false)
  })

  it('passes the selected config to only the pinned deploy command and reports failures', () => {
    const result = run(['--deploy', '--app-id', appId, '--household-id', 'my-beta'], { deployStatus: 2 })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('デプロイに失敗')
    expect(result.calls.map(({ args }) => args[0])).toEqual(['apps:sdkconfig', 'firestore:databases:list', 'deploy'])
    const deployment = result.calls.at(-1)
    expect(deployment?.args).toEqual([
      'deploy', '--project', 'meallife', '--non-interactive', '--only', 'firestore:rules,firestore:indexes,hosting',
    ])
    expect(deployment?.config).toEqual({
      VITE_FIREBASE_API_KEY: sdkConfig.apiKey,
      VITE_FIREBASE_AUTH_DOMAIN: sdkConfig.authDomain,
      VITE_FIREBASE_PROJECT_ID: sdkConfig.projectId,
      VITE_FIREBASE_APP_ID: appId,
      VITE_FIREBASE_HOUSEHOLD_ID: 'my-beta',
      VITE_MEALLIFE_EMULATORS: '',
    })
    expect(existsSync(join(workspace, '.env.local'))).toBe(false)
  })
})
