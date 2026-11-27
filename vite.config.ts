import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { sourcemap: false },
  plugins: [{
    name: 'meallife-offline-shell',
    apply: 'build',
    generateBundle(_, bundle) {
      const assets = ['index.html', ...Object.keys(bundle), 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']
      const worker = readFileSync(new URL('./scripts/sw.js', import.meta.url), 'utf8')
      const hash = createHash('sha256').update(worker).update(readFileSync(new URL('./index.html', import.meta.url)))
      for (const entry of Object.values(bundle)) {
        hash.update(entry.type === 'asset' ? entry.source : entry.code)
      }
      for (const path of assets.slice(-3)) {
        hash.update(readFileSync(new URL('./public/' + path, import.meta.url)))
      }
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: worker.replace('__CACHE_VERSION__', hash.digest('hex').slice(0, 16))
          .replace('["__PRECACHE__"]', JSON.stringify(assets)),
      })
    },
  }],
})
