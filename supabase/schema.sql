-- ============================================================
-- UNITED BATTLE v2.7 — SUPABASE SCHEMA
-- (Global New Year Event Realtime + Live Grants + Pack DB + Anti-Alt)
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
  pack_counts jsonb not null default '{"free":0,"rare":0,"super_rare":0,"epic":0,"mythic":0,"legendary":0,"elite":0,"ultra":0,"new_year":0}'::jsonb,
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
alter table public.profiles add column if not exists pack_counts jsonb not null default '{"free":0,"rare":0,"super_rare":0,"epic":0,"mythic":0,"legendary":0,"elite":0,"ultra":0,"new_year":0}'::jsonb;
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
    'elite',      coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'elite'), 0),
    'ultra',      coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'ultra'), 0),
    'new_year',   coalesce((select count(*) from jsonb_array_elements_text(coalesce(p.quests_data->'packInventory', '[]'::jsonb)) x where x = 'new_year'), 0)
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

do $$
begin
  alter publication supabase_realtime add table public.admin_grants;
exception when others then
  null;
end $$;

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

-- ============================================================
-- ОБЩИЙ НОВОГОДНИЙ ИВЕНТ (global_events) — РЕАЛЬНОЕ ВРЕМЯ
-- Автоматически: 01.01.2027 00:00 МСК -> 08.01.2027 00:00 МСК
-- + ручное включение/выключение из админ-панели
-- ============================================================
create table if not exists public.global_events (
  id text primary key,
  title text not null default 'Новогодний ивент',
  mode text not null default 'auto' check (mode in ('auto', 'force_on', 'force_off')),
  starts_at timestamptz not null default '2027-01-01 00:00:00+03:00',
  ends_at timestamptz not null default '2027-01-08 00:00:00+03:00',
  target_wins integer not null default 1000,
  total_wins integer not null default 0,
  ny_packs_opened integer not null default 0,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

insert into public.global_events (
  id, title, mode, starts_at, ends_at, target_wins, total_wins, ny_packs_opened
) values (
  'ny_2027',
  'Новогодний ивент',
  'auto',
  '2027-01-01 00:00:00+03:00',
  '2027-01-08 00:00:00+03:00',
  1000,
  0,
  0
)
on conflict (id) do nothing;

alter table public.global_events enable row level security;

drop policy if exists "Anyone can read global events" on public.global_events;
create policy "Anyone can read global events"
  on public.global_events for select using (true);

drop policy if exists "Only admins can modify global events" on public.global_events;
create policy "Only admins can modify global events"
  on public.global_events for all using (public.is_current_user_admin());

do $$
begin
  alter publication supabase_realtime add table public.global_events;
exception when others then
  null;
end $$;

-- Атомарное добавление побед / открытых новогодних паков любым игроком (в реальном времени)
create or replace function public.increment_global_event_progress(
  p_event_id text default 'ny_2027',
  p_wins_delta integer default 0,
  p_packs_delta integer default 0
)
returns public.global_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.global_events;
  v_is_admin boolean;
  v_is_active boolean;
  v_wins integer;
  v_packs integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_row from public.global_events where id = p_event_id;
  if v_row.id is null then
    raise exception 'Global event not found';
  end if;

  v_is_admin := public.is_current_user_admin();
  v_is_active := (v_row.mode = 'force_on')
    or (v_row.mode = 'auto' and timezone('utc'::text, now()) >= v_row.starts_at and timezone('utc'::text, now()) < v_row.ends_at);

  if not v_is_active and not v_is_admin then
    return v_row;
  end if;

  if v_is_admin then
    v_wins := greatest(-10000, least(10000, coalesce(p_wins_delta, 0)));
    v_packs := greatest(-10000, least(10000, coalesce(p_packs_delta, 0)));
  else
    v_wins := greatest(0, least(1, coalesce(p_wins_delta, 0)));
    v_packs := greatest(0, least(5, coalesce(p_packs_delta, 0)));
  end if;

  update public.global_events
  set
    total_wins = greatest(0, total_wins + v_wins),
    ny_packs_opened = greatest(0, ny_packs_opened + v_packs),
    updated_at = timezone('utc'::text, now())
  where id = p_event_id
  returning * into v_row;

  return v_row;
end;
$$;

-- Админское управление режимом (auto / force_on / force_off) и сброс/правка счётчика
create or replace function public.admin_set_global_event(
  p_event_id text default 'ny_2027',
  p_mode text default null,
  p_total_wins integer default null,
  p_ny_packs_opened integer default null
)
returns public.global_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.global_events;
begin
  if not public.is_current_user_admin() then
    raise exception 'Permission denied: admin only';
  end if;

  if p_mode is not null and p_mode not in ('auto', 'force_on', 'force_off') then
    raise exception 'Invalid event mode';
  end if;

  update public.global_events
  set
    mode = coalesce(p_mode, mode),
    total_wins = case when p_total_wins is not null then greatest(0, p_total_wins) else total_wins end,
    ny_packs_opened = case when p_ny_packs_opened is not null then greatest(0, p_ny_packs_opened) else ny_packs_opened end,
    updated_at = timezone('utc'::text, now())
  where id = p_event_id
  returning * into v_row;

  if v_row.id is null then
    insert into public.global_events (id, mode, total_wins, ny_packs_opened)
    values (
      p_event_id,
      coalesce(p_mode, 'auto'),
      greatest(0, coalesce(p_total_wins, 0)),
      greatest(0, coalesce(p_ny_packs_opened, 0))
    )
    returning * into v_row;
  end if;

  return v_row;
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
drop view if exists public.player_inventory_summary;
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
    coalesce((p.pack_counts->>'ultra')::int, 0) as ultra_packs,
    coalesce((p.pack_counts->>'new_year')::int, 0) as new_year_packs,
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
grant select on table public.global_events to anon, authenticated;
grant insert, update on table public.global_events to authenticated;
grant select on table public.leaderboard to anon, authenticated;
grant select on table public.player_inventory_summary to authenticated;
grant select on table public.custom_cards to anon, authenticated;
grant insert, update, delete on table public.custom_cards to authenticated;
grant execute on function public.is_current_user_admin() to anon, authenticated;
grant execute on function public.check_registration_allowed(text, text, text) to anon, authenticated;
grant execute on function public.admin_send_grant(uuid, integer, numeric, text, integer, boolean, text) to authenticated;
grant execute on function public.claim_my_admin_grants() to authenticated;
grant execute on function public.increment_global_event_progress(text, integer, integer) to authenticated;
grant execute on function public.admin_set_global_event(text, text, integer, integer) to authenticated;


-- ============================================================
-- v3.1.2: СМЕНА НИКНЕЙМА (1 РАЗ В 7 ДНЕЙ) + ВХОД ПО НОВОМУ НИКУ
-- ============================================================
alter table public.profiles add column if not exists last_username_change_at timestamptz;
alter table public.profiles add column if not exists auth_email text;

-- Заполняем auth_email для всех уже существующих профилей
update public.profiles p
set auth_email = u.email
from auth.users u
where p.id = u.id and (p.auth_email is null or p.auth_email = '');

-- Поиск auth email по текущему никнейму (чтобы вход работал после смены ника)
create or replace function public.resolve_login_email(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  if coalesce(trim(p_username), '') = '' then
    return null;
  end if;

  select coalesce(nullif(trim(p.auth_email), ''), u.email)
  into v_email
  from public.profiles p
  left join auth.users u on u.id = p.id
  where lower(p.username) = lower(trim(p_username))
  limit 1;

  return v_email;
end;
$$;

-- Безопасная смена никнейма с серверным ограничением 1 раз в 7 дней
create or replace function public.change_my_username(p_new_username text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_new text := trim(regexp_replace(coalesce(p_new_username, ''), '\s+', ' ', 'g'));
  v_cur_name text;
  v_last_change timestamptz;
  v_is_admin boolean;
  v_next_at timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;

  if char_length(v_new) < 2 or char_length(v_new) > 24 then
    return jsonb_build_object('ok', false, 'error', 'invalid_length');
  end if;

  select username, last_username_change_at, is_admin
  into v_cur_name, v_last_change, v_is_admin
  from public.profiles
  where id = v_uid;

  if v_cur_name is null then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  if lower(v_cur_name) = lower(v_new) and v_cur_name = v_new then
    return jsonb_build_object('ok', false, 'error', 'same_username');
  end if;

  if lower(v_new) = 's1rok_k' and lower(v_cur_name) <> 's1rok_k' then
    return jsonb_build_object('ok', false, 'error', 'username_taken');
  end if;

  if v_last_change is not null and (timezone('utc'::text, now()) - v_last_change) < interval '7 days' then
    v_next_at := v_last_change + interval '7 days';
    return jsonb_build_object(
      'ok', false,
      'error', 'cooldown',
      'next_allowed_at', v_next_at
    );
  end if;

  if exists (
    select 1 from public.profiles
    where lower(username) = lower(v_new) and id <> v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'username_taken');
  end if;

  update public.profiles p
  set
    username = v_new,
    auth_email = coalesce(nullif(trim(p.auth_email), ''), (select u.email from auth.users u where u.id = v_uid)),
    last_username_change_at = timezone('utc'::text, now()),
    updated_at = timezone('utc'::text, now())
  where p.id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'username', v_new,
    'last_username_change_at', timezone('utc'::text, now())
  );
end;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;
grant execute on function public.change_my_username(text) to authenticated;


-- ============================================================
-- v3.7: ПУБЛИЧНЫЕ АВАТАРКИ (ВИДНЫ ВСЕМ В ЛИДЕРБОРДЕ, ОНЛАЙНЕ И АДМИНКЕ)
-- ============================================================
alter table public.profiles add column if not exists avatar_url text;

drop view if exists public.leaderboard;
create or replace view public.leaderboard as
  select username, avatar_url, wins, losses, coins
  from public.profiles
  where coalesce(is_banned, false) = false
  order by wins desc, coins desc
  limit 50;

grant select on table public.leaderboard to anon, authenticated;


-- ============================================================
-- v3.8: ПОДАРОЧНЫЕ ССЫЛКИ И QR-КОДЫ (GIFT LINKS & CLAIMS)
-- Срок действия в минутах, приз (пак/валюта/карта), тип, макс. получателей
-- + задел под будущую автопубликацию в Telegram-канал
-- ============================================================
create table if not exists public.gift_links (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  created_by text not null,
  label text,
  prize_kind text not null check (prize_kind in ('pack', 'currency', 'card')),
  prize_type text not null,
  prize_amount numeric(12,2) not null default 1,
  max_claims integer not null default 1,
  claimed_count integer not null default 0,
  expires_at timestamptz not null,
  is_active boolean not null default true,
  telegram_posted boolean not null default false,
  created_at timestamptz not null default timezone('utc'::text, now())
);

create table if not exists public.gift_link_claims (
  id uuid primary key default gen_random_uuid(),
  link_id uuid references public.gift_links(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  username text not null,
  claimed_at timestamptz not null default timezone('utc'::text, now()),
  unique (link_id, user_id)
);

create index if not exists idx_gift_links_code on public.gift_links (upper(code));
create index if not exists idx_gift_link_claims_link on public.gift_link_claims (link_id);

alter table public.gift_links enable row level security;
alter table public.gift_link_claims enable row level security;

drop policy if exists "Anyone authenticated can read gift links" on public.gift_links;
create policy "Anyone authenticated can read gift links"
  on public.gift_links for select using (true);

drop policy if exists "Only admins can manage gift links" on public.gift_links;
create policy "Only admins can manage gift links"
  on public.gift_links for all using (public.is_current_user_admin());

drop policy if exists "Users see own claims or admins see all" on public.gift_link_claims;
create policy "Users see own claims or admins see all"
  on public.gift_link_claims for select
  using (auth.uid() = user_id or public.is_current_user_admin());

create or replace function public.create_gift_link(
  p_code text,
  p_label text default null,
  p_prize_kind text default 'pack',
  p_prize_type text default 'epic',
  p_prize_amount numeric default 1,
  p_max_claims integer default 10,
  p_duration_minutes integer default 60
)
returns public.gift_links
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_row public.gift_links;
  v_mins integer := greatest(1, least(525600, coalesce(p_duration_minutes, 60)));
  v_max integer := greatest(1, least(100000, coalesce(p_max_claims, 1)));
begin
  if not public.is_current_user_admin() then
    raise exception 'Permission denied: admin only';
  end if;

  select username into v_admin_name from public.profiles where id = auth.uid();

  insert into public.gift_links (
    code, created_by, label, prize_kind, prize_type, prize_amount,
    max_claims, claimed_count, expires_at, is_active
  ) values (
    upper(trim(p_code)),
    coalesce(v_admin_name, 'Admin'),
    nullif(trim(coalesce(p_label, '')), ''),
    p_prize_kind,
    trim(p_prize_type),
    greatest(0.01, coalesce(p_prize_amount, 1)),
    v_max,
    0,
    timezone('utc'::text, now()) + make_interval(mins => v_mins),
    true
  )
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.claim_gift_link(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_uname text;
  v_link public.gift_links;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;

  select username into v_uname from public.profiles where id = v_uid;

  select * into v_link
  from public.gift_links
  where upper(code) = upper(trim(p_code))
  for update;

  if v_link.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if not v_link.is_active then
    return jsonb_build_object('ok', false, 'error', 'revoked');
  end if;

  if timezone('utc'::text, now()) > v_link.expires_at then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  if exists (
    select 1 from public.gift_link_claims
    where link_id = v_link.id and user_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_claimed');
  end if;

  if v_link.claimed_count >= v_link.max_claims then
    return jsonb_build_object('ok', false, 'error', 'limit_reached');
  end if;

  insert into public.gift_link_claims (link_id, user_id, username)
  values (v_link.id, v_uid, coalesce(v_uname, 'Player'));

  update public.gift_links
  set claimed_count = claimed_count + 1
  where id = v_link.id
  returning * into v_link;

  return jsonb_build_object(
    'ok', true,
    'link', to_jsonb(v_link)
  );
end;
$$;

grant select on table public.gift_links to anon, authenticated;
grant insert, update, delete on table public.gift_links to authenticated;
grant select on table public.gift_link_claims to authenticated;
grant execute on function public.create_gift_link(text, text, text, text, numeric, integer, integer) to authenticated;
grant execute on function public.claim_gift_link(text) to authenticated;


-- ============================================================
-- v3.9: АВТОПОСТИНГ GIFT-ССЫЛОК В TELEGRAM-КАНАЛ
-- Хранение ID сообщения в канале для автообновления статуса (завершено / лимит исчерпан)
-- ============================================================
alter table public.gift_links add column if not exists telegram_message_id bigint;
alter table public.gift_links add column if not exists telegram_channel_id text;
alter table public.gift_links add column if not exists telegram_closed boolean not null default false;


-- ============================================================
-- v3.10: КТО ЗАБРАЛ GIFT-ССЫЛКУ + ВЫДАЧА UNITED PASS / PASS+ ИЗ АДМИНКИ
-- ============================================================
-- Разрешаем чтение списка получивших по gift-ссылке (никнеймы и время)
drop policy if exists "Anyone can read gift link claims" on public.gift_link_claims;
create policy "Anyone can read gift link claims"
  on public.gift_link_claims for select
  using (true);
grant select on table public.gift_link_claims to anon, authenticated;

-- Колонка для живой выдачи United Pass ('std') и United Pass+ ('plus')
alter table public.admin_grants add column if not exists grant_pass_tier text;

create or replace function public.admin_send_grant(
  p_target_user_id uuid,
  p_coins_delta integer default 0,
  p_ud_delta numeric default 0,
  p_pack_id text default null,
  p_pack_qty integer default 0,
  p_grant_all_cards boolean default false,
  p_note text default null,
  p_grant_pass_tier text default null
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
  v_pass_tier text := nullif(lower(trim(coalesce(p_grant_pass_tier, ''))), '');
begin
  if not public.is_current_user_admin() then
    raise exception 'Permission denied: admin only';
  end if;

  if v_pass_tier is not null and v_pass_tier not in ('std', 'plus') then
    raise exception 'Invalid pass tier: must be std or plus';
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
    grant_pass_tier,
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
    v_pass_tier,
    p_note,
    false
  )
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.admin_send_grant(uuid, integer, numeric, text, integer, boolean, text, text) to authenticated;
