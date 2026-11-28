import { spawnSync } from 'node:child_process'
import console from 'node:console'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = join(root, 'node_modules/firebase-tools/lib/bin/firebase.js')
const webAppId = /^1:\d+:web:[0-9a-f]+$/i
const usage = '使い方: npm run deploy:beta -- --check または --deploy [--project ID] [--app-id ID] [--household-id ID]'

function readFirebase(args, env) {
  const [command] = args
  const output = join(env.FIREBASE_DEBUG_PATH, 'response.json')
  const fd = openSync(output, 'w', 0o600)
  let result
  try {
    result = spawnSync(process.execPath, [cli, ...args, '--json'], { cwd: root, env, stdio: ['ignore', fd, 'ignore'] })
  } finally {
    closeSync(fd)
  }
  if (result.error) throw result.error
  let response
  try {
    response = JSON.parse(readFileSync(output, 'utf8'))
  } catch {
    throw new Error(`Firebase CLI の ${command} の結果を読み取れません。Node.js 24 と npm ci を確認してください。`)
  }
  if (result.status !== 0 || response?.status !== 'success') {
    throw new Error(`Firebase CLI の ${command} に失敗しました。${response?.error ?? ''}`)
  }
  return response.result
}

function run() {
  const { values } = parseArgs({ options: {
    'check': { type: 'boolean' },
    'deploy': { type: 'boolean' },
    'help': { type: 'boolean' },
    'project': { type: 'string', default: 'meallife' },
    'app-id': { type: 'string' },
    'household-id': { type: 'string', default: 'meal-life-beta' },
  } })
  if (values.help) {
    console.log(usage)
    return
  }
  if (Boolean(values.check) === Boolean(values.deploy)) throw new Error(usage)
  const project = values.project
  const household = values['household-id']
  let appId = values['app-id']
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) || project.startsWith('demo-')) {
    throw new Error('実際の Firebase プロジェクト ID を指定してください。')
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(household)) throw new Error('世帯 ID の形式が正しくありません。')
  if (appId !== undefined && !webAppId.test(appId)) throw new Error('Firebase Web アプリの ID を指定してください。')
  if (!existsSync(cli)) throw new Error('依存関係がありません。先に npm ci を実行してください。')

  const debugDirectory = mkdtempSync(join(tmpdir(), 'meallife-deploy-'))
  try {
    const env = { ...process.env, FIREBASE_DEBUG_PATH: debugDirectory }
    const target = ['--project', project]
    if (!appId) {
      const apps = readFirebase(['apps:list', 'WEB', ...target], env)
      if (!Array.isArray(apps) || apps.length === 0) {
        throw new Error('Firebase Console で Web アプリの登録を確認してください。')
      }
      if (apps.length > 1) throw new Error('Web アプリが複数あります。Firebase Console のアプリ ID を --app-id で指定してください。')
      appId = apps[0]?.appId
      if (!webAppId.test(appId)) throw new Error('Firebase Web アプリの ID を確認できません。')
    }

    const config = readFirebase(['apps:sdkconfig', 'WEB', appId, ...target], env)?.sdkConfig
    if (config?.projectId !== project || config.authDomain !== `${project}.firebaseapp.com` ||
        config.appId !== appId || typeof config.apiKey !== 'string' || !config.apiKey.trim()) {
      throw new Error('Web アプリの公開設定が指定のプロジェクトと一致しません。Firebase Console で登録を確認してください。')
    }

    const databases = readFirebase(['firestore:databases:list', ...target], env)
    const database = databases?.find((item) => item.name === `projects/${project}/databases/(default)`)
    if (!database || database.type !== 'FIRESTORE_NATIVE' ||
        ![undefined, 'DATABASE_EDITION_UNSPECIFIED', 'STANDARD'].includes(database.databaseEdition)) {
      throw new Error('既定の Cloud Firestore（Standard、Firestore Native）が必要です。Firebase Console の設定を確認してください。')
    }
    if (values.check) {
      console.log(`${project} の Web アプリ設定と既定の Cloud Firestore（Standard）を確認しました。`)
      return
    }

    const result = spawnSync(process.execPath, [cli, 'deploy', ...target, '--non-interactive',
      '--only', 'firestore:rules,firestore:indexes,hosting'], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...env,
        VITE_FIREBASE_API_KEY: config.apiKey,
        VITE_FIREBASE_AUTH_DOMAIN: config.authDomain,
        VITE_FIREBASE_PROJECT_ID: project,
        VITE_FIREBASE_APP_ID: appId,
        VITE_FIREBASE_HOUSEHOLD_ID: household,
        VITE_MEALLIFE_EMULATORS: '',
      },
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error('デプロイに失敗しました。Firebase CLI の出力を確認してください。')
  } finally {
    rmSync(debugDirectory, { recursive: true, force: true })
  }
}

try {
  run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
