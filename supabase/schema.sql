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

-- الحماية: ما أحد يقدر يقرأ أو يعدّل الجدول مباشرة بالمفتاح العام
alter table public.orders enable row level security;

-- الكاشير يرسل الطلبات عن طريق هذه الدالة فقط (إضافة أو تحديث، بدون قراءة أو حذف)
create or replace function public.sync_orders(rows jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.orders (id, device, day, ts, order_no, type, cashier, driver, method, total, vat, data, synced_at)
  select r->>'id', r->>'device', (r->>'day')::date, (r->>'ts')::timestamptz,
         (r->>'order_no')::int, r->>'type', r->>'cashier', r->>'driver', r->>'method',
         (r->>'total')::numeric, (r->>'vat')::numeric, r->'data', now()
  from jsonb_array_elements(rows) as r
  on conflict (id) do update set
    device = excluded.device, day = excluded.day, ts = excluded.ts, order_no = excluded.order_no,
    type = excluded.type, cashier = excluded.cashier, driver = excluded.driver, method = excluded.method,
    total = excluded.total, vat = excluded.vat, data = excluded.data, synced_at = now();
$$;

revoke all on function public.sync_orders(jsonb) from public;
grant execute on function public.sync_orders(jsonb) to anon;
