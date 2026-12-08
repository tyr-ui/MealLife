import {useState} from 'react'
import {foods,type FoodId} from '../domain/catalog'
import {convertMeasure,measureUnits,spoonGrams,spoonReference,suggestedMeasure,type MeasureUnit} from '../domain/ingredientMeasures'
type MeasureDraft={amount:string;manual:string}

export function IngredientMeasure({food,source,apply}:{food:FoodId;source:string;apply:(grams:string)=>void}){
 const initial=suggestedMeasure(source)
 const [unit,setUnit]=useState<MeasureUnit>(initial?.unit??'個')
 const [drafts,setDrafts]=useState<Partial<Record<MeasureUnit,MeasureDraft>>>(()=>
  initial?{[initial.unit]:{amount:initial.amount,manual:''}}:{})
 const {amount='',manual=''}=drafts[unit]??{}
 function changeDraft(key:keyof MeasureDraft,value:string){
  setDrafts(old=>({...old,[unit]:{amount:'',manual:'',...old[unit],[key]:value}}))
 }
 const [useTable,setUseTable]=useState(false)
 const standard=spoonGrams(food,unit)
 const usingTable=useTable&&standard!==undefined
 const result=convertMeasure(amount,usingTable?String(standard):manual)
 return <details>
 <summary>個数・計量スプーンからgへ換算</summary>
 <p className="muted">対象：{foods[food].name}。{foods[food].basis}の重量に合わせてください。{initial?'原文から読み取った単位・数量を確認してください。':'原文の単位と数量を入力してください。範囲や適量は自動換算しません。'}</p>
 <p className="muted">数量と単位重量は単位ごとに保持します。単位を切り替えるだけでは材料の重量欄に反映しません。</p>
 <label>数量（1/2なども可）<input value={amount} onChange={e=>changeDraft('amount',e.currentTarget.value)} maxLength={16}/></label>
 <label>単位<select value={unit} onChange={e=>{setUnit(e.currentTarget.value as MeasureUnit);setUseTable(false)}}>{measureUnits.map(u=><option key={u}>{u}</option>)}</select></label>
 {standard!==undefined&&<>
 <p>一般的な目安：{unit}1 = 約{standard} g。<a href={spoonReference} target="_blank" rel="noreferrer noopener">出典（日本スポーツ振興センター）</a></p>
 <p className="muted">すり切りの標準値です。油やみそなど商品・計り方により異なります。食塩の値は精製塩相当です。粗塩等は実測値を使ってください。</p>
 <label className="check"><input type="checkbox" checked={usingTable} onChange={e=>setUseTable(e.currentTarget.checked)}/>この食材と計量方法に一般的な目安を使用する</label>
 </>}
 {!usingTable&&<label>1{unit}あたりの正味重量（g・商品表示または実測）<input value={manual} onChange={e=>changeDraft('manual',e.currentTarget.value)} inputMode="decimal" maxLength={16}/></label>}
 {result&&<p>{usingTable?'換算目安':'入力値からの換算'}：{result.grams} g{result.rounded?'（0.25g刻みに丸め）':''}</p>}
 <button type="button" disabled={!result} onClick={()=>{if(result)apply(String(result.grams))}}>この換算値を重量欄へ反映</button>
 <p className="muted">反映後も、材料一覧全体の確認が必要です。個数・袋などの標準重量は推測しません。</p>
 </details>
}
