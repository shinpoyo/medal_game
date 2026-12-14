# CLAUDE.md（ほしくずプッシャー）

## このリポジトリ
- スマホで遊べる3Dメダルプッシャー「ほしくずプッシャー（STARDUST PUSHER）」
- 決めたこと（遊び方・数字・つくり）は `docs/spec.md`
- ゲームの id は `medal_game`。公開先は https://shinpoyo.com/medal_game/

## つくり
- Vite + TypeScript。3D は three.js と postprocessing、物理は Rapier（WebAssembly）を Web Worker で動かす
- 画像・音のファイルは使わない（模様は canvas、音は Web Audio でその場で作る）
- `npm run dev`：手元で開く（同じ Wi-Fi のスマホからも開ける）
- `npm test`：`node --test "tests/*.test.ts"`（Node で TypeScript をそのまま動かす）
- `npm run build`：型チェック → `dist/` に書き出し
- `npm run sim`：物理とゲーム進行を早回しして、戻り率などを測る。バランスの数字（`src/core/balance.ts`）を変えたら回す
- `npm run shots`：Playwright でスマホ（390px）と PC（1280px）のスクリーンショットを撮り、コンソールのエラーも集める
- Node でそのまま動かすため、TypeScript は「消すだけで JS になる書き方」にする（enum・namespace・コンストラクタ引数のプロパティは使わない。import には `.ts` を付ける）
- URL に `?debug` を付けると、コンソールから `__medal.spin('fever')` などで演出を出せる

## 公開
- ゲームの元のコード・変更の履歴・作業履歴は、このリポジトリに置く。サイトのリポジトリ（`shinpoyo/shinpoyo.github.io`）には、書き出したファイルだけが置かれる
- `main` に入ると `.github/workflows/deliver.yml` が、テスト → 書き出し → サイトの `medal_game/` にコミット、まで自動で行い、https://shinpoyo.com/medal_game/ に公開される（中身はサイト側の `deliver-game.yml`）。サイト側を手で直す必要はない
- 書き出し方は直下の `game.json`（install・test・build・output）。`npm run build` で `dist/` に書き出したものを、そのまま置く
- プルリクエストでも同じワークフローがテストと書き出しを確かめる（サイトには届けない）
- 手元での確かめ方：サイトのリポジトリを横に置き、`python3 ../shinpoyo.github.io/_tools/deliver_game.py . --test --no-place`
- サイトに届けるには、このリポジトリの秘密の値 `SITE_DEPLOY_KEY`（サイトに書き込める鍵）が要る。ないときは、テストと書き出しだけして終わる
- 既定のブランチは `main`。プルリクエストの向き先も `main` にする

## shinpoyo の作品づくりの決まり（全リポジトリ共通）

この節は shinpoyo の全リポジトリで同じ内容にしている。直すときは全部そろえる。

### 書き方
- 報告・コミットメッセージ・プルリクエスト・作業履歴は、すべてやさしい日本語で書く
- 依頼者（shinji）がスマホで読むことが多い。結論を先に、短く書く

### 作業履歴（1件1ファイル）
- 作業ごとに `docs/worklog/YYYY-MM-DD-内容.md` を1つ作る（例：`docs/worklog/2026-12-11-jail-fix.md`）。同じ日の別作業は別ファイル
- 中身は次の見出しで書く：`## 依頼`（言われたことを本人の言葉で）／`## やったこと`／`## 確かめたこと`／`## できなかったこと・残り`
- 古い `docs/worklog.md` は過去の記録として残す。新しい記録は書き足さない（並行作業で同じファイルを直すと、マージのたびに衝突するため）

### ブランチと公開
- `main` が公開されるブランチ。作業はブランチを切って、プルリクエストで `main` に入れる
- マージは shinji が判断する。頼まれない限り自分でマージしない
- 新しいリポジトリは、最初に `main` を作ってから作業ブランチを切る（クラウドの作業では最初のブランチが既定のブランチになってしまうため）

### 確かめ方
- テストがあれば必ず通す
- 画面は Playwright で、スマホ（幅 390px）と PC（幅 1280px）の両方を開いて確かめる。ブラウザのコンソールにエラーが出ていないかも見る
- 確かめられなかったことは、報告と作業履歴に「できなかったこと」として書く

### クラウドの作業環境でできないこと
- リポジトリの設定（GitHub Pages を有効にする、既定のブランチを変える など）は変えられない。必要なときは、shinji にやってもらう手順を一度だけ、画面の名前つきで書く
- shinpoyo.com には接続できない。公開後の確認はできないので、確認してほしい点を報告に書く

### セーブデータ
- 新しく作るゲームの localStorage のキーは、ゲームの id で始める（例：`swipedeck.best`）
- すでに公開しているゲームのキー名は変えない（遊んだ記録が消えるため）

### 名前・遊び方を変えたとき
- サイト側（`shinpoyo/shinpoyo.github.io`）の紹介も直す：`_data/site.json` の作品情報と、`_src/NN-<id>.html` の紹介ページ
- サイト側では `python3 _tools/build.py` で書き出し直し、書き出された HTML も一緒にコミットする。sitemap の日付は git の履歴から取るので、浅いクローン（`--depth 1`）では実行しない
