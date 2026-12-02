# 2人で使うMealLife共有ベータ

Firebase未設定のビルドでは従来どおりこの端末だけで利用できます。共有に使うGoogleアカウント、省略不可の公開設定、配信先は管理者が用意します。

## iPhoneからの初回公開

1. Firebase Consoleで作成済みの **MealLife（`meallife`）** を開き、料金プランが **Spark** であることを確認します。Cloud Firestoreの既定のデータベース `(default)` がなければ **Standard** エディション、**本番環境モード** で作成し、リージョンを選びます。
2. **Authentication → ログイン方法** で **Google** を有効にし、プロジェクトのサポートメールを選びます。**Authentication → 設定 → 承認済みドメイン** で `meallife.firebaseapp.com` を確認します。Webアプリは登録済みです。 [Firebase Console](https://console.firebase.google.com/project/meallife/overview)
3. SafariでGitHubのMealLifeリポジトリの **main** を開き、**Code → Codespaces → Create codespace on main** を選びます。操作が表示されない場合はSafariでデスクトップ用Webサイトを表示します。GitHub Codespacesの無料枠内で利用し、作業が済んだらCodespaceを削除してください。 [MealLife](https://github.com/tyr-ui/MealLife) [Codespacesの開始手順](https://docs.github.com/en/codespaces/quickstart) [無料枠](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)
4. CodespacesのTerminalで以下を実行します。CLIが表示する認証URLをSafariの別タブで開き、`meallife` のデプロイ権限があるGoogleアカウントを選び、表示された認証コードをTerminalへ入力します。Node.jsが24系以外の場合は、最初にTerminalで `nvm install 24` を実行します。 [Firebase CLIの認証手順](https://firebase.google.com/docs/cli#sign-in-test-cli)

```sh
npm ci
npx --no-install firebase login --no-localhost
npm run deploy:beta -- --deploy
```

公開コマンドは登録済みWebアプリの設定を取得し、Firestore Rules・インデックスとHostingをデプロイします。Webアプリが複数あると表示されたら、Firebase Consoleの **プロジェクトの設定 → マイアプリ** にある対象のWebアプリIDを `--app-id` で渡します。設定確認だけ行う場合は `npm run deploy:beta -- --check` を使います。公開先は **`https://meallife.firebaseapp.com`**、世帯IDは **`meal-life-beta`** です。Google認証も同じホストを使用します。認証コードはTerminalで入力し、サービスアカウント鍵は作成不要です。 [公開先](https://meallife.firebaseapp.com)

Codespacesを使えない場合は、SafariでGitHubの **Code → Download ZIP** からmainをダウンロードし、Google Cloud Shellの **Upload** からZIPをアップロードします。例として `unzip MealLife-main.zip`、`cd MealLife-main` を実行し、手順4と同じコマンドを使います。 [Cloud Shellでファイルを扱う](https://docs.cloud.google.com/shell/docs/using-cloud-shell)

## 2人の利用を承認する

1. それぞれのiPhoneで上記のHTTPS URLをSafariで開き、**Googleでログイン** を選びます。ログイン画面が開かない場合は **画面を切り替えてログイン** を選びます。初回は画面に表示される自分のUIDを管理者へ伝えます。
2. 管理者はFirebase ConsoleのFirestoreで、コレクション `households` にドキュメント `meal-life-beta` を作成します。文字列型の `ownerUid` にデータを準備する1人目、`partnerUid` に2人目のUIDを設定します。2つのUIDは異なる必要があります。子コレクションはアプリが必要に応じて作ります。
3. 2人の画面で **参加状況を再確認** を押します。1人目が空の世帯を作るか、ローカルデータをコピーします。2人が表示名と共有する食事制約をそれぞれ確認すると利用できます。
4. 2台で献立変更、購入、調理登録、同時に編集した場合の表示、ログアウトを確認します。Safariの共有メニューから **ホーム画面に追加** を選び、追加後のアプリでもログイン・購入・再読込を確認します。

## ローカルデータの移行とバックアップ

- 先に既存アプリの **設定 → JSONを書き出す** を使い、iPhoneの「ファイル」などに保存します。Hostingでは1人目が **JSONから共有データを作成** を選び、件数を確認してから確定します。同じアドレスで保存したデータは **ローカルデータをコピー** からも移せます。コピーは2人世帯の初期作成時に一度だけ実行でき、既存データを上書きしません。
- コピー対象は献立・在庫・購入などの共有データと、移行したログイン本人の栄養目標・食事記録です。表示名と食事制約は2人それぞれが共有への同意時に入力し、曜日別の予定は利用開始後に設定します。参照URLと写真、2人目の個人記録が必要な場合は元のローカルバックアップを保持してください。
- 共有状態を書き出したJSONには世帯データと書き出した本人の情報が含まれます。それぞれが別々に保存します。既存の共有世帯に対する上書き復元はベータでは提供していません。
- 共有編集中に通信が切れた場合は、画面に残る確定データを閲覧できます。編集中の操作はエラーになり、再接続時に自動送信しません。再接続後、最新データを確認して操作します。共有の個人情報をディスクにキャッシュしないため、切断中にページを閉じたり再読込した場合はオンライン接続が必要です。ログアウトで画面の共有データを破棄します。

## 無料枠と運用

2026-11-28に公式資料を確認。Cloud Firestoreの無料枠はプロジェクトの無料対象データベースで1 GiB、1日5万読み取り・2万書き込み・2万削除。Hostingは10 GBの保存と月10 GBの転送が無料対象です。Googleログインを使い、電話認証・Functions・Cloud Storage・有料AIは必須にしません。使用量はコンソールで確認し、制限に達したら共有操作を止めて復旧を待つかローカル版を使います。 [Firebase料金](https://firebase.google.com/pricing) [Firestore割り当て](https://firebase.google.com/docs/firestore/quotas) [Hostingの使用量](https://firebase.google.com/docs/hosting/usage-quotas-pricing)

容量上限に近づいた場合は各自のJSONを保存し、管理者と運用を確認してください。本人の確認なしに世帯データやメンバーUIDを削除・置換しないでください。 [Googleログイン](https://firebase.google.com/docs/auth/web/google-signin) [リダイレクト認証の構成](https://firebase.google.com/docs/auth/web/redirect-best-practices)

調理後に在庫の使用量を確認し、誤りがあれば確定前に取り消します。世帯の **調理を確定** の後、各自が自分の食事を記録できます。食事記録の有無で共有データは更新されません。

## ローカルの検証

Node.js 24、Java 21、Playwright WebKitを使用。`npm run test:firebase` は本人と相手の設定の書き分け、第三者アクセス、競合、切断中の取引、移行を検証します。`npm run test:beta` はHosting・認証・Firestoreのエミュレーター上で2セッションの利用を検証します。実在のGoogleアカウントとiPhoneホーム画面からの動作は公開先で確認します。

### 保存容量の確認と長期運用

2026-12-01に[Firestoreの上限](https://firebase.google.com/docs/firestore/quotas?hl=ja)と[サイズ計算](https://firebase.google.com/docs/firestore/storage-size?hl=ja)を再確認。無料枠1 GiBとは別に、1文書は1 MiBまで。現行の世帯共通JSONは750,000バイト、メンバー別共有設定は各60,000バイト、本人用JSONは150,000バイトをクライアントで制限する。外食/補食・活動・体重等は各365件、個人の食事確認は3500件。設定→バックアップ→保存容量と記録件数を確認で使用量を表示し、80%・95%で注意。追加読込や個人情報の送信は行わない。相手の個人記録は表示しない。

上限が近い場合は両者が各自のJSONを保存し、管理者と確認する。コンパクトJSONへの変更は従来の読込形式と互換。8 MiBを超えるバックアップも保全目的で書き出せるが、現行アプリの読込上限外となる。既存共有世帯の上書き復元・自動削除・履歴の分割保存は未実装。長期対応には、参照関係と私有/共有の境界を維持する期間別文書への移行と復元検証が必要。無断でUIDやデータを削除しない。アプリ内の容量表示はFirestore全体の利用量ではない。

## 既存の公開先を更新する場合
初回の世帯・アカウント設定をやり直す必要はありません。公開スクリプトは `meallife` 専用です。3アプリの検証済みコミット、公開条件、最小の実機受入は [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) を参照してください。試験用の長期保存は本番で有効化しません。

## 継続公開の運用
- 既存の本番公開ワークフローを main から手動で起動し、通常 project_number は空欄でよい。優先順は明示入力、FIREBASE_PROJECT_NUMBER 変数、設定済みの非秘密プロジェクト番号。初期設定時や移行時のみ必要に応じて上書きする。
- deploy 未チェックは構成確認、チェックありは明示的な本番公開。既存CI成功を確認してから公開する。公開直前に main の現在SHAと実行SHAを比較し、一致しない場合は停止する（確認後にmainが進む競合を完全に排除する保証ではない）。
- Firebaseの既存WIFは main の deploy-firebase.yml かつ workflow_dispatch に限定。今回変更しない。完全自動公開は別途、利用者による認証条件変更の承認、成功したmain CIのSHA固定、権限/スキーマ/依存/ワークフロー変更時の手動承認、停止スイッチ、失敗通知・復旧手順が必要。未有効化。
- 本番の認証・データ・料金設定変更なし。手動公開経路は維持。ワークフローは本番で実行するまで認証・公開動作未検証。

## 自動 Hosting 公開（段階導入）
- 初期状態は無効（hosting-approved-base ブランチなし）。既存の手動公開用 WIF と公開ワークフローは変更しない。別のプール github-hosting-auto と専用サービスアカウントを使用し、Firebase Hosting 管理および CLI に必要な API メタデータ権限に限定。Firestore Rules、インデックス、実データ、認証設定、料金を操作する権限は付与しない。
- 管理者は3プロジェクト共通の newlife-app/scripts/setup-auto-hosting-wif.sh をレビュー後、Cloud Shellで一度実行。プロジェクト番号と課金無効・既存APIを事前確認し、異なる既存の認証条件・権限を上書きしない。既存手動公開の確認後に、レビュー済みmainのSHAから hosting-approved-base を作る。
- main への push で既存CIが成功したときだけ、承認基準コミットからの累積差分を検査する。初期の許可対象は既存の src/style.css の変更と既知のドキュメント変更のみ。JS/TS、認証、データ構造、Rules、依存関係、CI、公開設定、ファイル追加/削除等は手動公開。ドキュメントだけの変更は公開不要。npm lockfileが存在しない場合も停止。
- 公開されたFirebase Web設定のプロジェクト番号・ID等を検証し、静的Hosting設定だけを生成する。既存ヘッダーを維持し、CLIでは --only hosting のみ使用する。mainと承認基準SHAを公開直前に再確認し、手動公開と同一の排他グループを使用する。直前確認後の更新競合までは完全には排除できない。パス判定はコードの意味や安全性の証明ではなくmainへ入れる変更自体のレビューは必要。
- 一時停止は hosting-approved-base ブランチの削除（またはCIワークフローの自動公開ジョブを無効化）。認証失敗・CI失敗・未承認変更は手動公開へ。手動公開が成功したことを確認してから、承認基準をそのレビュー済みmain SHAへ更新する。復旧は既存手動公開経路またはFirebase Hostingのリリース履歴を利用。既存の承認基準を未公開の重要変更へ自動で進めない。
- 本番認証・初回自動公開・スマートフォン実機は未検証。自動公開が有効になるまで従来の手動操作を維持。

## レビュー済み機能変更のHosting限定公開
新生活ノートで実公開成功を確認した方式を展開。CSS限定公開を維持し、非CSS差分はレビュー済み `hosting-approved-release` とmainのGit treeが完全一致する場合だけ許可。基準の存在・祖先関係・lockfile・CI成功・公開直前のmain/基準/承認ref/tree再確認を必須とする。Rules/インデックス、本番設定・認証・依存変更は引き続き手動公開。既存のHosting専用WIFを利用しデータ・Rules・課金に書き込まない。CI成功・累積差分レビュー後に承認ref設定、公開成功ログ確認後のみ基準を更新する。tree一致はコードの安全性自体を証明しない。実機は別途確認。
