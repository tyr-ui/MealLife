import { foods, mealLabels, type Meal } from '../domain/catalog'
import { formatDay } from '../domain/dates'
import { homeReminders } from '../domain/homeReminders'
import { CalendarReminders } from './CalendarReminders'
import type { State } from '../domain/state'

export function HomeReminders({state,today,openPlan,openShopping,openStock}:{state:State;today:string;openPlan:(meal:Meal,target?:'recipe-instructions'|'meal-record')=>void;openShopping:()=>void;openStock:()=>void}){
 const {expired,expiring,shortages,mealsToCheck,mealsToPrepare,ending}=homeReminders(state,today)
 const lots=[...expired,...expiring]
 const count=lots.length+shortages.length+mealsToCheck.length+mealsToPrepare.length+ending.length
 return <section className="panel">
  <h2>今日の確認・準備</h2>
  <p className="muted">アプリを開いた時点の登録情報から表示します。端末へのプッシュ通知や自動保存は行いません。</p>
  {!count&&<p>現在の登録情報に確認事項はありません。</p>}
  {lots.length>0&&<section>
   <h3>表示期限の確認</h3>
   <p>経過 {expired.length}件 ／ 今日から3日以内 {expiring.length}件</p>
   <ul>{lots.slice(0,5).map(lot=><li key={lot.id}>{foods[lot.foodId].name}：{lot.expiry!.kind} {formatDay(lot.expiry!.date)}{lot.expiry!.date<today?'（経過）':lot.expiry!.date===today?'（今日）':''}{lot.grams===null?' ／ 数量不明':''}</li>)}</ul>
   {lots.length>5&&<p>ほか {lots.length-5}件</p>}
   <p className="muted">表示期限だけでは安全性は判断できません。商品表示・保存状態を確認してください。</p>
   <button type="button" onClick={openStock}>冷蔵庫で期限を確認</button>
  </section>}
  {shortages.length>0&&<section>
   <h3>今日の不足食材 {shortages.length}品</h3>
   <ul>{shortages.slice(0,5).map(row=><li key={row.foodId}>{foods[row.foodId].name} {row.grams}g{row.unknown?'（数量不明の在庫あり・要確認）':''}</li>)}</ul>
   {shortages.length>5&&<p>ほか {shortages.length-5}品</p>}
   <p className="muted">確定済みの未調理献立と追加購入予定の不足量です。未確定の予定や未登録の在庫は含みません。</p>
   <button type="button" onClick={openShopping}>今日の不足食材を買い物で確認</button>
  </section>}
  {mealsToCheck.length>0&&<section>
   <h3>今日の献立を確認</h3>
   <div className="button-row">{mealsToCheck.map(meal=><button type="button" key={meal} onClick={()=>openPlan(meal)}>{mealLabels[meal]}の献立を確認</button>)}</div>
  </section>}
  {mealsToPrepare.length>0&&<section>
   <h3>今日の調理準備</h3>
   <div className="button-row">{mealsToPrepare.map(meal=><button type="button" key={meal} onClick={()=>openPlan(meal,'recipe-instructions')}>{mealLabels[meal]}の材料・手順を確認</button>)}</div>
   <p className="muted">解凍・下ごしらえが必要か、レシピと実物を確認してください。所要時間は自動判定しません。</p>
  </section>}
  {ending.length>0&&<section>
   <h3>追加購入予定の確認</h3>
   <ul>{ending.slice(0,5).map(row=><li key={row.memberId+row.foodId}>{state.members.find(m=>m.id===row.memberId)?.name}：{foods[row.foodId].name}（現在の残り予定の最終日 {formatDay(row.date)}）</li>)}</ul>
   {ending.length>5&&<p>ほか {ending.length-5}件</p>}
   <p className="muted">7日以内に最終予定日を迎える食材です。必要な場合は買い物画面で追加登録してください。既に全量を食べた予定・取消済みの予定は表示しません。</p>
  </section>}
  <button type="button" onClick={openShopping}>買い物メモへ</button>
  <CalendarReminders today={today}/>
 </section>
}
