import {useState,type FormEvent} from 'react'
import {estimateEnergy,energyReference} from '../domain/energyEstimate'
export function EnergyEstimate({weight}:{weight?:number}){
 const [result,setResult]=useState<ReturnType<typeof estimateEnergy>>()
 const [error,setError]=useState('')
 function calculate(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  const next=estimateEnergy({age:Number(f.get('age')),heightCm:Number(f.get('height')),weightKg:Number(f.get('weight')),coefficient:f.get('coefficient'),factor:Number(f.get('factor'))})
  setResult(next);setError(next?'':'入力値を確認してください。')
 }
 return <details>
  <summary>必要エネルギーの参考計算</summary>
  <p className="muted">健康な成人（19〜78歳）向けの安静時エネルギー推定式に、自分で指定した活動係数を掛けて維持エネルギーの概算を表示します。日本人専用の式ではありません。妊娠・授乳中、病気、医療上の食事制限がある場合には使用しないでください。入力は保存・共有されません。</p>
  <form className="stacked-form" onSubmit={calculate} onChange={()=>{setResult(undefined);setError('')}}>
   <label>年齢（歳）<input name="age" type="number" min={19} max={78} required/></label>
   <label>身長（cm）<input name="height" type="number" min={120} max={220} step="0.1" required/></label>
   <label>現在の体重（kg）<input name="weight" type="number" min={30} max={250} step="0.1" defaultValue={weight??''} required/></label>
   <label>推定式の係数<select name="coefficient" required defaultValue=""><option value="">選択してください</option><option value="male">男性式（+5）</option><option value="female">女性式（−161）</option></select></label>
   <label>通常日の活動係数（手動選択）<select name="factor" defaultValue="" required><option value="">選択してください</option>{[1.2,1.4,1.5,1.6,1.75,1.9,2,2.2].map(n=><option value={n} key={n}>{n}</option>)}</select></label>
   <p className="muted">係数は仮定です。小さい値ほど活動が少ない想定です。</p>
   <button type="submit">参考値を計算</button>
  </form>
  {error&&<p className="notice error" role="alert">{error}</p>}
  {result&&<div className="notice" role="status"><p>安静時の推定：{result.resting} kcal/日</p><p><strong>維持エネルギーの概算：{result.maintenance} kcal/日</strong></p><p>目標は自分で確認して下の栄養目標へ設定してください。増量・減量による自動加減算はしません。活動係数に含む運動を追加目標に二重計上しないでください。</p></div>}
  <p className="muted">出典 <a href={energyReference} target="_blank" rel="noreferrer">Mifflin–St Jeor式（1990年）</a>。活動係数による維持量は簡易推定です。</p>
 </details>
}
