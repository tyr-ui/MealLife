import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// Identify the checked-out source of the running bundle, not a remote latest release.
function buildRevision(command:string){
 if(command!=='build')return ''
 try{
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
  return /^[0-9a-f]{40}$/.test(sha)?sha.slice(0,12):''
 }catch{return ''}
}
export default defineConfig(({command})=>({
  define:{__APP_BUILD_SHA__:JSON.stringify(buildRevision(command))},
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
}))
