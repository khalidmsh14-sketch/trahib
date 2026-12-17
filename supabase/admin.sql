-- صلاحيات لوحة الإدارة
-- شغّل هذا الملف مرة وحدة في Supabase: SQL Editor > New query > الصق > Run
-- مهم: قبل التشغيل، اكتب إيميلك مكان ADMIN_EMAIL في السطر تحت (نفس الإيميل اللي بتسوي فيه حساب الدخول)

create table if not exists public.admins (
  email text primary key
);

insert into public.admins (email) values (lower('ADMIN_EMAIL'))
on conflict (email) do nothing;

alter table public.admins enable row level security;  -- ما أحد يقرأها مباشرة

-- هل المستخدم الداخل مدير؟
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where email = lower(auth.jwt() ->> 'email'));
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- المدير يقرأ الطلبات
grant select on public.orders to authenticated;
drop policy if exists "admin read orders" on public.orders;
create policy "admin read orders" on public.orders
  for select to authenticated using (public.is_admin());

-- المدير يقرأ الإعدادات والأصناف
grant select on public.config to authenticated;
drop policy if exists "admin read config" on public.config;
create policy "admin read config" on public.config
  for select to authenticated using (public.is_admin());
