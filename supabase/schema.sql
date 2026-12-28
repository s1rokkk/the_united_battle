-- ============================================================
-- UNITED BATTLE v11 — SUPABASE SCHEMA (Brawl Stars Rarities + Upgrades + Quests)
-- Выполните этот скрипт в Supabase Dashboard -> SQL Editor
-- ============================================================

create table if not exists public.profiles (
  id uuid references auth.users on delete cascade not null primary key,
  username text unique not null,
  is_admin boolean not null default false,
  coins integer not null default 600,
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
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

-- Безопасное добавление новых колонок для существующих баз
alter table public.profiles add column if not exists is_admin boolean not null default false;
alter table public.profiles add column if not exists ud numeric(12,2) not null default 0;
alter table public.profiles add column if not exists card_upgrades jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists last_daily_msk text;
alter table public.profiles add column if not exists daily_streak integer not null default 0;
alter table public.profiles add column if not exists free_drops_msk text;
alter table public.profiles add column if not exists free_drops_used integer not null default 0;
alter table public.profiles add column if not exists quests_data jsonb not null default '{}'::jsonb;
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

-- Защита ролей: s1rok_k всегда супер-админ, а менять is_admin другим могут только админы
create or replace function public.protect_profile_roles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(new.username) = 's1rok_k' then
    new.is_admin := true;
  elsif tg_op = 'INSERT' then
    new.is_admin := false;
  elsif tg_op = 'UPDATE' and old.is_admin is distinct from new.is_admin then
    if not public.is_current_user_admin() then
      new.is_admin := old.is_admin;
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

update public.profiles set is_admin = true where lower(username) = 's1rok_k';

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
  order by wins desc, coins desc
  limit 50;
