# Where's My Money

GitHub Pages + Supabase 的記帳網頁。筆電、手機同步，沒網路也能記（連上網自動補傳）。

## 檔案
- `index.html`：畫面
- `app.js`：主程式（登入、記帳、同步）
- `config.js`：填 Supabase 網址和金鑰
- `schema.sql`：資料庫設定（資料表 + RLS）
- `sw.js` / `manifest.webmanifest` / `icon.svg`：讓手機可以「加到主畫面」、離線開啟

## 先試用
`config.js` 空著 = 試用模式，資料只存在本機。可以先上傳到 GitHub Pages 看看畫面。

## 設定步驟

1. **建立 Supabase 專案**
   supabase.com → 註冊 → New project（Region 選 Tokyo）

2. **建資料表**
   左邊 SQL Editor → 貼上 `schema.sql` 全部 → Run

3. **建立自己的帳號**
   Authentication → Users → Add user → Create new user
   填 Email、密碼，勾選 Auto Confirm User

4. **關閉註冊**（別人就不能自己註冊）
   Authentication → Sign In / Providers → 關掉「Allow new users to sign up」

5. **填 config.js**
   Project Settings → API（或 API Keys）
   - Project URL → `SUPABASE_URL`
   - anon / publishable key → `SUPABASE_ANON_KEY`
   ⚠ 不要填 service_role / secret key

6. **上傳到 GitHub**
   新 repo（例：wheres-my-money）→ 上傳全部檔案 → Settings → Pages → Branch: main → Save
   網址：`https://zx1004156.github.io/wheres-my-money/`

7. **手機加到主畫面**
   用手機瀏覽器打開網址 → 選單 →「加到主畫面」

## 幣別
目前只開日圓。要加台幣：`app.js` 的 `ENABLED_CURRENCIES` 改成 `['JPY', 'TWD']`，
新增表單和月份旁邊就會出現幣別選單，統計依幣別分開算。

## 注意
- Supabase 免費專案 **7 天沒使用會暫停**，到後台按 Restore 即可（資料不會不見）
- 修改程式後如果手機沒更新：把 `sw.js` 裡的 `wmm-v1` 改成 `wmm-v2`
