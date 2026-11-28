import { createRoot } from 'react-dom/client'
import { App } from './features/App'
import './style.css'

createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {
      window.dispatchEvent(new Event('meallife-offline-unavailable'))
    })
  })
}
