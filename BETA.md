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

## GitHub Actionsからの本番公開

`main` のpushで既存CIが成功すると、同じコミットから本番をビルドして `meallife` のFirestore Rules・インデックス・Hostingへ配信します。PRではテストのみ実行します。公開ジョブは直列に実行し、開始時点で古くなったコミットをスキップします。公開後は配信先のHTMLをビルド結果と照合します。

初期設定は管理者が一度行います。Google Cloud CLI、Bash、jqのある管理者環境で `bash scripts/setup-deploy-identity.sh` を実行します。Cloud Billingの読み取りAPIが無効で確認に失敗した場合は、`meallife` で `cloudbilling.googleapis.com` を有効にしてから再実行します。請求先のリンクがある場合は停止します。

出力のプロジェクト番号を、このリポジトリのActions変数 `MEALLIFE_PROJECT_NUMBER` に登録します。GitHub CLIにリポジトリの管理権限がある環境では、`gcloud projects describe meallife --format='value(projectNumber)' | gh variable set MEALLIFE_PROJECT_NUMBER --repo tyr-ui/MealLife` で転記できます。これは公開識別子です。デプロイ用アカウントはリポジトリ・所有者の数値ID、mainのpush、対象ワークフローが一致する場合に限り短時間利用できます。JSON秘密鍵の作成は不要です。

非公開リポジトリのActionsにはGitHubアカウントの無料枠を使用します。超過分の支払いが有効なアカウントでは、MealLifeに適用されるActionsの支出予算を0ドル、到達時に使用を停止する設定にします。[GitHubの予算と停止設定](https://docs.github.com/en/billing/how-tos/set-up-budgets)
