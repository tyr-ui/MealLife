import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import console from 'node:console'

const project = 'meallife'
const number = '43116334429'
const css = 'src/style.css'
const docs = new Set(['BETA.md', 'README.md'])
const baseRef = 'refs/remotes/origin/hosting-approved-base'
const releaseRef = 'refs/remotes/origin/hosting-approved-release'
const validSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)

// Deliberately narrow: do not infer that a JS/TS change is presentation-only.
// Exact, one-time development dependency patch. Other package changes remain blocked.
export function reviewedDevDependencyPatch(beforePackage,beforeLock,afterPackage,afterLock) {
  return beforePackage==='e68c22fa9824fca82384b78813a574a274729df2' && beforeLock==='40726fcbe67604f2a6bf2599e8ad0c5d53e230e9' &&
    afterPackage==='e68c22fa9824fca82384b78813a574a274729df2' && afterLock==='4edeaca134bb11bfdac391741bc17b98043e4121'
}

export function classifyChanges(raw) {
  if (typeof raw !== 'string') throw Error('Invalid git diff')
  const fields = raw === '' ? [] : raw.split('\0')
  if (fields.length && fields.pop() !== '') throw Error('Incomplete git diff')
  if (fields.length % 2) throw Error('Unexpected git diff record')
  let changed = false
  for (let i = 0; i < fields.length; i += 2) {
    const [status, path] = fields.slice(i, i + 2)
    if (status !== 'M' || (path !== css && !docs.has(path))) return false
    if (path === css) changed = true
  }
  return changed
}

export function validatePublicConfig(config) {
  if (!config || config.projectId !== project ||
      typeof config.appId !== 'string' || !new RegExp('^1:' + number + ':web:[a-f0-9]+$', 'i').test(config.appId) ||
      config.messagingSenderId !== number ||
      config.authDomain !== project + '.firebaseapp.com' ||
      typeof config.apiKey !== 'string' || !config.apiKey.trim()) throw Error('Published Firebase web configuration does not match the dedicated project')
  return config
}
export function hostingOnly(config) {
  const h = config?.hosting
  if (!h || typeof h !== 'object' || Array.isArray(h) || h.public !== 'dist' ||
      h.rewrites || h.redirects || h.frameworksBackend || h.source || h.site && h.site !== project) throw Error('Unexpected Hosting configuration; use manual release')
  const staticHosting = {...h}
  for (const key of Object.keys(staticHosting)) {
    if (!['public','ignore','headers','site','target','predeploy','postdeploy'].includes(key)) throw Error('Unexpected Hosting option; use manual release')
  }
  delete staticHosting.target
  delete staticHosting.predeploy
  delete staticHosting.postdeploy
  // Retain the established headers/cache settings; never deploy rules or indexes.
  return {hosting:{...staticHosting,site:project}}
}
function git(args, optional=false) {
  const r=spawnSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024})
  if(r.error || r.status!==0){if(optional && !r.error && r.status===1)return null;throw Error('Git safety check failed')}
  return r.stdout
}
function gate() {
  const head=process.env.GITHUB_SHA
  if(!validSha(head)||git(['rev-parse','HEAD']).trim()!==head)throw Error('Unexpected checkout')
  const finish=(eligible,base,reason,approvedRelease='')=>{
    if(!process.env.GITHUB_OUTPUT)throw Error('Missing GitHub output')
    writeFileSync(process.env.GITHUB_OUTPUT,'eligible='+eligible+'\nbase='+base+'\napproved_release='+approvedRelease+'\n',{flag:'a'})
    console.log(reason)
  }
  const ref=git(['rev-parse','--verify','--quiet',baseRef],true)
  if(!ref)return finish(false,'','Auto Hosting inactive: approved baseline branch is absent.')
  const base=ref.trim()
  if(!validSha(base))throw Error('Invalid approved baseline')
  const ancestor=spawnSync('git',['merge-base','--is-ancestor',base,head])
  if(ancestor.status===1)return finish(false,base,'Approved baseline is not an ancestor. Manual review required.')
  if(ancestor.error||ancestor.status!==0)throw Error('Cannot verify approved baseline')
  if(!existsSync('package-lock.json'))return finish(false,base,'Committed npm lockfile required; manual release remains available.')
  const raw=git(['diff','--name-status','--no-renames','-z',base,head,'--'])
  if(classifyChanges(raw))return finish(true,base,'CSS-only release approved by cumulative diff.')
  // A separately reviewed commit can approve one exact source tree, not an open-ended path.
  // The baseline remains required and cannot be advanced before a confirmed deployment.
  // These changes require a separately reviewed manual release even with an exact tree approval.
  const protectedPaths=['firestore.rules','firestore.indexes.json','firebase.json','firebase.production.example.json','.firebaserc','src/firebase.js','src/firebase.ts','src/lib/firebase.ts','src/lib/firebase.js','vite.config.js','.github/workflows/deploy-firebase.yml','scripts/deploy-production.mjs','scripts/setup-github-wif.sh','scripts/setup-auto-hosting-wif.sh']
  const fields=raw.split('\0')
  if(fields.some((field,i)=>i%2===1&&protectedPaths.includes(field)))return finish(false,base,'Protected production configuration changed; use manual release.')
  if(fields.some((field,i)=>i%2===1&&(field==='package-lock.json'||field==='package.json'))){
    const blob=(ref,path)=>git(['ls-tree','--format=%(objectname)',ref,'--',path]).trim()
    if(!reviewedDevDependencyPatch(blob(base,'package.json'),blob(base,'package-lock.json'),blob(head,'package.json'),blob(head,'package-lock.json')))return finish(false,base,'Dependency or package configuration changed; use manual release.')
  }
  const approved=git(['rev-parse','--verify','--quiet',releaseRef],true)?.trim()
  if(raw&&approved){
    if(!validSha(approved))throw Error('Invalid reviewed release ref')
    const tree=ref=>git(['rev-parse',ref+'^{tree}']).trim()
    if(tree(approved)===tree(head))return finish(true,base,'Exact reviewed source tree approved for Hosting only.',approved)
  }
  return finish(false,base,'Manual review required: non-CSS changes do not match an approved release tree.')
}
async function build() {
  if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/main')throw Error('This build is restricted to main CI')
  const response=await globalThis.fetch('https://meallife.firebaseapp.com/__/firebase/init.json',{redirect:'error',signal:globalThis.AbortSignal.timeout(20000),cache:'no-store'})
  if(!response.ok)throw Error('Published Firebase configuration unavailable; use manual release')
  const config=validatePublicConfig(await response.json())
  const env={...process.env,VITE_FIREBASE_API_KEY:config.apiKey,VITE_FIREBASE_APP_ID:config.appId,VITE_FIREBASE_PROJECT_ID:project,VITE_FIREBASE_AUTH_DOMAIN:'meallife.firebaseapp.com',VITE_FIREBASE_HOUSEHOLD_ID:'meal-life-beta',VITE_MEALLIFE_EMULATORS:'',VITE_USE_EMULATORS:''}
  const result=spawnSync('npm',['run','build:hosting'],{env,stdio:'inherit'})
  if(result.error||result.status!==0)throw Error('Hosting build failed')
  writeFileSync('.firebase-auto-hosting.json',JSON.stringify(hostingOnly(JSON.parse(readFileSync('firebase.json','utf8')))),{flag:'wx'})
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv[2]==='gate')gate()
  else if(process.argv[2]==='build')await build()
  else throw Error('Use gate or build')
}
