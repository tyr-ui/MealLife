import process from 'node:process'
import { build } from 'vite'

Object.assign(process.env, {
  VITE_FIREBASE_API_KEY: 'demo-meallife-key',
  VITE_FIREBASE_AUTH_DOMAIN: '127.0.0.1:5009',
  VITE_FIREBASE_PROJECT_ID: 'demo-meallife',
  VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000',
  VITE_FIREBASE_HOUSEHOLD_ID: 'sample-browser-household',
  VITE_MEALLIFE_EMULATORS: '1',
})
await build()
