# GitHub Actions による鍵なし公開（初回設定）
対象: `meallife` / `tyr-ui/MealLife` のみ。別アプリ、家計簿、課金設定は変更しません。

1. PRの差分と既存CIを確認してmainにマージします（この時点では公開されません）。
2. Firebase ConsoleでSpark、Webアプリ1個、既定のFirestore、Google認証、承認済みドメインを確認します。既存の本番Rulesとインデックスに必要な差分がないか確認してください。CLI公開はRulesを置き換えます。
3. 管理者のGoogleアカウントでCloud Shellを開き、`scripts/setup-github-wif.sh` をダウンロード/アップロードして `bash setup-github-wif.sh` を実行。表示されたプロジェクトを確認し SETUP と入力。Google Cloudの認証や承認が必要な場合のみ本人操作。請求が有効または不明なら中止し、Blazeへ変更しないでください。IAM APIは無料ですが、実プロジェクトで設定可能かは未検証です。
4. 出力された数字をGitHub Actionsの repository variable `FIREBASE_PROJECT_NUMBER` として登録するか、Run workflow の project_number に入力します（秘密ではありません）。
5. Actions → Firebase production (manual) → Run workflow、main、deploy は未チェックで認証・構成確認。成功後、公開を明示的に了承した場合だけ deploy にチェックして再実行します。既存Rulesを上書きする点に注意。本人の確認なく本番データやアクセス権を削除しないでください。
6. BETA.md の2人のUID登録と実機確認を行います。

OIDCは対象リポジトリの数値ID、所有者数値ID、main、特定ワークフロー、手動起動に限定。サービスアカウントは専用、秘密鍵は発行しません。Hosting管理、Rules管理、インデックス管理、CLI用APIキー閲覧、DBメタデータ一覧のみ付与する設計です。Rules管理権限は間接的にデータアクセスを変更し得るため、mainの変更とマージを慎重に管理してください。自動起動は初回実機確認まで導入しません。権限不足時にOwner/Editorを付けて回避しないでください。
停止したい場合はGoogle Cloud IAMで当該プロバイダを無効化し、専用サービスアカウントへのWorkload Identity User付与を解除します。途中失敗時は設定済みリソースを確認してから再実行してください。既存の別設定を上書きしません。
公式: https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines / https://firebase.google.com/docs/cli / https://firebase.google.com/docs/projects/iam/roles-predefined-product
実環境IAM、実際の公開、SparkでのAPI有効化は未検証。既存CI以外の動作保証はしません。
