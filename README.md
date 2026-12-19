# Speed Button for YouTube

YouTubeの操作バー（字幕ボタンの左）に、よく使う再生速度のボタンを並べるChrome拡張機能。ワンクリックで速度が変わる。

## ファイル

| ファイル | 役割 |
|---|---|
| `shared.js` | 初期設定・設定の正規化・ラベル表記（content と options の共通） |
| `content.js` / `content.css` | プレイヤーへのボタン挿入と速度の適用 |
| `options.html` / `.js` / `.css` | 設定画面。変更は即保存・即反映 |
| `theme.js` | 設定画面のテーマを描画前に当てる（ちらつき防止） |
| `background.js` | ツールバーのアイコンで設定画面を開く |
| `images/preview.jpg` | 設定画面の見本の背景。Peter Lewis「Foggy island」（Wikimedia Commons、CC0・表記不要）を幅1040pxに縮小 |
| `_locales/` | 日本語・英語（既定は英語） |

## 設定

| キー | 保存先 | 中身 |
|---|---|---|
| `speeds` | sync | 登録した速度（初期値 1.0・1.5・2.0・2.5x の4つ。2.5xはバーに出さない）。この並び順でバー・メニューに出る。並び順は `order` に従う |
| `order` | sync | 並び順。asc（昇順、初期値）／desc（降順）／custom（つまみで並べた順）。見出しの⇅で選ぶ。つまみで動かすと custom になる |
| `customOrder` | sync | 最後に自分で並べた順。昇順・降順にしても、カスタムに戻せるよう残す |
| `pinned` | sync | バーに直接並べる速度。残りは「⌃」メニュー |
| `persist` | sync | true＝前回の速度で始める（初期値）／false＝新しい動画は1.0x |
| `theme` | sync | 設定画面の見た目。system（OSに合わせる、初期値）／light／dark。`theme.js` が描画前に当てる |
| `lang` | sync | 表示言語。auto（Chromeの言語、初期値）／ja／en。設定画面だけに効く（プレイヤーのボタンは数字なので言語に依存しない。読み上げ用ラベルはChromeの言語のまま） |
| `lastRate` | local | 前回の速度（persist のときだけ使う） |

## 安定性のために決めたこと

- **選んだ速度を正本にする**。YouTubeは動画・広告の切り替えのたびに、ratechange を出さずに速度を1.0へ戻す。`loadedmetadata`・`canplay`・`playing` のたびに選んだ速度を当て直す
- 読み込み直後1.5秒の速度変更はYouTube側の上書きとみなして戻す。それ以外の変更（純正メニュー・`Shift+>`）はユーザー操作として採用する
- 広告（`.ad-showing`）とライブ配信（`.ytp-live`）では速度に触らない。終わったら当て直す
- プレイヤーは `#movie_player` に限定（ホームのホバー再生などを拾わない）
- ボタンを押してもフォーカスを奪わない（スペースキーの再生/停止を壊さない）
- メニューは操作バー（`.ytp-chrome-bottom`）の中に置く。全画面でも表示され、上にマウスがある間はバーが隠れない。バーが隠れたら閉じる
- ボタンが入りきらないとき（左の再生・時間表示が押しつぶされるとき）は、現在の速度を示すボタン1つにまとめる。実際に置いて測る
- 拡張機能の更新後に残った古いスクリプトは `chrome.runtime.id` で検知して storage を触らない

## 開発

```bash
open chrome://extensions
```

デベロッパーモードで「パッケージ化されていない拡張機能を読み込む」→ このフォルダ。コードを変えたら再読み込みし、YouTubeのタブも再読み込みする。
