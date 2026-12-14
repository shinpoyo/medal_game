# サイトに届ける鍵を登録して、はじめて公開した（2026-12-15）

## 依頼

「先にマージしてしまったけど、KEYはあなたが登録して」

## やったこと

- PR #1 はマージ済みだった。ただ鍵がなかったので、main に入ったときの自動の処理は「テストと書き出し」だけで終わっていた
- ほかのゲームが使う鍵（サイトの Deploy key「game-delivery」）は、秘密のほうがこのパソコンになかった。GitHub に登録した秘密の値は、あとから読み出せない
- そこで medal_game 専用の鍵（ed25519）を新しく作った
  - 公開のほう：サイトのリポジトリ（shinpoyo/shinpoyo.github.io）の Deploy key に「medal_game-delivery」として登録した。書き込みもできる
  - 秘密のほう：このリポジトリの秘密の値 `SITE_DEPLOY_KEY` に登録した
  - 手元に作った鍵のファイルは消した。中身は画面にも出していない
- 「Deliver to site」を main で手で動かした。サイトに `medal_game/` がコミットされた
  - サイト側のコミット：bbdfe9d「ゲームを公開する（自動）：medal_game ← shinpoyo/medal_game@afef58f」

## 確かめたこと

- 自動の処理（Deliver to site）：次の3つがすべて成功した
  - 「サイトを取ってくる（鍵あり）」
  - 「テストして書き出す」
  - 「変わっていたらサイトにコミット」
- サイト側：GitHub Pages の公開と「Check published games」が成功した。本番を 390px と 1280px で開き、エラーなし
- 自分でも https://shinpoyo.com/medal_game/ を Playwright で開いた（スマホ 390px・PC 1280px）。次のことを確かめた
  - 物理が Web Worker で動く
  - 台の上にメダルがある
  - 発射できる
  - サービスワーカーが読める
  - コンソールのエラーや、読めないファイルがない

## できなかったこと・残り

- サイトの作品一覧（`_data/site.json`）と紹介ページ（`_src/NN-medal_game.html`）には、まだ載せていない。頼まれていないので、サイトのリポジトリのファイルは触っていない。今は URL を知っている人だけが遊べる
- 実機のスマホで、重さと音を確かめていない
- サイトの手順（`.claude/skills/add-game`）には「ほかのゲームと同じ秘密鍵を登録する」とある。medal_game だけは別の鍵になっている
- 届けるのを止めたいとき：サイトのリポジトリの Settings → Deploy keys で「medal_game-delivery」を消す
