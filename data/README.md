# 食品成分とレシピの出典

- 文部科学省「日本食品標準成分表（八訂）増補2023年」第2章「表全体」の2026年3月27日更新ファイルから、食品番号で49品、可食部100 g当たりの成分12列と廃棄率を抽出。掲載ページの同日付正誤表を確認し、更新済みの本表を使用した。原本は同梱していない。 [掲載ページ](https://www.mext.go.jp/a_menu/syokuhinseibun/mext_00001.html) [第2章のExcel](https://www.mext.go.jp/content/20260327-mxt_kagsei-mext-000029402_02.xlsx) [正誤表](https://www.mext.go.jp/content/20260327-mxt_kagsei-mext-000029402_16.xlsx)
- 数値を抜粋し、JSONに変換した。文部科学省の利用規約では出典表示、加工の明示、第三者の権利等の確認が定められている。本リポジトリでは本表の数値と食品の識別情報を使用する。括弧付きの数値は推定、Trは微量で数値なし、ハイフン等は欠損とした。 [文部科学省ウェブサイト利用規約](https://www.mext.go.jp/b_menu/1351168.htm)
- 在庫とレシピは正味の可食部のgで入力する。販売単位は可食部換算の初期目安で、商品ごとの量、歩留まり、廃棄、期限は利用者が確認する。ごはんには炊飯済みの成分を使い、加熱する野菜は生の投入量による概算とする。調理損失や製品差は反映しない。
- 料理はMealLife独自の家庭向けレシピ。一般的な料理名・調理方法を用い、外部レシピサイトの文章や画像は転載していない。追加品の分量・加熱・出典はデータ上で確認した。実測による時間・味・仕上がりの試験は継続する。献立の栄養は分量から推定したもので、製品表示や個別の食事指示を優先。目標値の算定は未実装。 [日本人の食事摂取基準（2025年版）](https://www.mhlw.go.jp/stf/newpage_44138.html)
- 調理・保存の説明は厚生労働省の家庭の食中毒予防と農林水産省の弁当の案内を参照する。 [家庭でできる食中毒予防](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000126584.html) [お弁当づくりによる食中毒を予防するために](https://www.maff.go.jp/j/syouan/seisaku/foodpoisoning/lunchbox.html)

再抽出する場合はPython環境にopenpyxlを用意し、第2章のExcelをダウンロードして `python scripts/extract-foods.py workbook.xlsx > data/food-composition.json` を実行する。抽出はアプリの起動・ビルド時には不要。

追加レシピは `src/domain/householdRecipes.ts` に分類・正味g・手順・時間・器具を記録する。食材の成分番号は `src/domain/catalog.ts` で対応づける。調理履歴の計算を変えないよう、すでに配布した料理の分量を変更するときは別IDを使う。
