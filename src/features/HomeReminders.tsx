import { foods, mealLabels, type Meal } from '../domain/catalog'
import { formatDay } from '../domain/dates'
import { homeReminders } from '../domain/homeReminders'
import type { State } from '../domain/state'

export function HomeReminders({state,today,openPlan,openShopping,openStock}:{state:State;today:string;openPlan:(meal:Meal,target?:'recipe-instructions'|'meal-record'|'daily-plan')=>void;openShopping:(endingDate?:string)=>void;openStock:(target:'stock-expiry'|'stock-expiry-upcoming')=>void}){
 const {expired,expiring,shortages,mealsToCheck,mealsToPrepare,ending}=homeReminders(state,today)
 const due=expiring.filter(lot=>lot.expiry!.date===today)
 const later=expiring.filter(lot=>lot.expiry!.date>today)
 const urgent=[...expired,...due]
 const count=urgent.length+later.length+shortages.length+mealsToCheck.length+mealsToPrepare.length+ending.length
 return <section className="panel home-priorities" aria-label="今日の確認・準備">
  <h2>今日の確認・準備</h2>
  {!count&&<p>現在の登録情報に確認事項はありません。</p>}
  {urgent.length>0&&<section className="home-task urgent-task">
   <h3>今日までの表示期限 {urgent.length}件</h3>
   <ul>{urgent.slice(0,3).map(lot=><li key={lot.id}>{foods[lot.foodId].name}：{lot.expiry!.kind} {formatDay(lot.expiry!.date)}（{lot.expiry!.date<today?'経過':'今日'}）{lot.grams===null?' ／ 数量不明':''}</li>)}</ul>
   {urgent.length>3&&<p>ほか {urgent.length-3}件</p>}
   <p className="muted">期限だけでは安全性は判断できません。商品表示・保存状態を確認してください。</p>
   <button type="button" onClick={()=>openStock('stock-expiry')}>冷蔵庫で期限を確認</button>
  </section>}
  {shortages.length>0&&<section className="home-task">
   <h3>今日の不足食材 {shortages.length}品</h3>
   <ul>{shortages.slice(0,3).map(row=><li key={row.foodId}>{foods[row.foodId].name} {row.grams}g{row.unknown?'（数量不明の在庫あり・要確認）':''}</li>)}</ul>
   {shortages.length>3&&<p>ほか {shortages.length-3}品</p>}
   <p className="muted">確定した献立と補食予定の不足分です。</p>
   <button type="button" onClick={()=>openShopping()}>今日の不足食材を買い物で確認</button>
  </section>}
  {mealsToCheck.length>0&&<section className="home-task">
   <h3>今日の献立を確認</h3>
   <div className="button-row">{mealsToCheck.map(meal=><button type="button" key={meal} onClick={()=>openPlan(meal,'daily-plan')}>{mealLabels[meal]}の献立を確認</button>)}</div>
  </section>}
  {mealsToPrepare.length>0&&<section className="home-task">
   <h3>今日の調理準備</h3>
   <div className="button-row">{mealsToPrepare.map(meal=><button type="button" key={meal} onClick={()=>openPlan(meal,'recipe-instructions')}>{mealLabels[meal]}の材料・手順を確認</button>)}</div>
  </section>}
  {(later.length>0||ending.length>0)&&<details>
   <summary>数日先の確認（期限 {later.length}件・補食予定 {ending.length}件）</summary>
   {later.length>0&&<section>
    <h3>3日以内の表示期限</h3>
    <ul>{later.slice(0,5).map(lot=><li key={lot.id}>{foods[lot.foodId].name}：{lot.expiry!.kind} {formatDay(lot.expiry!.date)}{lot.grams===null?' ／ 数量不明':''}</li>)}</ul>
    {later.length>5&&<p>ほか {later.length-5}件</p>}
    <p className="muted">商品表示・保存状態を確認してください。</p>
    <button type="button" onClick={()=>openStock('stock-expiry-upcoming')}>冷蔵庫で今後の期限を確認</button>
   </section>}
   {ending.length>0&&<section>
    <h3>追加購入予定の確認</h3>
    <ul>{ending.slice(0,5).map(row=><li key={row.memberId+row.foodId}>{state.members.find(m=>m.id===row.memberId)?.name}：{foods[row.foodId].name}（現在の残り予定の最終日 {formatDay(row.date)}）</li>)}</ul>
    {ending.length>5&&<p>ほか {ending.length-5}件</p>}
    <p className="muted">7日以内に最終予定日を迎える食材です。最も早く終わる予定がある週を開きます。必要な場合は追加登録してください。</p>
    <button type="button" onClick={()=>openShopping(ending[0]?.date)}>補食予定を確認</button>
   </section>}
  </details>}
  <details><summary>確認事項の集計について</summary><p className="muted">登録情報に基づく表示です。未登録の食材や未確定予定は含みません。解凍や下ごしらえの所要時間は自動判定しません。端末へのプッシュ通知や自動保存は行いません。</p></details>
 </section>
}
