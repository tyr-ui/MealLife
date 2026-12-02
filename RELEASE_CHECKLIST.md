# 3アプリの公開・受入確認（2026-12-02）
 
## 確認済みコードと検証証跡
以下はPRの検証済みheadと統合コミット。Hosting配信の証明ではない。
 
| アプリ | 統合PR | main統合コミット | 成功CI |
| --- | --- | --- | --- |
| MealLife | [#107](https://github.com/tyr-ui/MealLife/pull/107) | `c18ba2037d5a73886a090fa486c6ac1e51c2d7f0` | [46812258956](https://github.com/tyr-ui/MealLife/actions/runs/46812258956) |
| 新生活ノート | [#10](https://github.com/tyr-ui/newlife-app/pull/10) | `b6f5a6e8b6c45c5a9a9799177bffceb300ff4356` | [46774381454](https://github.com/tyr-ui/newlife-app/actions/runs/46774381454) |
| ふたりの家計簿 | [#14](https://github.com/tyr-ui/futari-kakeibo/pull/14) | `7bfcc0d199e2952cde614cf06d18c04b64a6a45b` | [46779934440](https://github.com/tyr-ui/futari-kakeibo/actions/runs/46779934440) |
 
各PRの成功をGitHubで確認。コネクターはPR起点のCIのみ返すため、main push CIは未確認。公開時には最新mainと成功CIを再確認する。これ以降のPRがある場合は表を上書きしないまま最新扱いしない。
 
## 公開の順序（依存関係なし）
3アプリは独立。既存の公開URL・世帯・メンバー登録を維持し、初期設定を繰り返さない。管理者がSpark・既存Rules差分・使用量を確認してから既存の公開手順を使う。
 
| アプリ | 既存公開先 | 認証付き手順 |
| --- | --- | --- |
| MealLife | https://meallife.firebaseapp.com | [BETA.md](BETA.md) |
| 新生活ノート | https://shinseikatsu-a8922.web.app | [DEPLOYMENT.md](https://github.com/tyr-ui/newlife-app/blob/main/DEPLOYMENT.md) |
| ふたりの家計簿 | https://futarikakeibo-f281b.web.app | [DEPLOYMENT.md](https://github.com/tyr-ui/futari-kakeibo/blob/main/DEPLOYMENT.md) |
 
既にWIFが正常なら各リポジトリの **Actions → Firebase production (manual)** をmainで開き、まずdeploy=false。認証・対象確認に成功してからdeploy=true。認証できなければ管理者の既存認証済みCLIを使用する。WIFを新設する必要はない。チェックモードは実際のSpark契約・既存Rules差分・実データ・端末動作の保証ではない。現行公開SHA・WIF接続・本番使用量は未確認。GitHub接続のみではFirebaseへの公開操作は実行できない。
 
## 最小の2台受入（すべて架空データまたは既存データの非破壊閲覧）
1. 各アプリで既存のGoogle認証・ホーム画面起動・ログアウト、共有範囲、未承認アカウント拒否を確認。既存UIDを作り直さない。機内モードでの保存拒否、再接続を確認。
2. MealLife: 週間献立→買い物→調理確定→各自の食事確認。相手の個人記録が読めないこと、共有内容の反映、JSON保存、保存容量の確認。通常の本番では分割保存/履歴繰越の試験画面が表示されないこと。
3. 新生活ノート: 品目追加/編集、購入・受取、家事の完了履歴・補充状態、JSON保存、2台反映を確認。
4. 家計簿: 共通/個人/明示共有の切替、同額候補・費目修正・月/年集計、画像OCRと端末内候補確認、CSV出力。MealLifeと新生活ノートの連携データを貼付・確認し、既存通知がある場合は新規取引と重複しないよう確認してから保存。GAS取込は実メールで送信元・カード識別・二重取込防止を別途確認する。
5. 2人のバックアップは別々に保管し、他人へ送らない。架空の試験明細は除外、ノートは通常の復元可能な操作で片付ける。Firebase本番文書の直接削除はしない。1週間後に使用量を確認し、定期運用へ移行。
 
## 残課題・禁止事項
- MealLifeの長期保存は試験環境のみ。#107までの繰越提案・復元・照合・取消・索引取得を検証したが、実機の一連の繰越UI、実容量削減、実利用者の復元、試験用Rulesの本番適用は未達。本番の日常機能は従来方式の上限を持つ。保存容量警告を確認し、80%でバックアップ・移行計画を検討。無人保守停止・自動削除は採用しない。
- 新生活ノート: 実機・配信バージョン未確認。
- 家計簿: 実機・配信バージョン・GAS実通知取込未確認。現在の個人明細は全期間を必要時に読む。全期間CSVも明示的に全件取得する。lockfile未登録で依存解決の完全再現性は未達。
- 3アプリとも無料枠での実測は未確認。課金・認証・権限・本番Rules・実データの変更、追加の自動実行はこの作業では行わない。
- 次の作業は本番Rules隔離試験と公開先ガードのCI確認。その後は既存公開手段による本番配信・2台受入を優先。新しい試験機能を増やし続けない。
