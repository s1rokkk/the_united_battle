-- ============================================================
-- UNITED BATTLE v2.6 — SUPABASE SCHEMA
-- (Live Coins/Packs Delivery + Pack Inventory DB + IP/Anti-Alt)
-- Выполните этот скрипт целиком в Supabase Dashboard -> SQL Editor
-- ============================================================

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid references auth.users on delete cascade not null primary key,
  username text unique not null,
  is_admin boolean not null default false,
  is_banned boolean not null default false,
  coins integer not null default 600,
  ud numeric(12,2) not null default 0,
  pack_counts jsonb not null default '{"free":0,"rare":0,"super_rare":0,"epic":0,"mythic":0,"legendary":0,"elite":0}'::jsonb,
  total_packs integer not null default 0,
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
alter table public.profiles add column if not exists pack_counts jsonb not null default '{"free":0,"rare":0,"super_rare":0,"epic":0,"mythic":0,"legendary":0,"elite":0}'::jsonb;
alter table public.profiles add column if not exists total_packs integer not null default 0;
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

-- Синхронизация pack_counts и total_packs для уже существующих игроков из quests_data->'packInventory'
update public.profiles p
set
  pack_counts = jsonb_build_object(
    'free',       coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'free'), 0),
    'rare',       coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'rare'), 0),
    'super_rare', coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'super_rare'), 0),
    'epic',       coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'epic'), 0),
    'mythic',     coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'mythic'), 0),
    'legendary',  coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'legendary'), 0),
    'elite',      coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'elite'), 0)
  ),
  total_packs = case
    when jsonb_typeof(p.quests_data->'packInventory') = 'array'
    then jsonb_array_length(p.quests_data->'packInventory')
    else coalesce(p.total_packs, 0)
  end
where jsonb_typeof(p.quests_data->'packInventory') = 'array';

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
    where id = auth.uid() and (is_admin = true or lower(username) = 's1rok_k')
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

-- ============================================================
-- ТАБЛИЦА ЖИВОЙ ДОСТАВКИ И ЖУРНАЛА ВЫДАЧ (admin_grants)
-- Защищает от перезаписи баланса/паков онлайн-игроком!
-- ============================================================
create table if not exists public.admin_grants (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid references public.profiles(id) on delete cascade not null,
  target_username text not null,
  granted_by text not null,
  coins_delta integer not null default 0,
  ud_delta numeric(12,2) not null default 0,
  pack_id text,
  pack_qty integer not null default 0,
  grant_all_cards boolean not null default false,
  note text,
  claimed boolean not null default false,
  claimed_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now())
);

create index if not exists idx_admin_grants_target_unclaimed
  on public.admin_grants (target_user_id, claimed, created_at);

alter table public.admin_grants enable row level security;

drop policy if exists "Users and admins can view grants" on public.admin_grants;
create policy "Users and admins can view grants"
  on public.admin_grants for select
  using (auth.uid() = target_user_id or public.is_current_user_admin());

drop policy if exists "Only admins can insert grants" on public.admin_grants;
create policy "Only admins can insert grants"
  on public.admin_grants for insert
  with check (public.is_current_user_admin());

drop policy if exists "Users can claim their grants or admins manage" on public.admin_grants;
create policy "Users can claim their grants or admins manage"
  on public.admin_grants for update
  using (auth.uid() = target_user_id or public.is_current_user_admin());

drop policy if exists "Only admins can delete grants" on public.admin_grants;
create policy "Only admins can delete grants"
  on public.admin_grants for delete
  using (public.is_current_user_admin());

-- Включаем Supabase Realtime для admin_grants (живая доставка)
do $$
begin
  alter publication supabase_realtime add table public.admin_grants;
exception when others then
  null;
end $$;

-- RPC: Админ отправляет коины/UD/паки/все карты игроку в очередь живой доставки
create or replace function public.admin_send_grant(
  p_target_user_id uuid,
  p_coins_delta integer default 0,
  p_ud_delta numeric default 0,
  p_pack_id text default null,
  p_pack_qty integer default 0,
  p_grant_all_cards boolean default false,
  p_note text default null
)
returns public.admin_grants
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_target_name text;
  v_row public.admin_grants;
begin
  if not public.is_current_user_admin() then
    raise exception 'Permission denied: admin only';
  end if;

  select username into v_admin_name from public.profiles where id = auth.uid();
  select username into v_target_name from public.profiles where id = p_target_user_id;

  if v_target_name is null then
    raise exception 'Target user profile not found';
  end if;

  insert into public.admin_grants (
    target_user_id,
    target_username,
    granted_by,
    coins_delta,
    ud_delta,
    pack_id,
    pack_qty,
    grant_all_cards,
    note,
    claimed
  ) values (
    p_target_user_id,
    v_target_name,
    coalesce(v_admin_name, 'Admin'),
    coalesce(p_coins_delta, 0),
    coalesce(p_ud_delta, 0),
    nullif(trim(coalesce(p_pack_id, '')), ''),
    greatest(0, coalesce(p_pack_qty, 0)),
    coalesce(p_grant_all_cards, false),
    p_note,
    false
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- RPC: Игрок атомарно забирает все свои недоставленные выдачи (ровно 1 раз, без дублей)
create or replace function public.claim_my_admin_grants()
returns setof public.admin_grants
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;

  return query
  update public.admin_grants
  set
    claimed = true,
    claimed_at = timezone('utc'::text, now())
  where target_user_id = auth.uid()
    and claimed = false
  returning *;
end;
$$;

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
  if coalesce(trim(p_device_id), '') <> '' then
    if exists (select 1 from public.profiles where device_id = trim(p_device_id)) then
      matched_reason := 'device';
    end if;
  end if;

  if matched_reason is null and coalesce(trim(p_device_fp), '') <> '' then
    if exists (select 1 from public.profiles where device_fp = trim(p_device_fp)) then
      matched_reason := 'device';
    end if;
  end if;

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

-- Сводная таблица (View) в Supabase: сколько у каждого игрока UC, UD и каких паков + сколько в доставке
create or replace view public.player_inventory_summary as
  select
    p.id,
    p.username,
    p.coins as uc,
    p.ud,
    p.total_packs,
    coalesce((p.pack_counts->>'free')::int, 0) as free_packs,
    coalesce((p.pack_counts->>'rare')::int, 0) as rare_packs,
    coalesce((p.pack_counts->>'super_rare')::int, 0) as super_rare_packs,
    coalesce((p.pack_counts->>'epic')::int, 0) as epic_packs,
    coalesce((p.pack_counts->>'mythic')::int, 0) as mythic_packs,
    coalesce((p.pack_counts->>'legendary')::int, 0) as legendary_packs,
    coalesce((p.pack_counts->>'elite')::int, 0) as elite_packs,
    coalesce((select sum(g.coins_delta)::int from public.admin_grants g where g.target_user_id = p.id and g.claimed = false), 0) as pending_uc,
    coalesce((select sum(g.ud_delta) from public.admin_grants g where g.target_user_id = p.id and g.claimed = false), 0) as pending_ud,
    coalesce((select sum(g.pack_qty)::int from public.admin_grants g where g.target_user_id = p.id and g.claimed = false), 0) as pending_packs,
    p.updated_at
  from public.profiles p
  order by p.coins desc, p.total_packs desc;

-- Базовые права ролей Supabase
grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.admin_grants to authenticated;
grant select on table public.leaderboard to anon, authenticated;
grant select on table public.player_inventory_summary to authenticated;
grant select on table public.custom_cards to anon, authenticated;
grant insert, update, delete on table public.custom_cards to authenticated;
grant execute on function public.is_current_user_admin() to anon, authenticated;
grant execute on function public.check_registration_allowed(text, text, text) to anon, authenticated;
grant execute on function public.admin_send_grant(uuid, integer, numeric, text, integer, boolean, text) to authenticated;
grant execute on function public.claim_my_admin_grants() to authenticated;
