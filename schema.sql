-- Kakeibo 記帳本：Supabase 資料庫設定
-- 用法：Supabase 後台 → SQL Editor → 貼上全部 → Run

create table if not exists public.transactions (
  id          uuid primary key,                         -- 由前端產生（離線也能新增）
  user_id     uuid not null default auth.uid()
              references auth.users(id) on delete cascade,
  type        text not null check (type in ('expense', 'income')),
  amount      integer not null check (amount > 0),      -- 日圓，整數
  category    text not null,
  note        text,
  date        date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists transactions_user_date_idx
  on public.transactions (user_id, date);

-- ===== RLS：每個人只能讀寫自己的資料 =====
alter table public.transactions enable row level security;

drop policy if exists "select own" on public.transactions;
drop policy if exists "insert own" on public.transactions;
drop policy if exists "update own" on public.transactions;
drop policy if exists "delete own" on public.transactions;

create policy "select own" on public.transactions
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "insert own" on public.transactions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "update own" on public.transactions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "delete own" on public.transactions
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ===== 即時同步（筆電／手機互相即時更新）=====
do $$
begin
  alter publication supabase_realtime add table public.transactions;
exception when duplicate_object then null;
end $$;

-- ===== 練習用 SQL：每月各分類支出 =====
-- select to_char(date, 'YYYY-MM') as month, category, sum(amount) as total
-- from public.transactions
-- where type = 'expense'
-- group by 1, 2
-- order by 1 desc, 3 desc;
