import { readFileSync } from 'node:fs'
import { assertFails,assertSucceeds,initializeTestEnvironment,type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection,deleteDoc,doc,getDocFromServer,getDocs,setDoc,type Firestore } from 'firebase/firestore'
import { afterAll,beforeAll,beforeEach,expect,it } from 'vitest'
import { cloudReferences,createCloudHousehold,readMembership } from '../src/data/cloud'
import { decodePersonal,decodeShared } from '../src/data/sharedState'
import { defaultState,getSlot,saveSlot } from '../src/domain/state'
import { saveArchiveTrial,readArchiveTrial } from './support/archiveEmulator'
import { trialRules } from './support/archiveTrialRules'

const group='archive-test-household',today='2026-12-01'
const uuid=(i:number)=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0')
let emulator:RulesTestEnvironment
const originalRules=readFileSync('firestore.rules','utf8')
const marker='      // Household membership is provisioned'
beforeAll(async()=>{
 if(!process.env.FIRESTORE_EMULATOR_HOST||!originalRules.includes(marker))throw Error('Run using the isolated emulator.')
 emulator=await initializeTestEnvironment({projectId:'demo-meallife',firestore:{rules:originalRules.replace(marker,()=>trialRules+'\n'+marker)}})
})
beforeEach(async()=>{
 await emulator.clearFirestore()
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group),{ownerUid:'sample-a',partnerUid:'sample-b'})
 })
})
afterAll(async()=>{await emulator?.cleanup()})
function client(uid?:string):Firestore{
 return (uid?emulator.authenticatedContext(uid):emulator.unauthenticatedContext()).firestore() as unknown as Firestore
}
async function fixture(){
 const owner=await readMembership(client('sample-a'),group,'sample-a')
 const partner=await readMembership(client('sample-b'),group,'sample-b')
 const state=saveSlot(defaultState(),{...getSlot(defaultState(),'2026-05-01','dinner'),recipeId:'natto-rice'})
 state.lots=[{id:uuid(1),foodId:'rice',grams:0,measured:true,location:'常温',expiry:null,opened:null,source:'manual',at:'2026-05-01T00:00:00Z'}]
 state.members[0]!.activityDays=[{date:'2026-05-01',kind:'training',extraKcal:200}]
 state.members[0]!.externalMeals=[{id:uuid(2),date:'2026-05-01',title:'本人の架空記録',kind:'restaurant',accuracy:'estimate',amounts:{kcal:500}}]
 await createCloudHousehold(owner,state)
 return {owner,partner}
}
it('試験文書を原子的に保存し共有と本人の全履歴を復元する。元の文書は変更しない',async()=>{
 const {owner,partner}=await fixture()
 const refs=cloudReferences(owner)
 const originalShared=(await getDocFromServer(refs.shared)).data()!
 const originalPersonal=(await getDocFromServer(refs.personal)).data()!
 const saved=await saveArchiveTrial(owner,'trial-one',today)
 expect(saved.shared.parts.length).toBe(2)
 expect(saved.personal.parts.length).toBe(2)
 const recovered=await readArchiveTrial(owner,'trial-one')
 expect(recovered.shared).toEqual(decodeShared(originalShared))
 expect(recovered.personal).toEqual(decodePersonal(originalPersonal.json))
 expect((await getDocFromServer(refs.shared)).data()).toEqual(originalShared)
 expect((await getDocFromServer(refs.personal)).data()).toEqual(originalPersonal)
 await expect(saveArchiveTrial(owner,'trial-one',today)).rejects.toThrow('既に存在')
 const shared=doc(partner.db,'households',group,'archiveTrials','trial-one')
 await assertSucceeds(getDocFromServer(shared))
 for(const part of saved.shared.parts){
  const row=await assertSucceeds(getDocFromServer(doc(shared,'parts',part.key)))
  expect(row.data()?.json).not.toContain('本人の架空記録')
 }
 expect((await getDocFromServer(shared)).data()?.json).not.toContain('本人の架空記録')
 const own=doc(partner.db,'households',group,'private','sample-a','archiveTrials','trial-one')
 await assertFails(getDocFromServer(own))
 for(const part of saved.personal.parts)await assertFails(getDocFromServer(doc(own,'parts',part.key)))
 await assertFails(setDoc(own,{json:'{}'}))
 await assertFails(getDocs(collection(partner.db,'households',group,'archiveTrials')))
 await assertFails(setDoc(shared,{json:'{}'}))
 await assertFails(deleteDoc(doc(owner.db,shared.path)))
 await assertFails(setDoc(doc(owner.db,shared.path,'parts','slots-2026-06-1'),{json:'{}'}))
 for(const uid of [undefined,'outsider']){
  await assertFails(getDocFromServer(doc(client(uid),shared.path)))
  await assertFails(getDocFromServer(doc(client(uid),own.path)))
 }
})
it('破損した文書を復元しない。孤立した食事確認があると試験保存しない',async()=>{
 const {owner}=await fixture()
 const saved=await saveArchiveTrial(owner,'trial-one',today)
 await emulator.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'households',group,'archiveTrials','trial-one','parts',saved.shared.parts[0]!.key),{json:'{}'})
 })
 await expect(readArchiveTrial(owner,'trial-one')).rejects.toThrow('欠損または変更')
 const personal=cloudReferences(owner).personal
 await setDoc(personal,{revision:2,json:JSON.stringify({eaten:[uuid(999)]})})
 await expect(saveArchiveTrial(owner,'trial-two',today)).rejects.toThrow('孤立した食事確認')
 expect((await getDocFromServer(doc(owner.db,'households',group,'archiveTrials','trial-two'))).exists()).toBe(false)
})
