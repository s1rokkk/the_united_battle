-- ============================================================
-- UNITED BATTLE v2.2.2 — SUPABASE SCHEMA
-- (IP Tracking + Device Fingerprint + Anti-Alt Protection + Grants)
-- Выполните этот скрипт целиком в Supabase Dashboard -> SQL Editor
-- ============================================================

create table if not exists public.profiles (
  id uuid references auth.users on delete cascade not null primary key,
  username text unique not null,
  is_admin boolean not null default false,
  is_banned boolean not null default false,
  coins integer not null default 600,
  ud numeric(12,2) not null default 0,
  collection jsonb not null default '[]'::jsonb,
  card_upgrades jsonb not null default '{}'::jsonb,
  squad jsonb not null default '[null, null, null, null, null]'::jsonb,
  wins integer not null default 0,
  losses integer not null default 0,
  last_daily_msk text,
  daily_streak integer not null default 0,
  free_drops_msk text,
  free_drops_used integer not null default 0,
  quests_data jsonb not null default '{}'::jsonb,
  last_ip text,
  known_ips jsonb not null default '[]'::jsonb,
  device_id text,
  device_fp text,
  device_info text,
  last_seen_at timestamptz not null default timezone('utc'::text, now()),
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

-- Безопасное добавление новых колонок для существующих баз
alter table public.profiles add column if not exists is_admin boolean not null default false;
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists ud numeric(12,2) not null default 0;
alter table public.profiles add column if not exists card_upgrades jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists last_daily_msk text;
alter table public.profiles add column if not exists daily_streak integer not null default 0;
alter table public.profiles add column if not exists free_drops_msk text;
alter table public.profiles add column if not exists free_drops_used integer not null default 0;
alter table public.profiles add column if not exists quests_data jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists last_ip text;
alter table public.profiles add column if not exists known_ips jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists device_id text;
alter table public.profiles add column if not exists device_fp text;
alter table public.profiles add column if not exists device_info text;
alter table public.profiles add column if not exists last_seen_at timestamptz default timezone('utc'::text, now());
alter table public.profiles add column if not exists created_at timestamptz not null default timezone('utc'::text, now());

-- Проверка прав админа без рекурсии RLS
create or replace function public.is_current_user_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

-- Защита ролей и банов: s1rok_k всегда супер-админ и не может быть забанен,
-- а менять is_admin и is_banned могут только администраторы
create or replace function public.protect_profile_roles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(new.username) = 's1rok_k' then
    new.is_admin := true;
    new.is_banned := false;
  elsif tg_op = 'INSERT' then
    new.is_admin := false;
    new.is_banned := false;
  elsif tg_op = 'UPDATE' then
    if (old.is_admin is distinct from new.is_admin) or (old.is_banned is distinct from new.is_banned) then
      if not public.is_current_user_admin() then
        new.is_admin := old.is_admin;
        new.is_banned := old.is_banned;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_assign_admin_role on public.profiles;
drop trigger if exists trg_protect_profile_roles on public.profiles;
create trigger trg_protect_profile_roles
  before insert or update on public.profiles
  for each row execute function public.protect_profile_roles();

-- Серверная проверка вторых аккаунтов (вызывается при регистрации без раскрытия таблицы profiles)
create or replace function public.check_registration_allowed(
  p_ip text,
  p_device_fp text,
  p_device_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  matched_reason text := null;
begin
  -- 1) Совпадение по постоянному токену устройства
  if coalesce(trim(p_device_id), '') <> '' then
    if exists (select 1 from public.profiles where device_id = trim(p_device_id)) then
      matched_reason := 'device';
    end if;
  end if;

  -- 2) Совпадение по отпечатку устройства/браузера (работает даже в Инкогнито)
  if matched_reason is null and coalesce(trim(p_device_fp), '') <> '' then
    if exists (select 1 from public.profiles where device_fp = trim(p_device_fp)) then
      matched_reason := 'device';
    end if;
  end if;

  -- 3) Совпадение по IP (последний IP или история IP)
  if matched_reason is null and coalesce(trim(p_ip), '') <> '' then
    if exists (
      select 1 from public.profiles
      where last_ip = trim(p_ip)
         or (known_ips ? trim(p_ip))
    ) then
      matched_reason := 'ip';
    end if;
  end if;

  if matched_reason is not null then
    return jsonb_build_object('allowed', false, 'reason', matched_reason);
  end if;

  return jsonb_build_object('allowed', true, 'reason', null);
end;
$$;

-- Восстановление профилей для пользователей из auth.users, если их ещё нет в profiles
insert into public.profiles (id, username, is_admin)
select
  u.id,
  coalesce(u.raw_user_meta_data->>'username', split_part(u.email, '@', 1)),
  lower(coalesce(u.raw_user_meta_data->>'username', '')) = 's1rok_k'
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict do nothing;

update public.profiles set is_admin = true, is_banned = false where lower(username) = 's1rok_k';

alter table public.profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users and admins can view profiles" on public.profiles;
create policy "Users and admins can view profiles"
  on public.profiles for select
  using (auth.uid() = id or public.is_current_user_admin());

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "Users and admins can update profiles" on public.profiles;
create policy "Users and admins can update profiles"
  on public.profiles for update
  using (auth.uid() = id or public.is_current_user_admin());

create table if not exists public.custom_cards (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

alter table public.custom_cards enable row level security;

drop policy if exists "Anyone can read custom cards" on public.custom_cards;
create policy "Anyone can read custom cards"
  on public.custom_cards for select using (true);

drop policy if exists "Only admins can modify custom cards" on public.custom_cards;
create policy "Only admins can modify custom cards"
  on public.custom_cards for all using (public.is_current_user_admin());

create or replace view public.leaderboard as
  select username, wins, losses, coins
  from public.profiles
  where coalesce(is_banned, false) = false
  order by wins desc, coins desc
  limit 50;

-- Базовые права ролей Supabase (устраняет permission denied for table profiles)
grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select on table public.leaderboard to anon, authenticated;
grant select on table public.custom_cards to anon, authenticated;
grant insert, update, delete on table public.custom_cards to authenticated;
grant execute on function public.is_current_user_admin() to anon, authenticated;
grant execute on function public.check_registration_allowed(text, text, text) to anon, authenticated;
