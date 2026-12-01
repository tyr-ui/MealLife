import { evaluatePreference } from '../planner/preferenceEvaluation'
import type { State } from '../domain/state'

export function PreferenceEvaluation({state,today}:{state:State;today:string}){
 const result=evaluatePreference(state,today)
 const fmt=(n:number|null)=>n===null?'—':n.toFixed(2)
 return <details>
  <summary>好みの推定精度を検証</summary>
  <p>過去56日間に調理し評価した料理から、1種類ずつ評価とお気に入りを隠して予測します。予測対象の料理は学習にも含めません。</p>
  <p>評価済み {result.rated}種類 ／ 比較可能 {result.count}種類</p>
  {result.count===0?<p>比較には少なくとも4種類の評価済み料理が必要です。さらに共通の主要食材を持つ他の評価済み料理が2種類以上必要です。</p>:<>
   <table><caption>5段階評価の平均絶対誤差（小さいほど良い）</caption><thead><tr><th>方式</th><th>誤差</th></tr></thead>
    <tbody><tr><th>常に3と予測</th><td>{fmt(result.neutralError)}</td></tr>
    <tr><th>他の料理の平均評価</th><td>{fmt(result.meanError)}</td></tr>
    <tr><th>食材による好み推定</th><td>{fmt(result.learnedError)}</td></tr></tbody></table>
   <p>固定値3に対し改善 {result.improved}種類 ／ 悪化 {result.worsened}種類 ／ 同等 {result.count-result.improved-result.worsened}種類</p>
   <p className="muted">評価可能だった料理だけの比較です。好みによる選択バイアス、現在の評価を使うこと、少数の料理に偏ることに注意してください。</p>
  </>}
  <p className="muted">過去データを使った参考検証で、将来の評価を保証しません。保存・設定変更・自動採用は行いません。食費・調理時間・栄養・食品廃棄の改善効果はこの検証の対象外です。</p>
 </details>
}
