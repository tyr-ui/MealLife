import {useState,type FormEvent} from 'react'
import {recipeSearchLinks} from '../domain/recipeSearch'
export function ExternalRecipeSearch({register}:{register:(title:string)=>void}){
 const [query,setQuery]=useState('')
 const [submitted,setSubmitted]=useState('')
 const links=recipeSearchLinks(submitted)
 function search(e:FormEvent<HTMLFormElement>){e.preventDefault();setSubmitted(query)}
 return <details><summary>外部レシピサイトから探す</summary>
 <form className="stacked-form" onSubmit={search}>
 <label>料理名・食材・条件<input value={query} onChange={e=>{setQuery(e.currentTarget.value);setSubmitted('')}} required maxLength={120} placeholder="例：麻婆豆腐、豚肉 キャベツ 時短"/></label>
 <button type="submit" disabled={!query.trim()}>検索先を表示</button>
 </form>
 <p className="muted">検索先のリンクを開いたときだけ、入力した検索語がGoogleに送信されます。世帯データ・在庫・健康情報は自動送信しません。個人情報は入力しないでください。</p>
 {links.length>0&&<>
 <ul className="clean-list">{links.map(link=><li key={link.id}><a href={link.url} target="_blank" rel="noreferrer noopener">{link.name}の検索結果を開く</a></li>)}</ul>
 <p className="muted">検索エンジンのサイト指定検索です。結果の網羅性・無料閲覧・材料の正確性は保証しません。気に入った料理のURL・材料を確認して登録してください。ページ内容の自動取得は行いません。</p>
 <button type="button" onClick={()=>register(submitted.normalize('NFKC').trim().slice(0,80))}>見つけた料理の材料を登録</button>
 </>}
 </details>
}
