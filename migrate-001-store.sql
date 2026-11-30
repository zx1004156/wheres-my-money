-- 新增「店家／來源」欄位（已經建好資料表的人執行這段就好）
alter table public.transactions add column if not exists store text;
