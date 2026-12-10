import { useEffect, useState } from 'react'
import { getRedirectResult, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth'
import { createCloudHousehold, openCloud, readMembership, type CloudSession } from '../data/cloud'
import { cloudError, useCloudHousehold, type DailyRoute } from '../data/useCloudHousehold'
import { useHousehold } from '../data/useHousehold'
import { allergens, foodIds, foods } from '../domain/catalog'
import { todayJst } from '../domain/dates'
import type { State } from '../domain/state'
import { exportBackup, loadBackup } from '../import/backup'
import { App } from './App'
import { archiveBrowserEnabled } from '../data/browserHistory'
import { ArchiveHistory } from './ArchiveHistory'
import { doc,onSnapshot } from 'firebase/firestore'
import { readActiveCatalog } from '../data/activePagedCatalog'
import {browserRolloverPlan} from '../data/browserRollover'
import {RolloverMaintenance} from './RolloverPanel'

let connection: ReturnType<typeof openCloud> | undefined

export function CloudApp() {
  const local = useHousehold()
  const [useLocal, setUseLocal] = useState(false)
  const [user, setUser] = useState<User | null | undefined>()
  const [session, setSession] = useState<CloudSession>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    try {
      connection ??= openCloud()
      const stop = onAuthStateChanged(connection.auth, setUser, () => setError('ログイン状態を確認できませんでした。'))
      void getRedirectResult(connection.auth).catch((failure: unknown) => setError(cloudError(failure)))
      return stop
    } catch (failure) {
      setError(cloudError(failure))
      setUser(null)
    }
  }, [])

  useEffect(() => {
    if (!user || !connection) return
    let cancelled = false
    const active = connection
    void readMembership(active.db, active.household, user.uid).then((approved) => {
      if (!cancelled) { setSession(approved); setError('') }
    }).catch((failure: unknown) => {
      if (!cancelled) setError(cloudError(failure))
    })
    return () => { cancelled = true }
  }, [user, retry])

  function logout() {
    setSession(undefined)
    setError('')
    if (connection) void signOut(connection.auth).catch((failure: unknown) => setError(cloudError(failure)))
  }

  if (useLocal) return <App controller={local} returnToBeta={() => setUseLocal(false)} />
  if (session && user?.uid === session.uid) return archiveBrowserEnabled()?<TrialCloudRouter key={session.uid} session={session} local={local} logout={logout}/>:<CloudHousehold key={session.uid} session={session} local={local} logout={logout} />
  return <main id="main" tabIndex={-1}>
    <section className="hero"><h1>MealLife 共有ベータ</h1><p>世帯の献立・買い物・在庫を2人で使えます。</p></section>
    <section className="panel">
      {/* Keep the local entry fixed while the login status and actions load. */}
      <button type="button" onClick={() => setUseLocal(true)}>この端末だけで使う</button>
      {error && <p className="notice error" role="alert">{error}</p>}
      {user === undefined && <p role="status">ログイン状態を確認中…</p>}
      {user === null && <div className="button-row">
        <button type="button" className="primary" disabled={!connection} onClick={() => {
          setError('')
          if (connection) void signInWithPopup(connection.auth, new GoogleAuthProvider()).catch((failure: unknown) => setError(cloudError(failure)))
        }}>Googleでログイン</button>
        <button type="button" disabled={!connection} onClick={() => {
          setError('')
          if (connection) void signInWithRedirect(connection.auth, new GoogleAuthProvider()).catch((failure: unknown) => setError(cloudError(failure)))
        }}>画面を切り替えてログイン</button>
      </div>}
      {user && <>
        <h2>世帯への参加</h2>
        <p>管理者に自分のUIDを伝え、承認後に再確認してください。</p>
        <label>自分のUID<input value={user.uid} readOnly /></label>
        <div className="button-row">
          <button type="button" onClick={() => setRetry((value) => value + 1)}>参加状況を再確認</button>
          <button type="button" onClick={logout}>ログアウト</button>
        </div>
      </>}
    </section>
  </main>
}

type HouseholdProps={session:CloudSession;local:ReturnType<typeof useHousehold>;logout:()=>void}
function TrialCloudRouter(props:HouseholdProps){
 const {session,logout}=props
 const [route,setRoute]=useState<{daily?:DailyRoute;issue?:string;rollover?:ReturnType<typeof browserRolloverPlan>}>()
 useEffect(()=>{
  let epoch=0,verified: string|undefined
  const stop=onSnapshot(doc(session.db,'households',session.household,'migrationControl','lock'),{includeMetadataChanges:true},snapshot=>{
   const attempt=++epoch
   if(snapshot.metadata.fromCache){verified=undefined;setRoute({issue:'試験用保存先をオンラインで確認してください。'});return}
   if(!snapshot.exists()){verified=undefined;setRoute({});return}
   const value=snapshot.data()
   if(value.mode==='rolloverConsent'){
    verified=undefined
    try{setRoute({rollover:browserRolloverPlan(value)})}
    catch{setRoute({issue:'分割保存の準備・保守中、または索引が不正です。編集を停止しています。'})}
    return
   }
   // The async catalog verification must not allow an old response to
   // reopen a daily route after the listener receives a freeze.
   const encoded=JSON.stringify(value)
   if(verified===encoded)return
   verified=undefined;setRoute(undefined)
   void readActiveCatalog(session,value).then(catalog=>{
    if(attempt!==epoch)return
    verified=encoded
    const generation=catalog.generations.at(-1)!
    setRoute({daily:{id:generation.id,cutoff:generation.cutoff}})
   }).catch(()=>{if(attempt===epoch)setRoute({issue:'分割保存の準備・保守中、または索引が不正です。編集を停止しています。'})})
  },error=>{epoch++;setRoute({issue:cloudError(error)})})
  return ()=>{epoch++;stop()}
 },[session])
 if(route?.rollover)return <RolloverMaintenance key={route.rollover.next} session={session} lock={route.rollover} logout={logout}/>
 if(!route||route.issue)return <main id="main"><h1>MealLife 共有ベータ</h1><p role="status">{route?.issue??'試験用保存先を確認中…'}</p><button type="button" onClick={logout}>ログアウト</button></main>
 return <CloudHousehold key={route.daily?route.daily.id+'/'+route.daily.cutoff:'legacy'} {...props} daily={route.daily}/>
}

function CloudHousehold({session,local,logout,daily}:HouseholdProps&{daily?:DailyRoute}) {
  const cloud = useCloudHousehold(session,daily)
  const [historyOpen,setHistoryOpen]=useState(false)
  const [creating, setCreating] = useState(false)
  const [issue, setIssue] = useState('')
  const [backup, setBackup] = useState<{ filename: string; state: State }>()
  const member = cloud.saved?.state.members.find(({ id }) => id === session.member)

  async function initialize(source?: State) {
    const text = source ? '献立・在庫・購入等の世帯データをコピーし、ログイン中の本人の栄養目標と食事記録を本人用に保存します。表示名・食事制約・曜日別の予定は各自で設定し直してください。'
      : '空の世帯データを新規作成します。'
    if (!window.confirm(text + ' 続けますか？')) return
    setCreating(true)
    setIssue('')
    try { await createCloudHousehold(session, source) }
    catch (failure) { setIssue(cloudError(failure)) }
    finally { setCreating(false) }
  }

  if(daily&&!cloud.saved)return <main id="main"><h1>MealLife 分割保存（試験版）</h1><p role="status">{cloud.error||'試験用データを確認中…'}</p><button type="button" onClick={logout}>ログアウト</button></main>
  if(historyOpen&&archiveBrowserEnabled())return <ArchiveHistory session={session} back={()=>setHistoryOpen(false)}/>
  if (cloud.saved?.state.members.every(({ sharingReady }) => sharingReady)) {
    return <App controller={cloud} cloudMember={session.member} cloudConnected={cloud.connected} dailyCutoff={daily?.cutoff} logout={logout} openArchiveHistory={archiveBrowserEnabled()?()=>setHistoryOpen(true):undefined} />
  }
  return <main id="main" tabIndex={-1}>
    <h1>MealLife 共有ベータ</h1>
    <section className="panel">
      {(issue || cloud.error) && <p className="notice error" role="alert">{issue || cloud.error}</p>}
      {!cloud.loaded && !cloud.error && <p role="status">世帯に接続中です。オフライン時は接続を確認してください。</p>}
      {!daily && cloud.loaded && !cloud.initialized && (session.member === 'm1' ? <>
        <h2>共有データを作成</h2>
        <p>ローカルデータをコピーする場合は、先にバックアップを保存できます。</p>
        <div className="button-row">
          <button type="button" disabled={!local.saved} onClick={() => {
            if (local.saved) exportBackup(local.saved.state, todayJst())
          }}>ローカルJSONを保存</button>
          <button type="button" disabled={!local.saved || creating || !cloud.connected} onClick={() => { if (local.saved) void initialize(local.saved.state) }}>ローカルデータをコピー</button>
          <button type="button" disabled={creating || !cloud.connected} onClick={() => void initialize()}>空の世帯を作成</button>
        </div>
        <label>別のアドレスで使っていたMealLifeのバックアップ
          <input type="file" accept="application/json,.json" disabled={creating} onChange={async (event) => {
            const input = event.currentTarget
            const file = input.files?.[0]
            input.value = ''
            setIssue('')
            setBackup(undefined)
            if (!file) return
            try { setBackup({ filename: file.name, state: await loadBackup(file) }) }
            catch (error) { setIssue(cloudError(error)) }
          }} />
        </label>
        {backup && <p>{backup.filename} ／ 食事予定 {backup.state.slots.length}件・在庫 {backup.state.lots.length}件</p>}
        <button type="button" disabled={!backup || creating || !cloud.connected}
          onClick={() => { if (backup) void initialize(backup.state) }}>JSONから共有データを作成</button>
      </> : <p>世帯の管理者が共有データを作ると参加できます。</p>)}
      {member && !member.sharingReady && <form className="stacked-form" key={member.id} onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        void cloud.commit((current) => ({ state: { ...current, members: current.members.map((person) =>
          person.id !== session.member ? person : {
            ...person, name: String(form.get('name')), sharingReady: true,
            allergens: allergens.filter((allergen) => form.has('allergen-' + allergen)),
            excludedFoods: foodIds().filter((food) => form.has('food-' + food)),
          }) } }))
      }}>
        <h2>共有する名前と食事制約を確認</h2>
        <label>表示名<input name="name" defaultValue={member.name} required maxLength={24} /></label>
        <fieldset className="choices"><legend>アレルゲン候補</legend>
          {allergens.map((allergen) => <label key={allergen}><input type="checkbox" name={'allergen-' + allergen}
            defaultChecked={member.allergens.includes(allergen)} />{allergen}</label>)}
        </fieldset>
        <details><summary>個別に除外する食材</summary><fieldset className="choices">
          {foodIds().map((food) => <label key={food}><input type="checkbox" name={'food-' + food}
            defaultChecked={member.excludedFoods.includes(food)} />{foods[food].name}</label>)}
        </fieldset></details>
        <p>この設定を同じ世帯の相手に共有します。商品表示や混入の可能性は使用前に確認してください。</p>
        <button type="submit" className="primary" disabled={cloud.busy || !cloud.connected}>食事制約を確認して参加</button>
      </form>}
      {member?.sharingReady && <p>もう1人が表示名と食事制約を確認すると開始できます。</p>}
      <button type="button" disabled={cloud.busy || creating} onClick={logout}>ログアウト</button>
    </section>
  </main>
}
