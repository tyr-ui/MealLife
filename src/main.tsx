import { createRoot } from 'react-dom/client'
import { App } from './features/App'
import './style.css'

const root = createRoot(document.getElementById('root')!)
const reviewDemo = new URLSearchParams(location.search).get('demo') === '1'
if (reviewDemo) {
  void import('./features/ReviewDemo').then(({ ReviewDemo }) => root.render(<ReviewDemo />))
} else if (import.meta.env.VITE_FIREBASE_PROJECT_ID) {
  void import('./features/CloudApp').then(({ CloudApp }) => root.render(<CloudApp />))
} else {
  root.render(<App />)
}

if (!reviewDemo && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {
      window.dispatchEvent(new Event('meallife-offline-unavailable'))
    })
  })
}
