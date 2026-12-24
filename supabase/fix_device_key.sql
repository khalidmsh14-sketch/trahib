-- إصلاح: كل جهاز يرقّم فواتيره من 1 كل يوم، فطلبين من جهازين بنفس رقم الفاتورة كانوا يكتبون فوق بعض.
-- بعد هذا التعديل الطلب يتميّز بالجهاز + رقم الفاتورة.
-- شغّله مرة وحدة: Supabase > SQL Editor > New query > الصق > Run

alter table public.orders drop constraint if exists orders_pkey;
alter table public.orders add primary key (device, id);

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
  on conflict (device, id) do update set
    day = excluded.day, ts = excluded.ts, order_no = excluded.order_no,
    type = excluded.type, cashier = excluded.cashier, driver = excluded.driver, method = excluded.method,
    total = excluded.total, vat = excluded.vat, data = excluded.data, synced_at = now();
$$;

revoke all on function public.sync_orders(jsonb) from public;
grant execute on function public.sync_orders(jsonb) to anon;
