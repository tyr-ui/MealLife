import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyChanges, hostingOnly, validatePublicConfig } from './auto-hosting.mjs'
const css='src/style.css'
test('only an existing stylesheet modification plus optional known docs can publish',()=>{
  assert.equal(classifyChanges('M\0'+css+'\0'),true)
  assert.equal(classifyChanges('M\0README.md\0M\0'+css+'\0'),true)
  for(const path of ['firestore.rules','firestore.indexes.json','package-lock.json','package.json','src/main.jsx','public/app.mjs','.github/workflows/ci.yml','scripts/auto-hosting.mjs','unknown.css']){
    assert.equal(classifyChanges('M\0'+css+'\0M\0'+path+'\0'),false)
  }
  assert.equal(classifyChanges('M\0README.md\0'),false)
  assert.equal(classifyChanges(''),false)
  assert.equal(classifyChanges('D\0'+css+'\0'),false)
  assert.equal(classifyChanges('A\0'+css+'\0'),false)
  assert.throws(()=>classifyChanges('M\0'+css))
})
test('production configuration is pinned and deploy configuration omits rules and hooks',()=>{
  const config={projectId:'meallife',appId:'1:43116334429:web:abc123',messagingSenderId:'43116334429',authDomain:'meallife.firebaseapp.com',apiKey:'test-only'}
  assert.equal(validatePublicConfig(config),config)
  assert.throws(()=>validatePublicConfig({...config,projectId:'other'}))
  assert.throws(()=>validatePublicConfig({...config,appId:'1:123:web:abc'}))
  const headers=[{source:'**',headers:[{key:'Cache-Control',value:'no-cache'}]}]
  assert.deepEqual(hostingOnly({firestore:{rules:'firestore.rules'},hosting:{public:'dist',target:'old',predeploy:'build',postdeploy:'anything',headers}}),{hosting:{public:'dist',headers,site:'meallife'}})
  assert.throws(()=>hostingOnly({hosting:{public:'wrong'}}))
  assert.throws(()=>hostingOnly({hosting:{public:'dist',rewrites:[]}}))
})
