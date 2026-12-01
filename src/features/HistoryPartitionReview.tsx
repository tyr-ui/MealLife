import { useState } from 'react'
import { partitionSharedHistory } from '../data/historyPartition'
import { partitionPersonalHistory } from '../data/personalHistoryPartition'
import type { HouseholdMember } from '../data/sharedState'
import type { State } from '../domain/state'

type Report=ReturnType<typeof partitionSharedHistory>['report']
type PrivateReport=ReturnType<typeof partitionPersonalHistory>['report']
export function HistoryPartitionReview({state,today,me}:{state:State;today:string;me:HouseholdMember}){
 const [result,setResult]=useState<{source:State;today:string;report:Report;personal:PrivateReport}|null>(null)
 const [issue,setIssue]=useState('')
 const current=result?.source===state&&result.today===today?result:null
 const report=current?.report
 const personal=current?.personal
 function review(){
  setIssue('')
  try{setResult({source:state,today,report:partitionSharedHistory(state,today,me).report,personal:partitionPersonalHistory(state,today,me).report})}
  catch(error){setResult(null);setIssue(error instanceof Error?error.message:'試算できませんでした。')}
 }
 return <details>
  <summary>将来の履歴分割を試算</summary>
  <p>直近90日と未確定の調理、現在の在庫・関連記録・直近購入価格の参照元を残し、それ以前の対象履歴を年月別に分ける試算です。実データは変更しません。</p>
  <button type="button" onClick={review}>分割と復元を試算</button>
  {issue&&<p role="alert">{issue}</p>}
  {result&&!report&&<p>記録が変更されました。再試算してください。</p>}
  {report&&<>
   <p>対象の基準日：{report.cutoff}より前</p>
   <p>世帯共通JSON：{report.originalBytes.toLocaleString('ja-JP')} B → {report.activeBytes.toLocaleString('ja-JP')} B（試算上）</p>
   <p>分割候補：献立・調理 {report.archivedSlots}件、在庫・購入 {report.archivedLots}件</p>
   <p>年月 {report.months.length}か月、分割文書 {report.chunks}件、最大 {report.largestChunk.toLocaleString('ja-JP')} B</p>
   <p>全履歴を再結合し、元の共有データと一致することを確認しました。</p>
   {report.activeBytes>=report.limit&&<p className="notice">この方法だけでは共通JSONの上限を解消できません。</p>}
  </>}
  {personal&&<section>
   <h3>自分の個人履歴（本人のみ）</h3>
   <p>個人用JSON：{personal.originalBytes.toLocaleString('ja-JP')} B → {personal.activeBytes.toLocaleString('ja-JP')} B（試算上）</p>
   <p>分割候補：外食・補食 {personal.archivedExternal}件、活動 {personal.archivedActivity}件、体重 {personal.archivedWeights}件、食事確認 {personal.archivedEaten}件</p>
   <p>分割文書 {personal.chunks}件、最大 {personal.largestChunk.toLocaleString('ja-JP')} B</p>
   <p>本人の全記録と共有調理記録の再結合を確認しました。相手の個人履歴は対象外です。</p>
   {personal.activeBytes>=personal.limit&&<p className="notice">この方法だけでは個人JSONの上限を解消できません。</p>}
  </section>}
  <p className="muted">端末内での試算のみです。過去の集計や原価の参照、Firestoreの移行・復元は未対応です。365件等の現行上限は維持され、実際の保存容量は減りません。</p>
 </details>
}
