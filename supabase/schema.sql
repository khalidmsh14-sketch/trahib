-- جدول الطلبات لكاشير تراحيب
-- شغّل هذا الملف مرة وحدة في Supabase: SQL Editor > New query > الصق > Run

create table if not exists public.orders (
  id          text primary key,          -- رقم الفاتورة مثل T20261217-0001
  device      text not null,             -- معرّف جهاز الكاشير
  day         date not null,             -- يوم العمل
  ts          timestamptz not null,      -- وقت الطلب
  order_no    int,                       -- رقم الطلب للعميل
  type        text,                      -- محلي / سفري / سيارة / توصيل
  cashier     text,
  driver      text,
  method      text,                      -- طريقة الدفع
  total       numeric(10,2) not null,
  vat         numeric(10,2),
  data        jsonb not null,            -- الطلب كامل كما هو في الجهاز
  synced_at   timestamptz not null default now()
);

create index if not exists orders_day_idx on public.orders (day);

-- الحماية: الكاشير يقدر يضيف ويحدّث الطلبات فقط، وما يقدر يقرأ أو يحذف
alter table public.orders enable row level security;

drop policy if exists "pos insert" on public.orders;
create policy "pos insert" on public.orders
  for insert to anon with check (true);

drop policy if exists "pos update" on public.orders;
create policy "pos update" on public.orders
  for update to anon using (true) with check (true);
