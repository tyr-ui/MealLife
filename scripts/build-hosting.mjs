import process from 'node:process'
import { build, loadEnv } from 'vite'

const config = loadEnv('production', process.cwd(), 'VITE_')
const keys = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'HOUSEHOLD_ID']
const project = config.VITE_FIREBASE_PROJECT_ID
if (keys.some((key) => !config['VITE_FIREBASE_' + key]) || !project || project.startsWith('demo-') ||
    config.VITE_MEALLIFE_EMULATORS ||
    config.VITE_FIREBASE_AUTH_DOMAIN !== project + '.firebaseapp.com' ||
    (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== project)) {
  throw new Error('Use the Firebase web app settings for the deployment project. See BETA.md.')
}
await build()
