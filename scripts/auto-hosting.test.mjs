import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyChanges, hostingOnly, validatePublicConfig, reviewedDevDependencyPatch } from './auto-hosting.mjs'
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

import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import process from 'node:process'
test('actual git baseline gate stops inactive, risky, and non-ancestor revisions',()=>{
  const dir=mkdtempSync(join(tmpdir(),'auto-hosting-test-'))
  try{
    const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
    const script=fileURLToPath(new URL('./auto-hosting.mjs',import.meta.url))
    git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid')
    mkdirSync(dirname(join(dir,css)),{recursive:true})
    writeFileSync(join(dir,css),'body{}')
    writeFileSync(join(dir,'package-lock.json'),'{}')
    git('add','.');git('commit','-qm','baseline')
    const base=git('rev-parse','HEAD'),out=join(dir,'.output')
    const gate=()=>{writeFileSync(out,'');execFileSync(process.execPath,[script,'gate'],{cwd:dir,env:{...process.env,GITHUB_SHA:git('rev-parse','HEAD'),GITHUB_OUTPUT:out},stdio:['ignore','pipe','pipe']});return readFileSync(out,'utf8')}
    assert.match(gate(),/^eligible=false/)
    git('update-ref','refs/remotes/origin/hosting-approved-base',base)
    assert.match(gate(),/^eligible=false/)
    writeFileSync(join(dir,css),'body{margin:0}');git('add',css);git('commit','-qm','css')
    assert.match(gate(),/^eligible=true/)
    const unrelated=git('commit-tree',git('rev-parse','HEAD^{tree}'),'-m','unrelated')
    git('update-ref','refs/remotes/origin/hosting-approved-base',unrelated)
    assert.match(gate(),/^eligible=false/)
    git('update-ref','refs/remotes/origin/hosting-approved-base',base)
    writeFileSync(join(dir,'firestore.rules'),'fixture');git('add','firestore.rules');git('commit','-qm','rules')
    assert.match(gate(),/^eligible=false/)
    // An explicit approval must not bypass a production Rules change.
    git('update-ref','refs/remotes/origin/hosting-approved-release',git('rev-parse','HEAD'))
    assert.match(gate(),/^eligible=false/)
    git('rm','firestore.rules');git('commit','-qm','restore rules baseline')
    writeFileSync(join(dir,'src','fixture.js'),'export const fixture=1');git('add','src/fixture.js');git('commit','-qm','reviewed feature')
    // An exact tree approval permits a reviewed application change.
    const reviewed=git('rev-parse','HEAD')
    git('update-ref','refs/remotes/origin/hosting-approved-release',reviewed)
    assert.match(gate(),/^eligible=true/)
    assert.match(gate(),new RegExp('approved_release='+reviewed))
    writeFileSync(join(dir,css),'body{color:red}');git('add',css);git('commit','-qm','unreviewed')
    assert.match(gate(),/^eligible=false/)
    git('update-ref','refs/remotes/origin/hosting-approved-release',git('rev-parse','HEAD'))
    assert.match(gate(),/^eligible=true/)
    git('update-ref','refs/remotes/origin/hosting-approved-base',unrelated)
    assert.match(gate(),/^eligible=false/)
    git('update-ref','refs/remotes/origin/hosting-approved-base',base)
    writeFileSync(join(dir,'package-lock.json'),'{"unreviewed":true}');git('add','package-lock.json');git('commit','-qm','unreviewed lock')
    git('update-ref','refs/remotes/origin/hosting-approved-release',git('rev-parse','HEAD'))
    assert.match(gate(),/^eligible=false/)
    git('checkout',base,'--','package-lock.json');git('commit','-qm','restore lock')
    writeFileSync(join(dir,'package.json'),'{"scripts":{"preinstall":"unreviewed"}}');git('add','package.json');git('commit','-qm','unreviewed package')
    git('update-ref','refs/remotes/origin/hosting-approved-release',git('rev-parse','HEAD'))
    assert.match(gate(),/^eligible=false/)
    git('rm','package-lock.json');git('commit','-qm','remove lock')
    assert.match(gate(),/^eligible=false/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('only exact reviewed development dependency blobs can pass the package check',()=>{
  const reviewed=["e68c22fa9824fca82384b78813a574a274729df2","40726fcbe67604f2a6bf2599e8ad0c5d53e230e9","e68c22fa9824fca82384b78813a574a274729df2","4edeaca134bb11bfdac391741bc17b98043e4121"];
  assert.equal(reviewedDevDependencyPatch(...reviewed),true);
  for(let i=0;i<reviewed.length;i++){const altered=[...reviewed];altered[i]='0'.repeat(40);assert.equal(reviewedDevDependencyPatch(...altered),false)}
  assert.equal(reviewedDevDependencyPatch(...reviewed.slice(0,3)),false);
  assert.equal(reviewedDevDependencyPatch(reviewed[2],reviewed[3],reviewed[0],reviewed[1]),false);
});
