# Where's My Money

PCとスマホの両方で使える家計簿Webアプリです。
ログインすると端末間でデータが同期され、オフラインでも記録できます（オンラインに戻ると自動で送信）。

🔗 **https://zx1004156.github.io/wheres-my-money/**

![画面イメージ](docs/screenshot.png)

## 主な機能
- 支出・収入の記録（カテゴリ、店名、メモ、日付）
- 月ごとの集計
- ログイン機能、PC・スマホ間のデータ同期
- オフライン対応（PWA：スマホのホーム画面に追加可能）
- 多通貨対応の設計（記録ごとに通貨を保存、通貨別に集計）

## 使用技術
| 区分 | 技術 |
|---|---|
| フロントエンド | HTML / CSS / JavaScript |
| バックエンド・DB | Supabase（PostgreSQL、認証） |
| セキュリティ | Row Level Security（各ユーザーは自分のデータのみ読み書き可能） |
| オフライン対応 | Service Worker、Web App Manifest |
| 公開 | GitHub Pages |
| 開発 | 生成AI（Claude）を活用 |

## 設計のポイント
- **オフラインでも追加できるよう、IDはフロント側でUUIDを生成**
- **通貨はISOコード（JPY / TWD / USD など）で保存**。現在は日本円のみ有効ですが、`app.js` の `ENABLED_CURRENCIES` に追加するだけで多通貨に切り替えられます
- 金額は小数2桁まで保存可能（米ドル等にも対応）

## ファイル構成
| ファイル | 内容 |
|---|---|
| `index.html` | 画面 |
| `app.js` | メイン処理（ログイン・記録・同期） |
| `config.js` | Supabase の URL とキー |
| `schema.sql` | テーブル定義と RLS ポリシー |
| `sw.js` / `manifest.webmanifest` / `icon.svg` | PWA（ホーム画面追加・オフライン） |

## セットアップ
1. [Supabase](https://supabase.com) でプロジェクトを作成（リージョン：Tokyo）
2. SQL Editor で `schema.sql` を実行
3. Authentication → Users で自分のアカウントを作成し、新規登録を無効化
4. `config.js` に Project URL と anon（publishable）キーを設定
   ⚠ service_role / secret キーは絶対に設定しないこと
5. GitHub Pages で公開

※ `config.js` が空の場合はお試しモード（データはブラウザ内のみに保存）で動きます。

## 注意
- Supabase の無料プランは7日間使わないと一時停止します（管理画面で Restore すれば復旧、データは消えません）
- 更新がスマホに反映されない場合は、`sw.js` のキャッシュ名（`wmm-v1`）を変更してください
