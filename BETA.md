# 2人で使うMealLife共有ベータ

Firebase未設定のビルドでは従来どおりこの端末だけで利用できます。共有に使うGoogleアカウント、省略不可の公開設定、配信先は管理者が用意します。

## 初回のプロジェクト設定

1. Firebase Consoleで **MealLife専用の新規プロジェクト**を作成します。料金プランを **Spark** にしたまま、既定のHostingサイトとCloud Firestoreの標準エディションを使います。Firestoreのリージョンは利用者が選び、本番環境の初期ルールを選択します。
2. **Authentication → Sign-in method** で **Google** を有効にし、プロジェクトの公開サポートメールを選びます。**Authentication → Settings → Authorized domains** で `<project-id>.firebaseapp.com` が認証済みドメインにあることを確認します。
3. **プロジェクトの設定 → マイアプリ** でWebアプリを登録します。`.env.example` を `.env.local` にコピーし、Webアプリ設定の `apiKey`、`projectId`、`appId` を対応する欄に記入します。`VITE_FIREBASE_AUTH_DOMAIN` は **`<project-id>.firebaseapp.com`**、`VITE_FIREBASE_HOUSEHOLD_ID` は例えば `meal-life-beta` とします。サービスアカウント鍵の作成は不要です。
4. 次を実行します。Googleログインにはプロジェクトのデプロイ権限がある自分のアカウントを使います。

```sh
npm ci
npm run test:firebase
npm run build:hosting
npx firebase login
npx firebase deploy --only firestore:rules,firestore:indexes,hosting --project <project-id>
```

利用URLは **`https://<project-id>.firebaseapp.com`** です。認証のリダイレクトと配信先を同じホストにしてください。

## 2人の利用を承認する

1. それぞれのiPhoneで上記のHTTPS URLをSafariで開き、**Googleでログイン** を選びます。ログイン画面が開かない場合は **画面を切り替えてログイン** を選びます。初回は画面に表示される自分のUIDを管理者へ伝えます。
2. 管理者はFirebase ConsoleのFirestoreで、コレクション `households` に `VITE_FIREBASE_HOUSEHOLD_ID` と同じIDのドキュメントを作成します。文字列型の `ownerUid` にデータを準備する1人目、`partnerUid` に2人目のUIDを設定します。2つのUIDは異なる必要があります。子コレクションはアプリが必要に応じて作ります。
3. 2人の画面で **参加状況を再確認** を押します。1人目が空の世帯を作るか、ローカルデータをコピーします。2人が表示名と共有する食事制約をそれぞれ確認すると利用できます。
4. 2台で献立変更、購入、調理登録、同時に編集した場合の表示、ログアウトを確認します。Safariの共有メニューから **ホーム画面に追加** を選び、追加後のアプリでもログイン・購入・再読込を確認します。

## ローカルデータの移行とバックアップ

- 先に既存アプリの **設定 → JSONを書き出す** を使い、iPhoneの「ファイル」などに保存します。Hostingでは1人目が **JSONから共有データを作成** を選び、件数を確認してから確定します。同じアドレスで保存したデータは **ローカルデータをコピー** からも移せます。コピーは2人世帯の初期作成時に一度だけ実行でき、既存データを上書きしません。
- コピー対象は献立・在庫・購入・設定などの共有データと、移行したログイン本人の栄養目標・食事記録です。2人目の食事制約は本人が入力し直します。参照URLと写真、2人目の個人記録が必要な場合は元のローカルバックアップを保持してください。
- 共有状態を書き出したJSONには世帯データと書き出した本人の情報が含まれます。それぞれが別々に保存します。既存の共有世帯に対する上書き復元はベータでは提供していません。
- 共有編集中に通信が切れた場合は、画面に残る確定データを閲覧できます。編集中の操作はエラーになり、再接続時に自動送信しません。再接続後、最新データを確認して操作します。共有の個人情報をディスクにキャッシュしないため、切断中にページを閉じたり再読込した場合はオンライン接続が必要です。ログアウトで画面の共有データを破棄します。

## 無料枠と運用

2026-11-28に公式資料を確認。Cloud Firestoreの無料枠はプロジェクトの無料対象データベースで1 GiB、1日5万読み取り・2万書き込み・2万削除。Hostingは10 GBの保存と月10 GBの転送が無料対象です。Googleログインを使い、電話認証・Functions・Cloud Storage・有料AIは必須にしません。使用量はコンソールで確認し、制限に達したら共有操作を止めて復旧を待つかローカル版を使います。 [Firebase料金](https://firebase.google.com/pricing) [Firestore割り当て](https://firebase.google.com/docs/firestore/quotas) [Hostingの使用量](https://firebase.google.com/docs/hosting/usage-quotas-pricing)

容量上限に近づいた場合は各自のJSONを保存し、管理者と運用を確認してください。本人の確認なしに世帯データやメンバーUIDを削除・置換しないでください。 [Googleログイン](https://firebase.google.com/docs/auth/web/google-signin) [リダイレクト認証の構成](https://firebase.google.com/docs/auth/web/redirect-best-practices)

調理後に在庫の使用量を確認し、誤りがあれば確定前に取り消します。世帯の **調理を確定** の後、各自が自分の食事を記録できます。食事記録の有無で共有データは更新されません。

## ローカルの検証

Node.js 24、Java 21、Playwright WebKitを使用。npm run test:firebase はRulesとオンライン・オフラインの取引を、npm run test:beta はHosting・認証・Firestoreのエミュレーター上で2セッションの利用を検証します。実在のGoogleアカウントとiPhoneホーム画面からの動作は公開先で確認します。
