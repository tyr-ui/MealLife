import { capacityLevel, type CapacityRow, type storageCapacity } from '../data/storageCapacity'

const fmt=(row:CapacityRow,value:number)=>row.unit==='bytes'?value.toLocaleString('ja-JP')+' B':value.toLocaleString('ja-JP')+'件'
const labels={ok:'余裕あり',warning:'80%以上',critical:'95%以上',limit:'上限に到達'}
export function StorageCapacity({report,shared}:{report:ReturnType<typeof storageCapacity>;shared:boolean}){
 return <details>
  <summary>保存容量と記録件数を確認{report.alerts.length?'（要確認 '+report.alerts.length+'項目）':''}</summary>
  <p>アプリの保存上限に対する現在の使用量です。80%で注意、95%で早めの対応を表示します。</p>
  {report.cloudIssue&&<p className="notice error">共有JSONの見積もりができませんでした。調理記録の確定状態を確認してください。</p>}
  {report.alerts.length>0&&<p className="notice">上限に近い項目があります。各自のJSONを保存し、今後の運用を確認してください。記録は自動削除しません。</p>}
  <ul className="clean-list">{report.rows.map(row=><li className="capacity-row" key={row.key}>
   <strong>{row.label}</strong>
   <progress aria-label={row.label+'の使用量'} value={Math.min(row.used,row.limit)} max={row.limit}/>
   <p>{fmt(row,row.used)} / {fmt(row,row.limit)}（{(row.used/row.limit*100).toFixed(1)}%） ／ {labels[capacityLevel(row)]}</p>
  </li>)}</ul>
  {shared?<p className="muted">共有JSONは現在のデータを保存形式に変換したUTF-8バイト数の見積もりです。相手の個人情報は集計しません。Firestore全体の使用量・通信量・課金状況ではありません。実際の利用量はFirebaseコンソールで確認してください。<a href="https://firebase.google.com/docs/firestore/quotas?hl=ja" target="_blank" rel="noreferrer">公式の上限</a></p>:<p className="muted">JSONの読込上限はブラウザの保存可能容量とは異なります。端末の空き容量は別途確認してください。</p>}
  <p className="muted">書き出しは空白を省いたJSONです。読込上限を超えた場合もデータ保全のため書き出せますが、現行の読込機能では復元できません。共有世帯の上書き復元は未対応です。</p>
 </details>
}
