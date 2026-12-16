-- إعدادات وأصناف مشتركة لكل أجهزة الكاشير
-- شغّل هذا الملف مرة وحدة في Supabase: SQL Editor > New query > الصق > Run
-- مهم: غيّر 1234 في السطر تحت لرمز المدير اللي تستخدمه في الكاشير

create table if not exists public.config (
  id          int primary key default 1 check (id = 1),  -- صف واحد فقط
  settings    jsonb,                                       -- الإعدادات المشتركة
  items       jsonb,                                       -- الأصناف والأسعار
  admin_pin   text not null,                               -- رمز المدير المطلوب للتعديل
  updated_at  timestamptz not null default now()
);

insert into public.config (id, admin_pin) values (1, '1234')
on conflict (id) do nothing;

alter table public.config enable row level security;  -- ما أحد يقرأ الجدول مباشرة

-- قراءة الإعدادات والأصناف (بدون رمز المدير)
create or replace function public.get_config()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('settings', settings, 'items', items, 'ts', updated_at)
  from public.config where id = 1;
$$;

-- حفظ الإعدادات والأصناف: لازم رمز المدير يطابق
create or replace function public.save_config(p_pin text, p_settings jsonb, p_items jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare t timestamptz;
begin
  update public.config
     set settings = coalesce(p_settings, settings),
         items = coalesce(p_items, items),
         updated_at = now()
   where id = 1 and admin_pin = p_pin
  returning updated_at into t;
  if t is null then
    raise exception 'wrong pin' using errcode = '28000';
  end if;
  return t;
end;
$$;

revoke all on function public.get_config() from public;
revoke all on function public.save_config(text, jsonb, jsonb) from public;
grant execute on function public.get_config() to anon;
grant execute on function public.save_config(text, jsonb, jsonb) to anon;
