import { createRoot } from 'react-dom/client'
import { App } from './features/App'
import './style.css'

const root = createRoot(document.getElementById('root')!)
if (import.meta.env.VITE_FIREBASE_PROJECT_ID) {
  void import('./features/CloudApp').then(({ CloudApp }) => root.render(<CloudApp />))
} else {
  root.render(<App />)
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {
      window.dispatchEvent(new Event('meallife-offline-unavailable'))
    })
  })
}
