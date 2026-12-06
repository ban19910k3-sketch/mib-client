-- MiB Client — baza profili MiB dla Supabase.
-- Wklej całość w Supabase → SQL Editor → Run. Można uruchamiać wielokrotnie (nie kasuje danych).

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public;

-- ===== Profile =====
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  num bigint generated always as identity unique,
  nick text not null,
  founder boolean not null default false,
  created_at timestamptz not null default now(),
  settings jsonb check (settings is null or pg_column_size(settings) < 8192),
  settings_updated_at bigint,
  playtime_min integer not null default 0,
  launches integer not null default 0,
  version_stats jsonb not null default '{}'::jsonb
);
create unique index if not exists profiles_nick_lower on public.profiles (lower(nick));
alter table public.profiles add column if not exists last_played_at timestamptz;
-- Moderacja (od 0.20.0): ostrzeżenia od admina; czwarte (albo decyzja admina) to ban konta MiB
alter table public.profiles add column if not exists warnings integer not null default 0;
alter table public.profiles add column if not exists banned_at timestamptz;
alter table public.profiles add column if not exists ban_reason text;
-- MiB Coins (od 0.23.0): zmienia je tylko baza (admin_give_coins), gracz może je tylko odczytać
alter table public.profiles add column if not exists coins integer not null default 0;
do $$ begin
  alter table public.profiles add constraint profiles_coins_not_negative check (coins >= 0);
exception when duplicate_object then null;
end $$;
-- Konto Minecraft połączone z profilem (od 0.26.0): logowanie do MiB samym kontem Minecraft (funkcja mc-login)
alter table public.profiles add column if not exists mc_uuid uuid;
alter table public.profiles add column if not exists mc_name text;
-- profil założony samym kontem Minecraft (pusty taki profil ustępuje profilowi e-mail tego gracza: link_minecraft)
alter table public.profiles add column if not exists mc_auto boolean not null default false;
create unique index if not exists profiles_mc_uuid on public.profiles (mc_uuid) where mc_uuid is not null;
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
revoke all on sequence public.profiles_num_seq from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (settings, settings_updated_at) on public.profiles to authenticated;
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Tworzenie profilu: sprawdza nick, nadaje numer i odznakę Założyciela
create or replace function private.make_profile(p_uid uuid, p_nick text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_num bigint;
begin
  if p_nick is null or p_nick !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'nick_invalid';
  end if;
  if exists (select 1 from public.profiles where lower(nick) = lower(p_nick)) then
    raise exception 'nick_taken';
  end if;
  insert into public.profiles (id, nick) values (p_uid, p_nick) returning num into v_num;
  update public.profiles set founder = (v_num <= 1000) where id = p_uid;
  -- Peleryna 1000 graczy (od 0.38.0): profile do MIB-001000 dostają ją od razu (kosmetyk cape_1k dodany w panelu admina)
  if v_num <= 1000 and exists (select 1 from public.cosmetics where id = 'cape_1k') then
    insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (p_uid, 'cape_1k', 'founder') on conflict do nothing;
  end if;
end $$;

-- Profil powstaje razem z kontem; nick przychodzi w danych rejestracji. Konto z kontem Minecraft (od 0.26.0) zakłada
-- tylko funkcja mc-login kluczem serwisowym: dane konta Minecraft są w app_metadata, której gracz przy rejestracji nie ustawi
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data, '{}'::jsonb) ? 'mc_uuid' then
    perform private.mc_make_profile(new.id, (new.raw_app_meta_data ->> 'mc_uuid')::uuid, new.raw_app_meta_data ->> 'mc_name');
  else
    perform private.make_profile(new.id, new.raw_user_meta_data ->> 'nick');
  end if;
  return new;
end $$;

-- Dla kont bez profilu (np. założonych, zanim uruchomiono ten plik): gracz sam dokańcza profil
create or replace function public.create_my_profile(p_nick text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'profile_exists'; end if;
  perform private.make_profile(auth.uid(), p_nick);
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.nick_available(p_nick text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where lower(nick) = lower(p_nick));
$$;

-- ===== Kosmetyki =====
create table if not exists public.cosmetics (
  id text primary key,
  name text not null,
  type text not null default 'cape',
  image_url text,
  created_at timestamptz not null default now()
);
alter table public.cosmetics add column if not exists texture text check (texture is null or (texture like 'data:image/png;base64,%' and length(texture) < 200000));
alter table public.cosmetics enable row level security;
revoke all on public.cosmetics from public, anon, authenticated;
grant select on public.cosmetics to anon, authenticated;
drop policy if exists cosmetics_read on public.cosmetics;
create policy cosmetics_read on public.cosmetics for select to anon, authenticated using (true);

create table if not exists public.owned_cosmetics (
  user_id uuid not null references public.profiles (id) on delete cascade,
  cosmetic_id text not null references public.cosmetics (id),
  source text not null default 'code',
  acquired_at timestamptz not null default now(),
  primary key (user_id, cosmetic_id)
);
alter table public.owned_cosmetics enable row level security;
revoke all on public.owned_cosmetics from public, anon, authenticated;
grant select on public.owned_cosmetics to authenticated;
drop policy if exists owned_read_own on public.owned_cosmetics;
create policy owned_read_own on public.owned_cosmetics for select to authenticated using (user_id = (select auth.uid()));

create table if not exists private.gift_codes (
  code text primary key check (code = upper(code)),
  cosmetic_id text not null references public.cosmetics (id),
  max_uses integer not null default 1,
  used_count integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
-- kody na MiB Coins (od 0.47.4): sam przedmiot, same coinsy albo jedno i drugie
alter table private.gift_codes add column if not exists coins integer not null default 0;
alter table private.gift_codes alter column cosmetic_id drop not null;
alter table private.gift_codes drop constraint if exists gift_codes_reward;
alter table private.gift_codes add constraint gift_codes_reward check (coins between 0 and 1000000 and (cosmetic_id is not null or coins > 0));
create table if not exists private.redemptions (
  code text not null references private.gift_codes (code) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (code, user_id)
);

create or replace function public.redeem_code(p_code text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  g private.gift_codes;
  c public.cosmetics;
  v_item boolean := false;
  v_bal integer;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  select * into g from private.gift_codes where code = upper(trim(p_code)) for update;
  if not found then raise exception 'code_invalid'; end if;
  if g.expires_at is not null and g.expires_at < now() then raise exception 'code_expired'; end if;
  if exists (select 1 from private.redemptions where code = g.code and user_id = v_uid) then raise exception 'code_already_used'; end if;
  if g.used_count >= g.max_uses then raise exception 'code_used_up'; end if;
  -- kod na przedmiot i MiB Coins (od 0.47.4): przedmiot, który gracz już ma, pomija, a coinsy i tak daje
  if g.cosmetic_id is not null then
    v_item := not exists (select 1 from public.owned_cosmetics where user_id = v_uid and cosmetic_id = g.cosmetic_id);
    if not v_item and g.coins = 0 then raise exception 'already_owned'; end if;
  end if;
  insert into private.redemptions (code, user_id) values (g.code, v_uid);
  update private.gift_codes set used_count = used_count + 1 where code = g.code;
  if v_item then insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_uid, g.cosmetic_id, 'code'); end if;
  if g.coins > 0 then
    update public.profiles set coins = coins + g.coins where id = v_uid returning coins into v_bal;
    if v_bal is null then raise exception 'no_profile'; end if;
    insert into private.coin_log (user_id, delta, balance, reason, kind, item) values (v_uid, g.coins, v_bal, g.code, 'code', g.code);
  end if;
  if v_item then select * into c from public.cosmetics where id = g.cosmetic_id; end if;
  return json_build_object('cosmetic_id', c.id, 'name', c.name, 'type', c.type, 'image_url', coalesce(c.texture, c.image_url),
    'coins', g.coins, 'balance', v_bal);
end $$;

-- ===== Kod odzyskiwania i reset hasła =====
create table if not exists private.recovery (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hash text not null,
  created_at timestamptz not null default now()
);
create table if not exists private.reset_attempts (
  email text primary key,
  fails integer not null default 0,
  locked_until timestamptz,
  last_at timestamptz not null default now()
);
alter table private.reset_attempts add column if not exists last_at timestamptz not null default now();

-- Ta sama normalizacja co normalizeRecoveryCode w lib/profile.js
create or replace function private.norm_code(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(regexp_replace(upper(coalesce(p, '')), '[[:space:]-]', '', 'g'), 'OIL', '011');
$$;

create or replace function public.set_recovery_code(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_norm text := private.norm_code(p_code);
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  if length(v_norm) <> 16 then raise exception 'code_format'; end if;
  insert into private.recovery (user_id, hash) values (v_uid, extensions.crypt(v_norm, extensions.gen_salt('bf', 10)))
    on conflict (user_id) do update set hash = excluded.hash, created_at = now();
end $$;

-- Zwraca true po zmianie hasła, false przy złym e-mailu lub kodzie (próba jest liczona).
-- Po 5 błędach dla e-maila blokada na 15 minut (wyjątek reset_locked).
create or replace function public.reset_password_with_code(p_email text, p_code text, p_new_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_uid uuid;
  v_hash text;
  v_fails integer;
begin
  if length(coalesce(p_new_password, '')) < 8 then raise exception 'weak_password'; end if;
  if length(v_email) > 320 then return false; end if;
  delete from private.reset_attempts where last_at < now() - interval '7 days';
  if exists (select 1 from private.reset_attempts where email = v_email and locked_until > now()) then
    raise exception 'reset_locked';
  end if;
  select u.id, r.hash into v_uid, v_hash
    from auth.users u join private.recovery r on r.user_id = u.id
    where lower(u.email) = v_email;
  if v_hash is null or extensions.crypt(private.norm_code(p_code), v_hash) <> v_hash then
    -- licznik zeruje się po blokadzie albo po dobie bez prób
    insert into private.reset_attempts as a (email, fails, last_at) values (v_email, 1, now())
      on conflict (email) do update set
        fails = case when a.locked_until is not null or a.last_at < now() - interval '1 day' then 1 else a.fails + 1 end,
        locked_until = null, last_at = now()
      returning fails into v_fails;
    if v_fails >= 5 then
      update private.reset_attempts set fails = 0, locked_until = now() + interval '15 minutes' where email = v_email;
    end if;
    return false;
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_uid;
  delete from auth.sessions where user_id = v_uid;
  delete from private.recovery where user_id = v_uid;
  delete from private.reset_attempts where email = v_email;
  return true;
end $$;

-- ===== Statystyki =====
create or replace function public.add_play_session(p_version text, p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_min integer := least(1440, greatest(0, coalesce(p_minutes, 0)));
  v_ver text := left(coalesce(nullif(p_version, ''), '?'), 32);
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  update public.profiles set
    playtime_min = playtime_min + v_min,
    launches = launches + 1,
    last_played_at = now(),
    version_stats = jsonb_set(version_stats, array[v_ver], jsonb_build_object(
      'min', coalesce((version_stats -> v_ver ->> 'min')::integer, 0) + v_min,
      'runs', coalesce((version_stats -> v_ver ->> 'runs')::integer, 0) + 1))
  where id = v_uid;
end $$;

-- ===== Kopia modów =====
create table if not exists public.mod_backups (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  game_version text not null check (game_version ~ '^[0-9][0-9.]{0,15}$'),
  loader text check (loader is null or loader in ('fabric', 'forge')),
  mods jsonb not null default '[]'::jsonb check (jsonb_typeof(mods) = 'array' and jsonb_array_length(mods) <= 500 and pg_column_size(mods) < 131072),
  skipped integer not null default 0 check (skipped between 0 and 10000),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_version)
);
alter table public.mod_backups enable row level security;
revoke all on public.mod_backups from public, anon, authenticated;
grant select, insert, update, delete on public.mod_backups to authenticated;
drop policy if exists mod_backups_own on public.mod_backups;
create policy mod_backups_own on public.mod_backups for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Najwyżej 50 kopii (wersji gry) na profil
create or replace function public.limit_mod_backups() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.mod_backups where user_id = new.user_id) >= 50 then raise exception 'too_many_backups'; end if;
  return new;
end $$;
revoke all on function public.limit_mod_backups() from public, anon, authenticated;
drop trigger if exists mod_backups_limit on public.mod_backups;
create trigger mod_backups_limit before insert on public.mod_backups for each row execute function public.limit_mod_backups();

-- ===== Usunięcie profilu (RODO) =====
create or replace function public.delete_my_profile() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  -- konto admina usuwa się tylko ręcznie w Supabase, żeby nie stracić panelu przez przypadek
  if exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'admin_cannot_delete'; end if;
  delete from private.reset_attempts where email = (select lower(email) from auth.users where id = auth.uid());
  delete from auth.users where id = auth.uid();
end $$;

-- ===== Ogłoszenia =====
create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  title text not null check (length(title) between 1 and 80),
  body text not null default '' check (length(body) <= 1000),
  pinned boolean not null default false,
  visible_until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon, authenticated;
grant select on public.announcements to anon, authenticated;
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select to anon, authenticated
  using (visible_until is null or visible_until > now());

-- ===== Pomysły graczy =====
-- Po usunięciu konta pomysł zostaje, ale bez autora (user_id = null)
create table if not exists public.ideas (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  category text not null check (category in ('feature', 'cosmetic', 'bug', 'other')),
  body text not null check (length(body) between 10 and 1000),
  status text not null default 'new' check (status in ('new', 'seen', 'planned', 'done', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists ideas_user_created on public.ideas (user_id, created_at);
alter table public.ideas enable row level security;
revoke all on public.ideas from public, anon, authenticated;
grant select on public.ideas to authenticated;
drop policy if exists ideas_read_own on public.ideas;
create policy ideas_read_own on public.ideas for select to authenticated using (user_id = (select auth.uid()));
-- Od 0.19.0: odpowiedź twórcy dla autora, kiedy zmienił się status albo odpowiedź (updated_at), kiedy autor to zobaczył
-- (seen_at) i czy pomysł został nagrodzony prezentem
alter table public.ideas add column if not exists reply text check (reply is null or length(reply) <= 500);
alter table public.ideas add column if not exists updated_at timestamptz;
alter table public.ideas add column if not exists seen_at timestamptz;
alter table public.ideas add column if not exists rewarded boolean not null default false;

-- Założone kosmetyki (od 0.13.0): {"cape": "<id>"}; zmienia je tylko equip_cosmetic, który sprawdza, czy gracz ma ten przedmiot.
-- Od 0.22.0 także aura (efekt wokół postaci)
alter table public.profiles add column if not exists equipped jsonb not null default '{}'::jsonb;
-- Ustawienia peta (od 0.34.0): tryb fly|shoulder|walk, strona left|right, imię do 16 znaków (widać je nad petem w grze)
alter table public.profiles add column if not exists pet jsonb not null default '{"mode": "fly", "side": "left", "name": ""}'::jsonb;
create or replace function public.equip_cosmetic(p_type text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v jsonb;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  if p_type is null or p_type not in ('cape', 'hat', 'wings', 'aura', 'mask', 'pet', 'tail', 'back') then raise exception 'cosmetic_type_invalid'; end if;
  if p_id is not null and not exists (
    select 1 from public.owned_cosmetics o join public.cosmetics c on c.id = o.cosmetic_id
    where o.user_id = v_uid and o.cosmetic_id = p_id and c.type = p_type) then
    raise exception 'not_owned';
  end if;
  -- peleryna i plecak się wykluczają (od 0.38.0): założenie jednego zdejmuje drugie
  update public.profiles
    set equipped = case when p_id is null then equipped - p_type
      else jsonb_set(equipped - case p_type when 'cape' then 'back' when 'back' then 'cape' else '' end, array[p_type], to_jsonb(p_id)) end
    where id = v_uid returning equipped into v;
  if v is null then raise exception 'no_profile'; end if;
  return v;
end $$;

create or replace function public.set_pet(p_mode text, p_side text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v jsonb;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  if p_mode is null or p_mode not in ('fly', 'shoulder', 'walk') then raise exception 'pet_mode_invalid'; end if;
  if p_side is null or p_side not in ('left', 'right') then raise exception 'pet_side_invalid'; end if;
  if char_length(v_name) > 16 or v_name ~ '[[:cntrl:]]' then raise exception 'pet_name_invalid'; end if;
  update public.profiles set pet = jsonb_build_object('mode', p_mode, 'side', p_side, 'name', v_name)
    where id = v_uid returning pet into v;
  if v is null then raise exception 'no_profile'; end if;
  return v;
end $$;

-- Wysłać pomysł może tylko gracz z profilem, najwyżej 5 na dobę
create or replace function public.submit_idea(p_category text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v bigint;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  -- blokada wiersza profilu: równoległe wysyłki tego samego gracza nie ominą limitu
  perform 1 from public.profiles where id = v_uid for update;
  if not found then raise exception 'no_profile'; end if;
  if private.is_banned(v_uid) then raise exception 'banned'; end if;
  if p_category is null or p_category not in ('feature', 'cosmetic', 'bug', 'other') then raise exception 'idea_category'; end if;
  if length(trim(coalesce(p_body, ''))) < 10 then raise exception 'idea_short'; end if;
  if length(trim(p_body)) > 1000 then raise exception 'idea_long'; end if;
  if (select count(*) from public.ideas where user_id = v_uid and created_at > now() - interval '1 day') >= 5 then raise exception 'idea_limit'; end if;
  insert into public.ideas (user_id, category, body) values (v_uid, p_category, trim(p_body)) returning id into v;
  return v;
end $$;

-- ===== Gracze MiB w grze (od 0.14.0): logo MiB przed nickiem i peleryny innych graczy =====
-- Launcher potwierdza konto Minecrafta tak jak serwer gry: zgłasza się w sesji Mojanga z losowym serverId,
-- a baza pyta Mojanga (hasJoined), czy to konto naprawdę to zrobiło. Token Minecrafta nie trafia do bazy.
-- Potem launcher co kilka minut odświeża obecność swoim tokenem obecności (w bazie tylko jego skrót).
do $$ begin
  create extension if not exists http with schema extensions;
exception when others then
  raise notice 'rozszerzenie http niedostępne: %', sqlerrm;
end $$;
create table if not exists private.mib_players (
  uuid uuid primary key,
  name text not null,
  user_id uuid references auth.users (id) on delete set null,
  token_hash text not null,
  seen_at timestamptz not null default now()
);
create index if not exists mib_players_name on private.mib_players (lower(name));
create table if not exists private.hello_log (at timestamptz not null default now());
alter table private.hello_log add column if not exists ip text not null default '';

-- Potwierdzenie konta u Mojanga (hasJoined) z limitami: {uuid, name} albo {error}. Błędy po zapisie w hello_log są
-- zwracane, nie rzucane — rzucony wyjątek cofnąłby wpis i limit liczyłby tylko udane próby.
create or replace function private.mojang_verify(p_name text, p_server_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_status integer;
  v_body text;
  v_uuid uuid;
  v_name text;
  v_ip text := coalesce(trim(split_part(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ',', 1)), '');
begin
  if p_name is null or p_name !~ '^[A-Za-z0-9_]{1,16}$' then raise exception 'name_invalid'; end if;
  -- dokładnie 32 znaki szesnastkowe, jak losowy serverId launchera (skrót z logowania na zwykły serwer prawie nigdy tak nie wygląda)
  if p_server_id is null or p_server_id !~ '^[0-9a-f]{32}$' then raise exception 'server_id_invalid'; end if;
  -- limity pytań do Mojanga: 120 na minutę dla wszystkich i 10 na minutę z jednego adresu
  delete from private.hello_log where at < now() - interval '1 minute';
  if (select count(*) from private.hello_log) >= 120 then raise exception 'busy'; end if;
  if v_ip <> '' and (select count(*) from private.hello_log where ip = v_ip) >= 10 then raise exception 'busy'; end if;
  insert into private.hello_log (ip) values (v_ip);
  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '2500');
    select r.status, r.content into v_status, v_body
      from extensions.http_get('https://sessionserver.mojang.com/session/minecraft/hasJoined?username=' || p_name || '&serverId=' || p_server_id) r;
    if v_status = 200 then
      v_uuid := (v_body::json ->> 'id')::uuid;
      v_name := v_body::json ->> 'name';
    end if;
  exception when others then
    return json_build_object('error', 'mojang_unavailable');
  end;
  if v_uuid is null or v_name is null then return json_build_object('error', 'not_verified'); end if;
  return json_build_object('uuid', v_uuid, 'name', v_name);
end $$;

-- Wynik: {uuid, name, token} albo {error}
create or replace function public.mib_hello(p_name text, p_server_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v json := private.mojang_verify(p_name, p_server_id);
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if v ->> 'error' is not null then return v; end if;
  delete from private.mib_players where seen_at < now() - interval '30 days';
  insert into private.mib_players (uuid, name, user_id, token_hash, seen_at)
    values ((v ->> 'uuid')::uuid, v ->> 'name', auth.uid(), encode(extensions.digest(v_token, 'sha256'), 'hex'), now())
    on conflict (uuid) do update set name = excluded.name, user_id = excluded.user_id, token_hash = excluded.token_hash, seen_at = now();
  return json_build_object('uuid', v ->> 'uuid', 'name', v ->> 'name', 'token', v_token);
end $$;

-- ===== Profil MiB z konta Minecraft (od 0.26.0) =====
-- Profil dla konta Minecraft: nick z Minecrafta, a gdy jest zajęty (albo krótszy niż 3 znaki) — z dopiskiem _1, _2…
create or replace function private.mc_make_profile(p_uid uuid, p_uuid uuid, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_base text;
  v_nick text;
  i integer := 0;
begin
  if p_uuid is null or p_name is null or p_name !~ '^[A-Za-z0-9_]{1,16}$' then raise exception 'name_invalid'; end if;
  if exists (select 1 from public.profiles where mc_uuid = p_uuid) then raise exception 'mc_taken'; end if;
  v_base := case when length(p_name) < 3 then rpad(p_name, 3, '_') else p_name end;
  v_nick := v_base;
  while exists (select 1 from public.profiles where lower(nick) = lower(v_nick)) loop
    i := i + 1;
    v_nick := left(v_base, 15 - length(i::text)) || '_' || i;
  end loop;
  perform private.make_profile(p_uid, v_nick);
  update public.profiles set mc_uuid = p_uuid, mc_name = p_name, mc_auto = true where id = p_uid;
  return v_nick;
end $$;

-- Dla funkcji mc-login (tylko klucz serwisowy): konto MiB połączone z kontem Minecraft {user_id, email} albo null;
-- przy okazji zapisuje nowy nick z Minecrafta (gracz mógł go zmienić)
create or replace function public.mc_account(p_uuid uuid, p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_email text;
begin
  select p.id, u.email into v_id, v_email from public.profiles p join auth.users u on u.id = p.id where p.mc_uuid = p_uuid;
  if v_id is null then return null; end if;
  if p_name ~ '^[A-Za-z0-9_]{1,16}$' then update public.profiles set mc_name = p_name where id = v_id and mc_name is distinct from p_name; end if;
  return json_build_object('user_id', v_id, 'email', v_email);
end $$;

-- Gracz z profilem na e-mail łączy go ze swoim kontem Minecraft (launcher potwierdza je u Mojanga jak przy mib_hello):
-- {ok, name} albo {error}: mc_taken — to konto Minecraft ma już inny profil MiB, mc_other — profil ma już inne konto.
-- Pusty profil założony samym kontem Minecraft (bez kosmetyków i znajomych, np. na drugim komputerze, zanim gracz
-- zalogował się tam e-mailem) jest usuwany, a konto Minecraft przechodzi do profilu e-mail.
create or replace function public.link_minecraft(p_name text, p_server_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v json;
  v_uuid uuid;
  v_other uuid;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then raise exception 'no_profile'; end if;
  v := private.mojang_verify(p_name, p_server_id);
  if v ->> 'error' is not null then return v; end if;
  v_uuid := (v ->> 'uuid')::uuid;
  if exists (select 1 from public.profiles where id = v_uid and mc_uuid is not null and mc_uuid <> v_uuid) then return json_build_object('error', 'mc_other'); end if;
  select id into v_other from public.profiles where mc_uuid = v_uuid and id <> v_uid;
  if v_other is not null then
    if not exists (select 1 from public.profiles where id = v_other and mc_auto)
      or exists (select 1 from public.owned_cosmetics where user_id = v_other)
      or exists (select 1 from private.friends where v_other in (from_id, to_id))
      or exists (select 1 from private.admins where user_id = v_other) then
      return json_build_object('error', 'mc_taken');
    end if;
    delete from auth.users where id = v_other;
  end if;
  update public.profiles set mc_uuid = v_uuid, mc_name = v ->> 'name' where id = v_uid;
  return json_build_object('ok', true, 'name', v ->> 'name');
end $$;

-- Gra dalej działa (p_online) albo została zamknięta; false = zły token (konto zgłoszone od nowa, np. z innego komputera)
create or replace function public.mib_ping(p_uuid uuid, p_token text, p_online boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.mib_players set seen_at = case when p_online then now() else now() - interval '1 hour' end
    where uuid = p_uuid and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  return found;
end $$;

-- Którzy z podanych graczy grają teraz w MiB (sygnał w ostatnich 10 minutach) i jakie kosmetyki mają założone
-- (tylko te, które naprawdę mają). Nicki są dla serwerów bez kont Microsoft (tam UUID gracza w grze jest inny niż prawdziwy).
-- Zbanowanych (od 0.20.0) nie ma na liście: bez logo MiB i kosmetyków w grze.
-- Od 0.15.0 także czapka i skrzydła, od 0.22.0 aura: inny wynik funkcji, więc najpierw stara wersja znika.
drop function if exists public.mib_who(uuid[], text[]);
-- Od 0.34.0 także pet, ogon, plecak i ustawienia peta (tryb, strona, imię) — gracz widzi peta innych tak, jak go ustawili
create or replace function public.mib_who(p_ids uuid[], p_names text[])
returns table (uuid uuid, name text, cape text, hat text, wings text, aura text, mask text, pet text, tail text, back text, pet_mode text, pet_side text, pet_name text)
language sql stable security definer set search_path = '' as $$
  select m.uuid, m.name,
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'cape')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'hat')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'wings')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'aura')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'mask')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'pet')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'tail')),
    (select o.cosmetic_id from public.owned_cosmetics o where o.user_id = m.user_id and o.cosmetic_id = (p.equipped ->> 'back')),
    p.pet ->> 'mode', p.pet ->> 'side', nullif(p.pet ->> 'name', '')
  from private.mib_players m left join public.profiles p on p.id = m.user_id
  where m.seen_at > now() - interval '10 minutes' and p.banned_at is null
    and (m.uuid = any ((coalesce(p_ids, '{}'::uuid[]))[1:200])
      or lower(m.name) = any (select lower(x) from unnest((coalesce(p_names, '{}'::text[]))[1:200]) x));
$$;

-- ===== Znajomi (od 0.15.0) =====
-- Zaproszenie to wiersz (od, do); po przyjęciu accepted = true. Jedna para graczy ma najwyżej jeden wiersz.
-- Obecność (launcher, gra, wersja, serwer) widzą tylko przyjęci znajomi.
create table if not exists private.friends (
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists friends_to on private.friends (to_id);
create unique index if not exists friends_pair on private.friends (least(from_id, to_id), greatest(from_id, to_id));
-- Launcher wysyła obecność co 2 minuty; starsza niż 5 minut znaczy offline
create table if not exists private.presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  seen_at timestamptz not null default now(),
  playing boolean not null default false,
  version text,
  server text
);

-- Profil po nicku albo numerze (MIB-000123, 123); nick ma pierwszeństwo
create or replace function private.friend_target(p_who text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles
  where lower(nick) = lower(trim(p_who))
     or num = case when trim(p_who) ~* '^(mib-?)?[0-9]{1,12}$' then regexp_replace(trim(p_who), '[^0-9]', '', 'g')::bigint end
  order by lower(nick) = lower(trim(p_who)) desc
  limit 1;
$$;

-- Wynik: 'sent' (zaproszenie wysłane) albo 'accepted' (ta osoba już zaprosiła nas — teraz jesteście znajomymi)
create or replace function public.friend_request(p_who text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_to uuid;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if length(trim(coalesce(p_who, ''))) not between 1 and 20 then raise exception 'friend_not_found'; end if;
  v_to := private.friend_target(p_who);
  if v_to is null then raise exception 'friend_not_found'; end if;
  if v_to = v_me then raise exception 'friend_self'; end if;
  if private.is_blocked(v_me, v_to) then raise exception 'friend_blocked'; end if;
  update private.friends set accepted = true where from_id = v_to and to_id = v_me and not accepted;
  if found then return 'accepted'; end if;
  if exists (select 1 from private.friends where least(from_id, to_id) = least(v_me, v_to) and greatest(from_id, to_id) = greatest(v_me, v_to)) then
    raise exception 'friend_exists';
  end if;
  if (select count(*) from private.friends where from_id = v_me or to_id = v_me) >= 200
    or (select count(*) from private.friends where from_id = v_me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'friend_limit';
  end if;
  insert into private.friends (from_id, to_id) values (v_me, v_to);
  return 'sent';
exception when unique_violation then
  raise exception 'friend_exists';
end $$;

-- Przyjęcie albo odrzucenie zaproszenia od p_from
create or replace function public.friend_answer(p_from uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if p_accept then
    if private.is_banned(v_me) then raise exception 'banned'; end if;
    update private.friends set accepted = true where from_id = p_from and to_id = v_me and not accepted;
  else
    delete from private.friends where from_id = p_from and to_id = v_me and not accepted;
  end if;
  if not found then raise exception 'friend_missing'; end if;
end $$;

-- Usunięcie znajomego albo anulowanie wysłanego zaproszenia
create or replace function public.friend_remove(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  delete from private.friends where (from_id = v_me and to_id = p_user) or (from_id = p_user and to_id = v_me and accepted);
  -- bez znajomości nie ma rozmowy: wiadomości tej pary znikają
  delete from private.friend_messages where (from_id = v_me and to_id = p_user) or (from_id = p_user and to_id = v_me);
end $$;

-- Znajomi i zaproszenia; status: game (w grze), launcher, offline — tylko u przyjętych znajomych. Od 0.38.0 także nazwa
-- konta Minecraft przyjętego znajomego (główka skina przy nicku w launcherze)
drop function if exists public.friends_list();
-- (od 1.2.0 nowsza wersja z polem verified niżej, w „Znajomi i bezpieczeństwo”; drop, bo ponowne uruchomienie zmienia typ wyniku)
drop function if exists public.friends_list();
create or replace function public.friends_list()
returns table (id uuid, nick text, num bigint, state text, status text, version text, server text, seen_at timestamptz, mc_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nick, p.num,
    case when f.accepted then 'friend' when f.from_id = (select auth.uid()) then 'outgoing' else 'incoming' end,
    case when not f.accepted then null
         when pr.seen_at > now() - interval '5 minutes' then case when pr.playing then 'game' else 'launcher' end
         else 'offline' end,
    case when f.accepted and pr.playing and pr.seen_at > now() - interval '5 minutes' then pr.version end,
    case when f.accepted and pr.playing and pr.seen_at > now() - interval '5 minutes' then pr.server end,
    case when f.accepted then pr.seen_at end,
    case when f.accepted then p.mc_name end
  from private.friends f
  join public.profiles p on p.id = case when f.from_id = (select auth.uid()) then f.to_id else f.from_id end
  left join private.presence pr on pr.user_id = p.id
  where f.from_id = (select auth.uid()) or f.to_id = (select auth.uid())
  order by f.accepted, p.nick;
$$;

-- Obecność z launchera: gra działa (wersja, adres serwera albo null) albo sam launcher. Od 0.20.0 p_hidden (tryb
-- niewidoczny) i ban: znajomi widzą offline, jak po zamknięciu launchera. Każdy sygnał liczy się też do dziennej
-- aktywności (wykres w panelu admina; tylko liczby, bez nicków).
drop function if exists public.presence_ping(boolean, text, text);
create or replace function public.presence_ping(p_playing boolean, p_version text, p_server text, p_hidden boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  insert into private.activity (day, user_id, played) values (private.today(), v_me, coalesce(p_playing, false))
    on conflict (day, user_id) do update set played = private.activity.played or excluded.played;
  if coalesce(p_hidden, false) or private.is_banned(v_me) then
    delete from private.presence where user_id = v_me;
    return;
  end if;
  insert into private.presence (user_id, seen_at, playing, version, server)
    values (v_me, now(), coalesce(p_playing, false),
      case when p_version ~ '^[0-9][0-9.]{0,15}$' then p_version end,
      case when coalesce(p_playing, false) and p_server ~ '^[A-Za-z0-9._:-]{1,100}$' then lower(p_server) end)
    on conflict (user_id) do update set seen_at = excluded.seen_at, playing = excluded.playing, version = excluded.version, server = excluded.server;
end $$;

-- Launcher zamknięty: od razu offline
create or replace function public.presence_leave() returns void
language sql security definer set search_path = '' as $$
  delete from private.presence where user_id = (select auth.uid());
$$;

-- Gracze MiB online na stronie głównej launchera (od 1.2.0): same liczby, bez logowania (obecność z ostatnich 5 minut,
-- bez trybu niewidocznego — on usuwa wpis z private.presence)
create or replace function public.mib_online() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'online', (select count(*) from private.presence where seen_at > now() - interval '5 minutes')::int,
    'playing', (select count(*) from private.presence where seen_at > now() - interval '5 minutes' and playing)::int);
$$;
revoke all on function public.mib_online() from public;
grant execute on function public.mib_online() to anon, authenticated;

-- Zaproszenie znajomego do gry (od 0.16.0): na serwer, na którym zapraszający gra teraz (z jego obecności, więc tylko
-- gdy pokazuje serwer znajomym). Jedno zaproszenie na parę; ponowne je odświeża. Zaproszenie widać przez 10 minut.
create table if not exists private.game_invites (
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  server text not null,
  version text not null,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id)
);
create index if not exists game_invites_to on private.game_invites (to_id, created_at);

create or replace function public.game_invite(p_user uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_server text;
  v_version text;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if not exists (select 1 from private.friends where accepted
                 and ((from_id = v_me and to_id = p_user) or (from_id = p_user and to_id = v_me))) then
    raise exception 'invite_not_friend';
  end if;
  select server, version into v_server, v_version from private.presence
    where user_id = v_me and playing and seen_at > now() - interval '5 minutes';
  if v_server is null or v_version is null then raise exception 'invite_no_server'; end if;
  if (select count(*) from private.game_invites where from_id = v_me and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'invite_limit';
  end if;
  insert into private.game_invites (from_id, to_id, server, version) values (v_me, p_user, v_server, v_version)
    on conflict (from_id, to_id) do update set server = excluded.server, version = excluded.version, created_at = now();
  return json_build_object('server', v_server, 'version', v_version);
end $$;

-- Zaproszenia do mnie z ostatnich 10 minut (tylko od obecnych znajomych)
create or replace function public.game_invites_list()
returns table (from_id uuid, nick text, server text, version text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.from_id, p.nick, i.server, i.version, i.created_at
  from private.game_invites i join public.profiles p on p.id = i.from_id
  where i.to_id = (select auth.uid()) and i.created_at > now() - interval '10 minutes'
    and exists (select 1 from private.friends f where f.accepted
                and ((f.from_id = i.from_id and f.to_id = i.to_id) or (f.from_id = i.to_id and f.to_id = i.from_id)))
  order by i.created_at desc;
$$;

-- Zaproszenie przyjęte albo odrzucone: znika
create or replace function public.game_invite_dismiss(p_from uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.game_invites where to_id = (select auth.uid()) and from_id = p_from;
$$;

-- ===== Wiadomości do znajomych (od 0.17.0) =====
-- Rozmowa dwóch przyjętych znajomych (launcher i menu w grze). Wiadomość ma 1–500 znaków w jednej linii; po 30 dniach
-- znika, a usunięcie ze znajomych kasuje całą rozmowę. Czytać ją mogą tylko te dwie osoby (przez funkcje poniżej).
create table if not exists private.friend_messages (
  id bigint generated always as identity primary key,
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (from_id <> to_id)
);
create index if not exists friend_messages_pair on private.friend_messages (least(from_id, to_id), greatest(from_id, to_id), id);
create index if not exists friend_messages_to on private.friend_messages (to_id, read_at);
create index if not exists friend_messages_from on private.friend_messages (from_id, created_at);

create or replace function private.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.friends where accepted and ((from_id = a and to_id = b) or (from_id = b and to_id = a)));
$$;

-- Wysłanie wiadomości: znaki sterujące i kody kolorów Minecrafta (§) znikają; najwyżej 20 na minutę i 1000 na dobę
create or replace function public.message_send(p_to uuid, p_body text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_body text := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '§.?', '', 'g'), '[[:cntrl:]]+', ' ', 'g'));
  v_id bigint;
  v_at timestamptz;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if p_to is null or not private.are_friends(v_me, p_to) then raise exception 'message_not_friend'; end if;
  if length(v_body) = 0 then raise exception 'message_empty'; end if;
  if length(v_body) > 500 then raise exception 'message_long'; end if;
  if (select count(*) from private.friend_messages where from_id = v_me and created_at > now() - interval '1 minute') >= 20
    or (select count(*) from private.friend_messages where from_id = v_me and created_at > now() - interval '1 day') >= 1000 then
    raise exception 'message_limit';
  end if;
  delete from private.friend_messages where created_at < now() - interval '30 days'
    and ((from_id = v_me and to_id = p_to) or (from_id = p_to and to_id = v_me));
  insert into private.friend_messages (from_id, to_id, body) values (v_me, p_to, v_body) returning id, created_at into v_id, v_at;
  return json_build_object('id', v_id, 'created_at', v_at);
end $$;

-- Rozmowa ze znajomym: ostatnie 50 wiadomości (albo 50 przed p_before), od najstarszej (od 1.2.0 z odpowiedziami i reakcjami niżej)
drop function if exists public.messages_with(uuid, bigint);
create or replace function public.messages_with(p_user uuid, p_before bigint default null)
returns table (id bigint, mine boolean, body text, created_at timestamptz, read boolean)
language sql stable security definer set search_path = '' as $$
  select x.id, x.mine, x.body, x.created_at, x.read from (
    select m.id, m.from_id = (select auth.uid()) as mine, m.body, m.created_at, m.read_at is not null as read
    from private.friend_messages m
    where private.are_friends((select auth.uid()), p_user)
      and ((m.from_id = (select auth.uid()) and m.to_id = p_user) or (m.from_id = p_user and m.to_id = (select auth.uid())))
      and m.created_at > now() - interval '30 days'
      and (p_before is null or m.id < p_before)
    order by m.id desc limit 50) x
  order by x.id;
$$;

-- Rozmowa otwarta: wiadomości od tej osoby są przeczytane
create or replace function public.messages_read(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update private.friend_messages set read_at = now()
  where to_id = (select auth.uid()) and from_id = p_user and read_at is null;
$$;

-- Nieprzeczytane wiadomości od znajomych: ile od kogo i ostatnia (do licznika i powiadomień)
create or replace function public.messages_unread()
returns table (from_id uuid, nick text, unread bigint, last_id bigint, last_body text, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.from_id, p.nick, count(*), max(m.id), (array_agg(m.body order by m.id desc))[1], max(m.created_at)
  from private.friend_messages m join public.profiles p on p.id = m.from_id
  where m.to_id = (select auth.uid()) and m.read_at is null and m.created_at > now() - interval '30 days'
    and private.are_friends(m.to_id, m.from_id)
  group by m.from_id, p.nick
  order by max(m.id) desc;
$$;

-- ===== Prezenty od MiB (od 0.19.0) =====
-- Admin wysyła graczowi kosmetyk z wiadomością (np. nagroda za znaleziony błąd). Kosmetyk trafia na profil dopiero
-- po „Odbierz” w launcherze. Nagrodzone zgłoszenia błędów liczą się do odznaki Łowca błędów (profiles.bugs_found).
create table if not exists private.gifts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  cosmetic_id text not null references public.cosmetics (id) on delete cascade,
  message text check (message is null or length(message) <= 200),
  idea_id bigint,
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
create index if not exists gifts_user on private.gifts (user_id, claimed_at);
alter table public.profiles add column if not exists bugs_found integer not null default 0;
-- prezent kupiony przez znajomego za MiB Coins (od 0.24.0); null = prezent od MiB
alter table private.gifts add column if not exists from_user uuid references public.profiles (id) on delete set null;

-- Nieodebrane prezenty gracza (najstarszy pierwszy) z teksturą do podglądu; bug = nagroda za zgłoszony błąd;
-- from_nick = znajomy, który kupił prezent (od 0.24.0, stąd drop: zmienia się wynik)
drop function if exists public.my_gifts();
create or replace function public.my_gifts()
returns table (id bigint, cosmetic_id text, name text, type text, texture text, message text, bug boolean, created_at timestamptz, from_nick text)
language sql stable security definer set search_path = '' as $$
  select g.id, c.id, c.name, c.type, c.texture, g.message,
    exists (select 1 from public.ideas i where i.id = g.idea_id and i.category = 'bug'), g.created_at, f.nick
  from private.gifts g join public.cosmetics c on c.id = g.cosmetic_id
    left join public.profiles f on f.id = g.from_user
  where g.user_id = (select auth.uid()) and g.claimed_at is null
  order by g.id;
$$;

-- Odebranie prezentu: kosmetyk na profil (gdy gracz już go ma, zostaje jak był); wynik to id kosmetyku
create or replace function public.claim_gift(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_cos text;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  update private.gifts set claimed_at = now() where id = p_id and user_id = v_me and claimed_at is null returning cosmetic_id into v_cos;
  if v_cos is null then raise exception 'gift_missing'; end if;
  insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_me, v_cos, 'gift') on conflict do nothing;
  return v_cos;
end $$;

-- Zmiany w moich pomysłach od ostatniego obejrzenia (status albo odpowiedź twórcy): powiadomienia i kropka przy Pomysły
create or replace function public.ideas_updates()
returns table (id bigint, body text, status text, reply text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.body, i.status, i.reply, i.updated_at from public.ideas i
  where i.user_id = (select auth.uid()) and i.updated_at is not null and (i.seen_at is null or i.seen_at < i.updated_at)
  order by i.updated_at desc;
$$;

-- Gracz otworzył Pomysły: zmiany są obejrzane
create or replace function public.ideas_seen() returns void
language sql security definer set search_path = '' as $$
  update public.ideas set seen_at = now()
  where user_id = (select auth.uid()) and updated_at is not null and (seen_at is null or seen_at < updated_at);
$$;

-- ===== Bezpieczeństwo (od 0.20.0): blokowanie, zgłoszenia, ostrzeżenia i ban =====
-- Zablokowanie kończy znajomość, zaproszenia i rozmowę, a zablokowany nie zaprosi już do znajomych. Zgłoszenie
-- wiadomości zapisuje jej kopię z kilkoma poprzednimi (rozmowa może potem zniknąć). Admin daje ostrzeżenia; czwarte
-- to ban: bez wiadomości, znajomych, zaproszeń, pomysłów, obecności i logo MiB z kosmetykami w grze.
create table if not exists private.blocks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id),
  check (user_id <> blocked_id)
);
create index if not exists blocks_blocked on private.blocks (blocked_id);
create table if not exists private.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid references public.profiles (id) on delete set null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  message_id bigint,
  reason text not null check (reason in ('insult', 'spam', 'scam', 'other')),
  note text check (note is null or length(note) <= 300),
  messages jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'warned', 'banned', 'dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists reports_status on private.reports (status, created_at);
create unique index if not exists reports_once on private.reports (reporter_id, message_id) where message_id is not null;
-- Ostrzeżenie widzi gracz w launcherze (num = które z kolei: 1–4)
create table if not exists private.warnings (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  num integer not null,
  reason text not null check (length(reason) between 1 and 300),
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists warnings_user on private.warnings (user_id, seen_at);

create or replace function private.is_banned(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p and banned_at is not null);
$$;
create or replace function private.is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.blocks where (user_id = a and blocked_id = b) or (user_id = b and blocked_id = a));
$$;

create or replace function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if p_user is null or p_user = v_me or not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if (select count(*) from private.blocks where user_id = v_me) >= 500 then raise exception 'block_limit'; end if;
  insert into private.blocks (user_id, blocked_id) values (v_me, p_user) on conflict do nothing;
  delete from private.friends where (from_id = v_me and to_id = p_user) or (from_id = p_user and to_id = v_me);
  delete from private.game_invites where (from_id = v_me and to_id = p_user) or (from_id = p_user and to_id = v_me);
  delete from private.friend_messages where (from_id = v_me and to_id = p_user) or (from_id = p_user and to_id = v_me);
end $$;

create or replace function public.unblock_user(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.blocks where user_id = (select auth.uid()) and blocked_id = p_user;
$$;

create or replace function public.blocked_list()
returns table (id uuid, nick text, num bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nick, p.num, b.created_at from private.blocks b join public.profiles p on p.id = b.blocked_id
  where b.user_id = (select auth.uid()) order by b.created_at desc;
$$;

-- Zgłoszenie gracza; p_message = wiadomość od niego do mnie (kopia 10 ostatnich wiadomości rozmowy do niej włącznie).
-- Najwyżej 10 zgłoszeń na dobę, jedna wiadomość zgłoszona raz.
create or replace function public.report_user(p_user uuid, p_message bigint, p_reason text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_msgs jsonb := '[]'::jsonb;
  v_id bigint;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if p_user is null or p_user = v_me or not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if p_reason is null or p_reason not in ('insult', 'spam', 'scam', 'other') then raise exception 'report_reason'; end if;
  if v_note is not null and length(v_note) > 300 then raise exception 'report_long'; end if;
  if (select count(*) from private.reports where reporter_id = v_me and created_at > now() - interval '1 day') >= 10 then raise exception 'report_limit'; end if;
  if p_message is not null then
    if not exists (select 1 from private.friend_messages where id = p_message and from_id = p_user and to_id = v_me) then raise exception 'report_message_missing'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('from', x.nick, 'body', x.body, 'at', x.created_at, 'reported', x.id = p_message) order by x.id), '[]'::jsonb) into v_msgs
    from (select m.id, p.nick, m.body, m.created_at from private.friend_messages m join public.profiles p on p.id = m.from_id
          where ((m.from_id = v_me and m.to_id = p_user) or (m.from_id = p_user and m.to_id = v_me)) and m.id <= p_message
          order by m.id desc limit 10) x;
  end if;
  insert into private.reports (reporter_id, user_id, message_id, reason, note, messages) values (v_me, p_user, p_message, p_reason, v_note, v_msgs) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'report_exists';
end $$;

-- Ostrzeżenia, których gracz jeszcze nie widział (okno w launcherze), i ich obejrzenie
create or replace function public.my_warnings()
returns table (id bigint, num integer, reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.id, w.num, w.reason, w.created_at from private.warnings w
  where w.user_id = (select auth.uid()) and w.seen_at is null order by w.id;
$$;
create or replace function public.warnings_seen() returns void
language sql security definer set search_path = '' as $$
  update private.warnings set seen_at = now() where user_id = (select auth.uid()) and seen_at is null;
$$;

-- ===== Osiągnięcia i karta znajomego (od 0.20.0) =====
-- Liczby do osiągnięć (launcher liczy z nich odznaki). Cudzą kartę widzi tylko znajomy: z nazwą konta Minecraft
-- (do skina) i założonymi kosmetykami z teksturami.
-- Wizytówka profilu (od 1.1.0): opis do 120 znaków i ulubiony serwer, widoczne na karcie u znajomych (zmiana tylko przez
-- set_profile_card); u zbanowanego karta ich nie pokazuje, admin może je wyczyścić (admin_clear_card)
alter table public.profiles add column if not exists bio text check (bio is null or char_length(bio) <= 120);
alter table public.profiles add column if not exists fav_server text check (fav_server is null or char_length(fav_server) <= 60);
create or replace function public.profile_card(p_user uuid default null) returns json
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v uuid := coalesce(p_user, auth.uid());
  p public.profiles;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if v <> v_me and not private.are_friends(v_me, v) then raise exception 'not_friend'; end if;
  select * into p from public.profiles where id = v;
  if not found then raise exception 'player_missing'; end if;
  return json_build_object(
    'id', p.id, 'nick', p.nick, 'num', p.num, 'founder', p.founder, 'created_at', p.created_at, 'bugs_found', p.bugs_found,
    'playtime_min', p.playtime_min, 'launches', p.launches, 'versions', (select count(*) from jsonb_object_keys(p.version_stats)),
    'friends', (select count(*) from private.friends where accepted and (from_id = v or to_id = v)),
    'ideas', (select count(*) from public.ideas where user_id = v),
    'ideas_done', (select count(*) from public.ideas where user_id = v and status = 'done'),
    'owned', (select count(*) from public.owned_cosmetics where user_id = v),
    'bio', case when private.is_banned(v) then null else p.bio end, 'fav_server', case when private.is_banned(v) then null else p.fav_server end,
    'mc_name', case when v <> v_me then (select name from private.mib_players where user_id = v order by seen_at desc limit 1) end,
    'verified', private.verified(v),
    'equipped', case when v = v_me then '[]'::json else (
      select coalesce(json_agg(json_build_object('type', c.type, 'id', c.id, 'name', c.name, 'texture', c.texture)), '[]'::json)
      from jsonb_each_text(p.equipped) e join public.cosmetics c on c.id = e.value and c.type = e.key
      where exists (select 1 from public.owned_cosmetics o where o.user_id = v and o.cosmetic_id = c.id)) end);
end $$;

create or replace function public.set_profile_card(p_bio text, p_server text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  b text := nullif(regexp_replace(btrim(coalesce(p_bio, '')), '\s+', ' ', 'g'), '');
  s text := nullif(lower(btrim(coalesce(p_server, ''))), '');
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if b is not null and (char_length(b) > 120 or b ~ '[[:cntrl:]]') then raise exception 'bio_invalid'; end if;
  if s is not null and (char_length(s) > 60 or s !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$') then raise exception 'server_invalid'; end if;
  update public.profiles set bio = b, fav_server = s where id = v_me;
  if not found then raise exception 'no_profile'; end if;
  return json_build_object('bio', b, 'fav_server', s);
end $$;
revoke all on function public.set_profile_card(text, text) from public, anon;
grant execute on function public.set_profile_card(text, text) to authenticated;
create or replace function public.admin_clear_card(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update public.profiles set bio = null, fav_server = null where id = p_user;
  if not found then raise exception 'player_missing'; end if;
end $$;

-- ===== Raport awarii do twórcy (od 0.20.0) =====
-- Po awarii gry gracz wysyła zgłoszenie błędu z raportem (launcher usuwa z niego tokeny i ścieżki z nazwą konta systemu)
alter table public.ideas add column if not exists details text check (details is null or length(details) <= 20000);
create or replace function public.submit_crash(p_body text, p_details text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v bigint;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  perform 1 from public.profiles where id = v_uid for update;
  if not found then raise exception 'no_profile'; end if;
  if private.is_banned(v_uid) then raise exception 'banned'; end if;
  if length(trim(coalesce(p_body, ''))) not between 10 and 1000 then raise exception 'idea_short'; end if;
  if length(coalesce(p_details, '')) > 20000 then raise exception 'crash_long'; end if;
  if (select count(*) from public.ideas where user_id = v_uid and created_at > now() - interval '1 day') >= 5 then raise exception 'idea_limit'; end if;
  insert into public.ideas (user_id, category, body, details) values (v_uid, 'bug', trim(p_body), nullif(p_details, '')) returning id into v;
  return v;
end $$;

-- ===== Głosowanie na pomysły (od 0.21.0) =====
-- Gracze widzą pomysły innych (bez zgłoszeń błędów, odrzuconych i od zbanowanych) i dają im głos: jeden na pomysł,
-- nie na własny. Twórca widzi liczbę głosów w panelu admina.
create table if not exists private.idea_votes (
  idea_id bigint not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (idea_id, user_id)
);
create index if not exists idea_votes_user on private.idea_votes (user_id);

create or replace function private.idea_public(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ideas i join public.profiles p on p.id = i.user_id
                 where i.id = p_id and i.category <> 'bug' and i.status <> 'rejected' and p.banned_at is null);
$$;

-- p_sort: 'top' (najwięcej głosów) albo 'new' (najnowsze); 100 pomysłów
create or replace function public.ideas_public(p_sort text)
returns table (id bigint, nick text, category text, body text, status text, reply text, votes integer, voted boolean, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, p.nick, i.category, i.body, i.status, i.reply,
    (select count(*) from private.idea_votes v where v.idea_id = i.id)::integer,
    exists (select 1 from private.idea_votes v where v.idea_id = i.id and v.user_id = (select auth.uid())),
    i.user_id = (select auth.uid()), i.created_at
  from public.ideas i join public.profiles p on p.id = i.user_id
  where (select auth.uid()) is not null and i.category <> 'bug' and i.status <> 'rejected' and p.banned_at is null
  order by case when p_sort = 'new' then 0 else (select count(*) from private.idea_votes v where v.idea_id = i.id) end desc, i.created_at desc
  limit 100;
$$;

-- Głos (p_on = true) albo jego cofnięcie; wynik to liczba głosów na pomysł
create or replace function public.idea_vote(p_id bigint, p_on boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if not private.idea_public(p_id) then raise exception 'idea_missing'; end if;
  if exists (select 1 from public.ideas where id = p_id and user_id = v_me) then raise exception 'idea_own'; end if;
  if coalesce(p_on, true) then
    insert into private.idea_votes (idea_id, user_id) values (p_id, v_me) on conflict do nothing;
  else
    delete from private.idea_votes where idea_id = p_id and user_id = v_me;
  end if;
  return (select count(*) from private.idea_votes where idea_id = p_id);
end $$;

-- ===== Dzienna aktywność (od 0.20.0): wykres graczy w panelu admina =====
create or replace function private.today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Warsaw')::date;
$$;
create table if not exists private.activity (
  day date not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  played boolean not null default false,
  primary key (day, user_id)
);

-- Ważna aktualność (od 0.20.0): okno, które każdy gracz zobaczy raz (w launcherze i powiadomienie w grze)
alter table public.announcements add column if not exists popup boolean not null default false;

-- ===== Party (od 0.38.0) =====
-- Grupa do 8 osób. Lider zaprasza znajomych (party zakłada się samo przy pierwszym zaproszeniu), członkowie widzą się
-- nawzajem (obecność, serwer i wersja, jak znajomi), a gdy lider gra na serwerze, reszta dostaje w launcherze „Dołącz”.
-- Czat party: 1–300 znaków, wiadomości z 2 dni. Lider, który odchodzi, oddaje party najdłużej obecnemu członkowi.
create table if not exists private.parties (
  id bigserial primary key,
  leader uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists private.party_members (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  party_id bigint not null references private.parties (id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index if not exists party_members_party on private.party_members (party_id);
create table if not exists private.party_invites (
  party_id bigint not null references private.parties (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  from_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (party_id, to_id)
);
create table if not exists private.party_messages (
  id bigserial primary key,
  party_id bigint not null references private.parties (id) on delete cascade,
  from_id uuid references public.profiles (id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists party_messages_party on private.party_messages (party_id, id);

create or replace function private.my_party(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select party_id from private.party_members where user_id = p_user;
$$;

-- Wyjście z party (też wyrzucenie): lider oddaje party najdłużej obecnemu; ostatni gasi światło
create or replace function private.party_drop(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_party bigint := private.my_party(p_user);
  v_next uuid;
begin
  if v_party is null then return; end if;
  delete from private.party_members where user_id = p_user;
  select user_id into v_next from private.party_members where party_id = v_party order by joined_at, user_id limit 1;
  if v_next is null then
    delete from private.parties where id = v_party;
  elsif (select leader from private.parties where id = v_party) = p_user then
    update private.parties set leader = v_next where id = v_party;
  end if;
end $$;

-- Zaproszenie znajomego: tylko lider (bez party zakłada je); razem z zaproszonymi najwyżej 8 osób. Wynik: id party
create or replace function public.party_invite(p_user uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_party bigint;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if p_user is null or p_user = v_me or not private.are_friends(v_me, p_user) or private.is_banned(p_user) then raise exception 'party_not_friend'; end if;
  v_party := private.my_party(v_me);
  if v_party is null then
    insert into private.parties (leader) values (v_me) returning id into v_party;
    insert into private.party_members (user_id, party_id) values (v_me, v_party);
  elsif (select leader from private.parties where id = v_party) <> v_me then
    raise exception 'party_not_leader';
  end if;
  if exists (select 1 from private.party_members where user_id = p_user and party_id = v_party) then raise exception 'party_already'; end if;
  delete from private.party_invites where created_at < now() - interval '1 day';
  if (select count(*) from private.party_members where party_id = v_party)
     + (select count(*) from private.party_invites where party_id = v_party and to_id <> p_user) >= 8 then
    raise exception 'party_full';
  end if;
  insert into private.party_invites (party_id, to_id, from_id) values (v_party, p_user, v_me)
    on conflict (party_id, to_id) do update set from_id = excluded.from_id, created_at = now();
  return v_party;
end $$;

-- Zaproszenia do party dla mnie (z dnia)
create or replace function public.party_invites()
returns table (party_id bigint, from_nick text, leader_nick text, members bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.party_id, f.nick, l.nick, (select count(*) from private.party_members m where m.party_id = i.party_id), i.created_at
  from private.party_invites i
  join private.parties p on p.id = i.party_id
  join public.profiles f on f.id = i.from_id
  join public.profiles l on l.id = p.leader
  where i.to_id = (select auth.uid()) and i.created_at > now() - interval '1 day'
  order by i.created_at desc;
$$;

-- Odpowiedź na zaproszenie: przyjęcie wyprowadza z poprzedniego party. Wynik: 'joined' albo 'declined'
create or replace function public.party_answer(p_party bigint, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from private.party_invites where party_id = p_party and to_id = v_me and created_at > now() - interval '1 day') then
    raise exception 'party_invite_missing';
  end if;
  delete from private.party_invites where party_id = p_party and to_id = v_me;
  if not coalesce(p_accept, false) then return 'declined'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if (select count(*) from private.party_members where party_id = p_party) >= 8 then raise exception 'party_full'; end if;
  if private.my_party(v_me) is distinct from p_party then perform private.party_drop(v_me); end if;
  insert into private.party_members (user_id, party_id) values (v_me, p_party) on conflict (user_id) do nothing;
  return 'joined';
end $$;

create or replace function public.party_leave() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  perform private.party_drop(auth.uid());
end $$;

-- Wyrzucenie z party: tylko lider, nie siebie
create or replace function public.party_kick(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_party bigint := private.my_party(auth.uid());
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if v_party is null or (select leader from private.parties where id = v_party) <> v_me then raise exception 'party_not_leader'; end if;
  if p_user = v_me or private.my_party(p_user) is distinct from v_party then raise exception 'party_not_member'; end if;
  perform private.party_drop(p_user);
end $$;

-- Moje party: lider, członkowie z obecnością (serwer i wersja tylko w grze), zaproszeni i ostatnia wiadomość; null = bez party
create or replace function public.party_state() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('id', p.id, 'leader', p.leader, 'me', (select auth.uid()),
    'members', (select coalesce(json_agg(json_build_object('id', u.id, 'nick', u.nick, 'num', u.num, 'mc_name', u.mc_name,
        'status', case when pr.seen_at > now() - interval '5 minutes' then case when pr.playing then 'game' else 'launcher' end else 'offline' end,
        'version', case when pr.playing and pr.seen_at > now() - interval '5 minutes' then pr.version end,
        'server', case when pr.playing and pr.seen_at > now() - interval '5 minutes' then pr.server end) order by m.joined_at, m.user_id), '[]'::json)
      from private.party_members m join public.profiles u on u.id = m.user_id left join private.presence pr on pr.user_id = u.id
      where m.party_id = p.id),
    'invited', (select coalesce(json_agg(json_build_object('id', u.id, 'nick', u.nick) order by i.created_at), '[]'::json)
      from private.party_invites i join public.profiles u on u.id = i.to_id where i.party_id = p.id and i.created_at > now() - interval '1 day'),
    'last_message', (select max(x.id) from private.party_messages x where x.party_id = p.id and x.created_at > now() - interval '2 days'))
  from private.parties p
  where p.id = private.my_party((select auth.uid()));
$$;

-- Czat party: znaki sterujące i kody kolorów (§) znikają; 1–300 znaków, najwyżej 20 na minutę
create or replace function public.party_send(p_body text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_party bigint := private.my_party(auth.uid());
  v_body text := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '§.?', '', 'g'), '[[:cntrl:]]+', ' ', 'g'));
  v_id bigint;
  v_at timestamptz;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if private.muted(v_me) then raise exception 'muted'; end if;
  if v_party is null then raise exception 'party_none'; end if;
  if length(v_body) = 0 then raise exception 'message_empty'; end if;
  if length(v_body) > 300 then raise exception 'message_long'; end if;
  if (select count(*) from private.party_messages where from_id = v_me and created_at > now() - interval '1 minute') >= 20 then raise exception 'message_limit'; end if;
  delete from private.party_messages where party_id = v_party and created_at < now() - interval '2 days';
  insert into private.party_messages (party_id, from_id, body) values (v_party, v_me, v_body) returning id, created_at into v_id, v_at;
  return json_build_object('id', v_id, 'created_at', v_at);
end $$;

-- Ostatnie 50 wiadomości party (albo nowsze niż p_after), od najstarszej; mc_name = główka skina przy nicku
drop function if exists public.party_messages(bigint);
create or replace function public.party_messages(p_after bigint default 0)
returns table (id bigint, from_id uuid, nick text, mine boolean, body text, created_at timestamptz, mc_name text)
language sql stable security definer set search_path = '' as $$
  select x.id, x.from_id, x.nick, x.mine, x.body, x.created_at, x.mc_name from (
    select m.id, m.from_id, u.nick, m.from_id = (select auth.uid()) as mine, m.body, m.created_at, u.mc_name
    from private.party_messages m left join public.profiles u on u.id = m.from_id
    where m.party_id = private.my_party((select auth.uid())) and m.created_at > now() - interval '2 days' and m.id > coalesce(p_after, 0)
    order by m.id desc limit 50) x
  order by x.id;
$$;

-- ===== Panel admina =====
-- Admin jest zapisany jako konto (nie numer MIB): przy pierwszym uruchomieniu tego pliku zostaje nim profil MIB-000002.
-- Późniejsze uruchomienia niczego tu nie zmieniają, nawet gdy numeracja zostanie wyzerowana.
create table if not exists private.admins (user_id uuid primary key references auth.users (id) on delete cascade);
insert into private.admins (user_id)
  select id from public.profiles where num = 2 and not exists (select 1 from private.admins);
do $$ begin
  if not exists (select 1 from private.admins) then
    raise notice 'Panel admina: brak profilu MIB-000002, admin nie został jeszcze przypisany.';
  end if;
end $$;

-- Panel admina tylko w sesji potwierdzonej przez Mojanga (od 0.35.0): samo zalogowanie do profilu admina (np. sesja, która
-- została na wspólnym komputerze) nie wystarcza. Launcher przy otwarciu profilu zgłasza się w sesji Mojanga kontem
-- Minecraft właściciela (token tylko do Mojanga), a admin_unlock zapisuje tę sesję logowania (session_id z tokenu) na 12 godzin.
create table if not exists private.admin_unlocks (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  until timestamptz not null
);
create or replace function private.session_id() returns uuid
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claim.session_id', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::json ->> 'session_id')::uuid;
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admins a join private.admin_unlocks u on u.user_id = a.user_id
    where a.user_id = auth.uid() and u.session_id = private.session_id() and u.until > now());
$$;

-- {admin: konto admina, unlocked: ta sesja potwierdzona przez Mojanga}
create or replace function public.admin_status() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('admin', exists (select 1 from private.admins where user_id = auth.uid()), 'unlocked', public.is_admin());
$$;

-- Wynik: {ok, until} albo {error}; konto Minecraft potwierdzone przez Mojanga musi być kontem profilu admina
create or replace function public.admin_unlock(p_name text, p_server_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v json;
  v_sid uuid := private.session_id();
  v_mc uuid;
  v_until timestamptz := now() + interval '12 hours';
begin
  if not exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'not_admin'; end if;
  if v_sid is null then raise exception 'no_session'; end if;
  v := private.mojang_verify(p_name, p_server_id);
  if v ->> 'error' is not null then return v; end if;
  select mc_uuid into v_mc from public.profiles where id = auth.uid();
  if v_mc is null or v_mc <> (v ->> 'uuid')::uuid then return json_build_object('error', 'not_admin_account'); end if;
  delete from private.admin_unlocks where until < now();
  insert into private.admin_unlocks (session_id, user_id, until) values (v_sid, auth.uid(), v_until)
    on conflict (session_id) do update set user_id = excluded.user_id, until = excluded.until;
  return json_build_object('ok', true, 'until', v_until);
end $$;

-- Admin z konta Minecraft (od 0.31.0): panel admina ma tylko profil połączony z kontem Minecraft właściciela (ban19910k,
-- UUID niżej; konto potwierdza Mojang przy logowaniu). Taki profil zostaje adminem od razu i po każdym połączeniu konta
-- (wyzwalacz na profiles.mc_uuid), a inne konta admina tracą panel — ale dopiero gdy profil z tym kontem już istnieje.
create table if not exists private.admin_mc (mc_uuid uuid primary key);
insert into private.admin_mc (mc_uuid) values ('d9b57e25-d63d-46c8-ace3-93815017fc83') on conflict do nothing;

create or replace function private.sync_admins() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p join private.admin_mc a on a.mc_uuid = p.mc_uuid) then return; end if;
  insert into private.admins (user_id) select p.id from public.profiles p join private.admin_mc a on a.mc_uuid = p.mc_uuid on conflict do nothing;
  delete from private.admins d where not exists (select 1 from public.profiles p join private.admin_mc a on a.mc_uuid = p.mc_uuid where p.id = d.user_id);
end $$;

create or replace function private.admins_from_mc() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.mc_uuid is not null and exists (select 1 from private.admin_mc where mc_uuid = new.mc_uuid) then perform private.sync_admins(); end if;
  return new;
end $$;
drop trigger if exists profiles_admin_mc on public.profiles;
create trigger profiles_admin_mc after insert or update of mc_uuid on public.profiles for each row execute function private.admins_from_mc();
select private.sync_admins();

create or replace function private.need_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.is_admin() then return; end if;
  -- konto admina w sesji bez potwierdzenia Mojanga: launcher odblokuje ją i spróbuje jeszcze raz
  if exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'admin_locked'; end if;
  raise exception 'not_admin';
end $$;

-- Losowy kod prezentowy, np. MIB-7KQ2-XW9P (bez mylących znaków 0/O, 1/I/L)
create or replace function private.random_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  a text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  b bytea := extensions.gen_random_bytes(8);
  s text := 'MIB-';
begin
  for i in 0..7 loop
    s := s || substr(a, (get_byte(b, i) % length(a)) + 1, 1);
    if i = 3 then s := s || '-'; end if;
  end loop;
  return s;
end $$;

create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return json_build_object(
    'profiles', (select count(*) from public.profiles),
    'new7', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'active7', (select count(*) from public.profiles where last_played_at > now() - interval '7 days'),
    'foundersLeft', greatest(0, 1000 - coalesce(pg_sequence_last_value('public.profiles_num_seq'::regclass), 0)),
    'cosmetics', (select count(*) from public.cosmetics),
    'owned', (select count(*) from public.owned_cosmetics),
    -- teraz (od 0.16.0): profile MiB w grze i w launcherze (sygnał w ostatnich 5 minutach), konta w grze z modem MiB
    -- (10 minut, też bez profilu) oraz zbiorczo najpopularniejsze serwery (tylko udostępniane znajomym) i wersje
    'nowGame', (select count(*) from private.presence where seen_at > now() - interval '5 minutes' and playing),
    'nowLauncher', (select count(*) from private.presence where seen_at > now() - interval '5 minutes' and not playing),
    'nowMod', (select count(*) from private.mib_players where seen_at > now() - interval '10 minutes'),
    'nowServers', (select coalesce(json_agg(x), '[]'::json) from (
      select server, count(*) as players from private.presence
      where seen_at > now() - interval '5 minutes' and playing and server is not null group by server order by 2 desc, 1 limit 5) x),
    'nowVersions', (select coalesce(json_agg(x), '[]'::json) from (
      select version, count(*) as players from private.presence
      where seen_at > now() - interval '5 minutes' and playing and version is not null group by version order by 2 desc, 1 limit 5) x),
    'versions', (select coalesce(json_agg(v), '[]'::json) from (
      select key as version, sum((value ->> 'min')::integer) as min, sum((value ->> 'runs')::integer) as runs
      from public.profiles, jsonb_each(version_stats) group by key order by 2 desc limit 5) v));
end $$;

-- od 0.20.0 także ostrzeżenia i ban, od 0.23.0 MiB Coins (inny wynik funkcji, więc najpierw stara wersja znika)
drop function if exists public.admin_find_players(text);
create or replace function public.admin_find_players(p_q text)
returns table (id uuid, num bigint, nick text, email text, created_at timestamptz, founder boolean, playtime_min integer, launches integer,
  warnings integer, banned boolean, ban_reason text, coins integer, bio text, fav_server text)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := trim(coalesce(p_q, ''));
  like_q text := '%' || replace(replace(replace(trim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform private.need_admin();
  return query
    select p.id, p.num, p.nick, u.email::text, p.created_at, p.founder, p.playtime_min, p.launches, p.warnings, p.banned_at is not null, p.ban_reason, p.coins, p.bio, p.fav_server
    from public.profiles p join auth.users u on u.id = p.id
    where q = ''
       or (q ~* '^(MIB-)?[0-9]{1,12}$' and p.num = regexp_replace(upper(q), '^MIB-', '')::bigint)
       or p.nick ilike like_q or u.email ilike like_q
    order by p.num desc limit 20;
end $$;

create or replace function public.admin_player_cosmetics(p_user uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(json_agg(json_build_object('id', c.id, 'name', c.name, 'source', o.source, 'acquired_at', o.acquired_at) order by o.acquired_at), '[]'::json)
          from public.owned_cosmetics o join public.cosmetics c on c.id = o.cosmetic_id where o.user_id = p_user);
end $$;

create or replace function public.admin_grant(p_user uuid, p_cosmetic text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (p_user, p_cosmetic, 'admin') on conflict do nothing;
end $$;

create or replace function public.admin_revoke(p_user uuid, p_cosmetic text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from public.owned_cosmetics where user_id = p_user and cosmetic_id = p_cosmetic;
end $$;

-- Wszystkie kosmetyki naraz (od 0.35.0): daje brakujące / zabiera wszystkie (i zdejmuje założone); wynik: ile przedmiotów
-- Zbanowani gracze (od 0.38.0): lista w zakładce Gracze z przyciskiem „Odbanuj”
create or replace function public.admin_list_banned()
returns table (id uuid, nick text, num bigint, banned_at timestamptz, ban_reason text, warnings integer)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select p.id, p.nick, p.num::bigint, p.banned_at, p.ban_reason, coalesce(p.warnings, 0)::integer
    from public.profiles p where p.banned_at is not null order by p.banned_at desc;
end $$;

create or replace function public.admin_grant_all(p_user uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform private.need_admin();
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  insert into public.owned_cosmetics (user_id, cosmetic_id, source)
    select p_user, c.id, 'admin' from public.cosmetics c on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.admin_revoke_all(p_user uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform private.need_admin();
  delete from public.owned_cosmetics where user_id = p_user;
  get diagnostics v_n = row_count;
  update public.profiles set equipped = '{}'::jsonb where id = p_user;
  return v_n;
end $$;

create or replace function public.admin_delete_player(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if exists (select 1 from private.admins where user_id = p_user) then raise exception 'cannot_delete_admin'; end if;
  delete from private.reset_attempts where email = (select lower(email) from auth.users where id = p_user);
  delete from auth.users where id = p_user;
end $$;

create or replace function public.admin_save_cosmetic(p_id text, p_name text, p_type text, p_texture text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_id !~ '^[a-z0-9_]{2,32}$' then raise exception 'cosmetic_id_invalid'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'cosmetic_name_invalid'; end if;
  -- pet, ogon i plecak (od 0.34.0): model 3D w teksturze PNG (kawałek „mib-model”), bez niego nic nie widać
  if p_type not in ('cape', 'hat', 'wings', 'aura', 'mask', 'pet', 'tail', 'back') then raise exception 'cosmetic_type_invalid'; end if;
  -- aura (od 0.22.0): końcówka id mówi, jak poruszają się cząsteczki (launcher i mod znają te ruchy; snow i burst od 0.25.0)
  if p_type = 'aura' and p_id !~ '_(souls|pumpkins|ghosts|magic|snow|burst)$' then raise exception 'aura_id_invalid'; end if;
  insert into public.cosmetics (id, name, type, texture) values (p_id, trim(p_name), p_type, p_texture)
    on conflict (id) do update set name = excluded.name, type = excluded.type, texture = coalesce(excluded.texture, public.cosmetics.texture);
end $$;

create or replace function public.admin_delete_cosmetic(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if exists (select 1 from public.owned_cosmetics where cosmetic_id = p_id) or exists (select 1 from private.gift_codes where cosmetic_id = p_id)
    or exists (select 1 from private.shop_offers where p_id = any(items)) then
    raise exception 'cosmetic_in_use';
  end if;
  delete from public.cosmetics where id = p_id;
end $$;

-- Kody prezentowe: losowe (MIB-XXXX-XXXX) albo jeden kod o własnej nazwie (p_code, np. TURNIEJ2026); ważność w dniach
-- albo do daty (p_until, od 0.20.0). Od 0.47.4 kod może dawać MiB Coins (p_coins): sam, albo razem z przedmiotem
-- (p_cosmetic null = tylko coinsy).
drop function if exists public.admin_create_codes(text, integer, integer, integer);
drop function if exists public.admin_create_codes(text, integer, integer, integer, timestamptz, text);
create or replace function public.admin_create_codes(p_cosmetic text, p_count integer, p_max_uses integer, p_days integer default null,
  p_until timestamptz default null, p_code text default null, p_coins integer default 0) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v text;
  out text[] := '{}';
  v_own text := nullif(upper(btrim(coalesce(p_code, ''))), '');
  v_exp timestamptz := coalesce(p_until, case when p_days is null then null else now() + make_interval(days => p_days) end);
  v_item text := nullif(p_cosmetic, '');
  v_coins integer := coalesce(p_coins, 0);
begin
  perform private.need_admin();
  if v_item is not null and not exists (select 1 from public.cosmetics where id = v_item) then raise exception 'cosmetic_missing'; end if;
  if v_coins not between 0 and 1000000 then raise exception 'codes_invalid'; end if;
  if v_item is null and v_coins = 0 then raise exception 'code_empty'; end if;
  if p_count not between 1 and 100 or p_max_uses not between 1 and 100000 or (p_days is not null and p_days not between 1 and 3650)
    or (p_until is not null and p_until <= now()) then raise exception 'codes_invalid'; end if;
  if v_own is not null then
    if v_own !~ '^[A-Z0-9-]{4,24}$' then raise exception 'code_name_invalid'; end if;
    if p_count <> 1 then raise exception 'codes_invalid'; end if;
    if exists (select 1 from private.gift_codes where code = v_own) then raise exception 'code_exists'; end if;
    insert into private.gift_codes (code, cosmetic_id, coins, max_uses, expires_at) values (v_own, v_item, v_coins, p_max_uses, v_exp);
    return to_json(array[v_own]);
  end if;
  for i in 1..p_count loop
    loop
      v := private.random_code();
      exit when not exists (select 1 from private.gift_codes where code = v);
    end loop;
    insert into private.gift_codes (code, cosmetic_id, coins, max_uses, expires_at) values (v, v_item, v_coins, p_max_uses, v_exp);
    out := out || v;
  end loop;
  return to_json(out);
end $$;

drop function if exists public.admin_list_codes();
create or replace function public.admin_list_codes()
returns table (code text, cosmetic_id text, cosmetic_name text, coins integer, used_count integer, max_uses integer, expires_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query
    select g.code, g.cosmetic_id, c.name, g.coins, g.used_count, g.max_uses, g.expires_at, g.created_at
    from private.gift_codes g left join public.cosmetics c on c.id = g.cosmetic_id
    order by g.created_at desc limit 200;
end $$;

create or replace function public.admin_delete_code(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from private.gift_codes where code = p_code;
end $$;

drop function if exists public.admin_list_announcements();
create or replace function public.admin_list_announcements()
returns table (id bigint, title text, body text, pinned boolean, visible_until timestamptz, popup boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select a.id, a.title, a.body, a.pinned, a.visible_until, a.popup, a.created_at from public.announcements a order by a.pinned desc, a.created_at desc;
end $$;

-- p_popup (od 0.20.0): ważna aktualność, którą każdy gracz zobaczy raz w oknie
drop function if exists public.admin_save_announcement(bigint, text, text, boolean, timestamptz);
create or replace function public.admin_save_announcement(p_id bigint, p_title text, p_body text, p_pinned boolean, p_until timestamptz,
  p_popup boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v bigint;
begin
  perform private.need_admin();
  if p_id is null then
    insert into public.announcements (title, body, pinned, visible_until, popup)
      values (trim(p_title), coalesce(p_body, ''), coalesce(p_pinned, false), p_until, coalesce(p_popup, false)) returning id into v;
  else
    update public.announcements set title = trim(p_title), body = coalesce(p_body, ''), pinned = coalesce(p_pinned, false), visible_until = p_until,
      popup = coalesce(p_popup, false) where id = p_id returning id into v;
    if v is null then raise exception 'announcement_missing'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_delete_announcement(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from public.announcements where id = p_id;
end $$;

-- nowe pomysły na górze; nick, num i user_id są puste, gdy autor usunął konto (od 0.19.0 też odpowiedź i nagroda,
-- od 0.20.0 czy jest raport awarii — sam raport z admin_idea_details, od 0.21.0 liczba głosów graczy)
drop function if exists public.admin_list_ideas();
create or replace function public.admin_list_ideas()
returns table (id bigint, user_id uuid, nick text, num bigint, category text, body text, status text, reply text, rewarded boolean, has_details boolean,
  votes integer, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query
    select i.id, p.id, p.nick, p.num, i.category, i.body, i.status, i.reply, i.rewarded, i.details is not null,
      (select count(*) from private.idea_votes v where v.idea_id = i.id)::integer, i.created_at
    from public.ideas i left join public.profiles p on p.id = i.user_id
    order by i.status = 'new' desc, i.created_at desc limit 300;
end $$;

create or replace function public.admin_count_new_ideas() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select count(*) from public.ideas where status = 'new');
end $$;

create or replace function public.admin_set_idea_status(p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_status is null or p_status not in ('new', 'seen', 'planned', 'done', 'rejected') then raise exception 'idea_status_invalid'; end if;
  -- autor dostaje powiadomienie o zmianie statusu (poza powrotem do „Nowy”)
  update public.ideas set updated_at = case when status is distinct from p_status and p_status <> 'new' then now() else updated_at end,
    status = p_status where id = p_id;
  if not found then raise exception 'idea_missing'; end if;
end $$;

-- Status i odpowiedź dla autora pomysłu (pusta odpowiedź ją usuwa); autor dostaje powiadomienie
create or replace function public.admin_answer_idea(p_id bigint, p_status text, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
begin
  perform private.need_admin();
  if p_status is null or p_status not in ('new', 'seen', 'planned', 'done', 'rejected') then raise exception 'idea_status_invalid'; end if;
  if v_reply is not null and length(v_reply) > 500 then raise exception 'idea_reply_long'; end if;
  update public.ideas set status = p_status, reply = v_reply, updated_at = now() where id = p_id;
  if not found then raise exception 'idea_missing'; end if;
end $$;

-- Prezent dla gracza (kosmetyk z wiadomością do odebrania w launcherze). Z p_idea to nagroda za ten pomysł: pomysł
-- dostaje status „Zrobione” i znacznik nagrody, a nagrodzony błąd liczy się do odznaki Łowca błędów.
create or replace function public.admin_gift(p_user uuid, p_cosmetic text, p_message text, p_idea bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_cat text;
begin
  perform private.need_admin();
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if not exists (select 1 from public.cosmetics where id = p_cosmetic) then raise exception 'cosmetic_missing'; end if;
  if v_msg is not null and length(v_msg) > 200 then raise exception 'gift_message_long'; end if;
  if p_idea is not null then
    update public.ideas set rewarded = true, status = 'done', updated_at = now()
      where id = p_idea and user_id = p_user and not rewarded returning category into v_cat;
    if v_cat is null then raise exception 'idea_rewarded'; end if;
    if v_cat = 'bug' then update public.profiles set bugs_found = bugs_found + 1 where id = p_user; end if;
  end if;
  insert into private.gifts (user_id, cosmetic_id, message, idea_id) values (p_user, p_cosmetic, v_msg, p_idea) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_delete_idea(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from public.ideas where id = p_id;
end $$;

create or replace function public.admin_idea_details(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select details from public.ideas where id = p_id);
end $$;

-- Prezent dla wszystkich (od 0.20.0): każdy profil bez bana, który nie ma tego kosmetyku ani nie czeka na niego; wynik = ilu graczy
create or replace function public.admin_gift_all(p_cosmetic text, p_message text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_n integer;
begin
  perform private.need_admin();
  if not exists (select 1 from public.cosmetics where id = p_cosmetic) then raise exception 'cosmetic_missing'; end if;
  if v_msg is not null and length(v_msg) > 200 then raise exception 'gift_message_long'; end if;
  insert into private.gifts (user_id, cosmetic_id, message)
    select p.id, p_cosmetic, v_msg from public.profiles p
    where p.banned_at is null
      and not exists (select 1 from public.owned_cosmetics o where o.user_id = p.id and o.cosmetic_id = p_cosmetic)
      and not exists (select 1 from private.gifts g where g.user_id = p.id and g.cosmetic_id = p_cosmetic and g.claimed_at is null);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ===== Zgłoszenia, ostrzeżenia i ban (od 0.20.0) =====
create or replace function public.admin_list_reports()
returns table (id bigint, reporter text, user_id uuid, nick text, num bigint, warnings integer, banned boolean, reason text, note text, messages jsonb, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query
    select r.id, rp.nick, p.id, p.nick, p.num, p.warnings, p.banned_at is not null, r.reason, r.note, r.messages, r.status, r.created_at
    from private.reports r join public.profiles p on p.id = r.user_id left join public.profiles rp on rp.id = r.reporter_id
    order by r.status = 'new' desc, r.created_at desc limit 200;
end $$;

create or replace function public.admin_count_new_reports() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select count(*) from private.reports where status = 'new');
end $$;

-- Ostrzeżenie z powodem (gracz zobaczy je w launcherze); czwarte banuje konto. Wynik: {warnings, banned}
create or replace function public.admin_warn(p_user uuid, p_reason text, p_report bigint) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_n integer;
begin
  perform private.need_admin();
  if v_reason is null or length(v_reason) > 300 then raise exception 'warn_reason'; end if;
  if exists (select 1 from private.admins where user_id = p_user) then raise exception 'cannot_ban_admin'; end if;
  update public.profiles set warnings = warnings + 1 where id = p_user and banned_at is null returning warnings into v_n;
  if v_n is null then
    if exists (select 1 from public.profiles where id = p_user) then raise exception 'already_banned'; end if;
    raise exception 'player_missing';
  end if;
  insert into private.warnings (user_id, num, reason) values (p_user, v_n, v_reason);
  if v_n >= 4 then
    update public.profiles set banned_at = now(), ban_reason = v_reason where id = p_user;
    delete from private.presence where user_id = p_user;
  end if;
  if p_report is not null then update private.reports set status = case when v_n >= 4 then 'banned' else 'warned' end where id = p_report; end if;
  return json_build_object('warnings', v_n, 'banned', v_n >= 4);
end $$;

-- Ban od razu (np. oszustwo), bez czekania na cztery ostrzeżenia
create or replace function public.admin_ban(p_user uuid, p_reason text, p_report bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform private.need_admin();
  if v_reason is null or length(v_reason) > 300 then raise exception 'warn_reason'; end if;
  if exists (select 1 from private.admins where user_id = p_user) then raise exception 'cannot_ban_admin'; end if;
  update public.profiles set banned_at = now(), ban_reason = v_reason where id = p_user and banned_at is null;
  if not found then
    if exists (select 1 from public.profiles where id = p_user) then raise exception 'already_banned'; end if;
    raise exception 'player_missing';
  end if;
  delete from private.presence where user_id = p_user;
  if p_report is not null then update private.reports set status = 'banned' where id = p_report; end if;
end $$;

-- Zdjęcie bana: konto wraca z zerem ostrzeżeń
create or replace function public.admin_unban(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update public.profiles set banned_at = null, ban_reason = null, warnings = 0 where id = p_user;
  if not found then raise exception 'player_missing'; end if;
  update private.warnings set seen_at = coalesce(seen_at, now()) where user_id = p_user;
end $$;

create or replace function public.admin_dismiss_report(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update private.reports set status = 'dismissed' where id = p_id;
  if not found then raise exception 'report_missing'; end if;
end $$;

-- Wykres graczy (od 0.20.0): dzień po dniu (czas polski) profile z otwartym launcherem, z nich w grze i nowe profile.
-- Starsze niż 120 dni dane znikają.
create or replace function public.admin_activity(p_days integer)
returns table (day date, players integer, played integer, new_profiles integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 90);
begin
  perform private.need_admin();
  delete from private.activity a where a.day < private.today() - 120;
  return query
    select d::date,
      (select count(*) from private.activity a where a.day = d::date)::integer,
      (select count(*) from private.activity a where a.day = d::date and a.played)::integer,
      (select count(*) from public.profiles p where (p.created_at at time zone 'Europe/Warsaw')::date = d::date)::integer
    from generate_series(private.today() - (v_days - 1), private.today(), interval '1 day') d
    order by 1;
end $$;

-- ===== Kosmetyki na Halloween (od 0.22.0) =====
-- Trafiają do listy kosmetyków; graczom daje je admin (kody, prezenty). Zmienionych w panelu admina nie nadpisują.
-- Skrzydła o teksturze szerokiej na co najmniej 128 pikseli to skrzydła jak u wróżki (dwa rozłożone skrzydła), węższe rysują się jak elytra.
-- Aura: obrazki cząsteczek 8×8 w pierwszym rzędzie tekstury, ruch z końcówki id.
-- Jednorazowe zmiany danych (np. podmiana tekstur wbudowanych kosmetyków): wpis w tej tabeli = zmiana już zrobiona.
create table if not exists private.migrations (id text primary key, at timestamptz not null default now());
insert into public.cosmetics (id, name, type, texture) values
  ('halloween_cape_pumpkin', 'Dyniowa', 'cape', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACiklEQVR42u2YO2sUURiGnzNzZs1mN8Z7iEm8RKJgoZvE2/4DCRaiEbESNGClacRGES+d4F/wUikKCloL2qwQCREtVIKLGjcmAY0b415m5pzPYs2ScgubHecZDsMU88H5eN93vjMKIKnTwj+kHC4qmgSV1GnZvLqfVq+d8cJT9vUcwYrBUS7aWUHu8z0Gug7hmxL576/YkN7WUOG5xY9N0QindhNC67O3+zBWDABjU48oBfP0bxzCiqEalogiDlDftLEBofVZeyTH6JN2HKUBhRWDQv1tVWNXs6ABRGoKcLWHMSEzDwfQiQmshIBCxNabJCKRUoBeUoCI5WzXS4a3+2ilsLOQGspx+43HzS8ZBMuSXSJoActI11sObfNp3Z+haoVUAkxmNyd3Box0TtRfiJoFHIDhjkmO9QWktMI/mKRiwBhwj7ZRDITj2wOOd0wuU0Ajq4kaoBWEVtBXslSqlqoRqgbwFInLWX4GgueoegY0sposBCEUKF7K1TaOYrps4cwL1rUoqgZ+BTa6n8GKFUohlEcH8a2QvLiPdVcO4Fv4PbqHhUCoWoluBgjwKxAcR7H+epbiQsDvsqHl/CBtbZqkCy1uNC3gADye28rzKY/CtTHmiwE/bowzdXUMY4QPF3I8yXs8mNkUyRBUSZ2WNa09aCfBqe5PHNwSoIAlyz/74nGr0ItvysyXvtKe7GyocLH8rSnOAnr5w93pPu4ULI5yUcqpj8dq+QQokRyEDKuyeRSKXefeY6R2Jkjtf4ejXHacfleXddRCUCV1WjInAhZnE/RmDfmXLj39Ia6nmJrQdGdC8jmH9q6A1/c9VrZ0NFR4oTLbVP8FYmJiYmJiYmJiYmJiYmL+I/4AwoC7hhVWjscAAAAASUVORK5CYII='),
  ('halloween_cape_bats', 'Nietoperze o zmierzchu', 'cape', 'data:image/png;base64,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'),
  ('halloween_cape_bloodmoon', 'Krwawy księżyc', 'cape', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAB+0lEQVR42u2XzWoUQRDHf9X2fkyczSa7QcVLTvEBPPgKnrIBIeAlEvCRvIoInjyEvIYvEVA8RTP53MxkZ7erPMy42eBlD1526B80NFMzDdX173/1CEDiU+M/UszGwoogiU/tkWvhxQOCiGBmIILDYShqilpgpiVpZ2OphceTy5XYCP93ohgO4fzFUxCBEMhVeX7yq4qbAmA0C1dlVaV1sfOEMgQYjWBvjzXnuNh5Viliji05VgM/T6mucHt3l5ujI3rOUajiRBYSb54E/GJVf06nyPExXoSxKl8nE96023XU6jeteUfA6rRKMz7mORMz+s4xarXoucoIm8rcBAV4+T3j2/aAiSp3ztESYfvkFEEWHMCatwFpZ4O8vKGfDHj146yWRuWP690hV8Vvep1Nru+y5ipgvTvgqsjoJ1tg9yfeiavbYKCJLugAXicF10WGmXKQ5g9kPtMpB8Mu48nlvGMuM1bMBOHdsFt5gQhXRcbbNGf/cc5hv8SLsL+ZNPse4EQwjA+nY8AozRDgNgRKVQptZifwAHkIOOBwmPA5K3i/tUaw+4Pw5bxALSBIM7uAiGBAqNvc1AxfP/t0dvvwi4bdBCXxqRmGwyHi/qmwIKgphiIIbZ8stXA5K1bib7AywVruhlXzBRufR8yIRCKRSCQSiUQikUgk0gj+AOQVEfL6c/VsAAAAAElFTkSuQmCC'),
  ('halloween_hat_pumpkin', 'Dynia', 'hat', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAEAklEQVR42u2Xy48VRRTGf6dfdwYBRUQXhgQXSHRGJiaYIAElxCEYICYmrIxrdyaujf4Jbl25EF2ALoiCghhjhPBQEuWpQQ0gwSDPGebeO11dXVXHRd17ZwmLkWFMf8m93V19utJ1+vvO+Uq4C77b+LhuGqugVEiIvxDv/XB+iJ2XuniFPBEqr4hAKpCKYIOy81JXeICR3C1g0zMGXlk3E50JOGDrel5eaahDXLANivaecQGqoHeffD4kgETg4FHI4Ptfh9j7cwEtgW+PANBKZZCEPInHROLE+h+99OZ3hmdt6uyeohT2nWnx4QvK6HYL7xVsH7OQQul1QHmviuspRej/zR7Wv7lEFywzHPyglPvHgCxGLc4SVr9mOf1FQSqAKgTIJa5TNVI/KGQSB2dbAu2bblYXf28MqBUUXnrOUL3fYhMwPmLivUKoFYZTwXglERgSwQRlOBVKP7siOLW/Lfe/BmgseFTK+IhhfJWJQt+2IWZQIGiUQSaC6533x+Z9ETxwrgX7j/SELTO63nOYw2eHUECQ3rASFHKJhTGbBwmQyzsW6tJ1Y9w+eoo9f+a8+pRl4ZpRJk6c5dDlFm8972DzWty+Y2RDAh5IgfG18NUxrk4ri9eu5q9DpzhwqWDLCsvyDWNMHj/N539kbFxeIyNP48+eZ++FnC0rah5d8yzlyd/4+mLOu2cm5zRNSbtWpq3nmgk4BeN70g8wWQfUKXxznMd2t8ApHRN45OMCu/cYnVq5Wgaut2sqH7/4ggwmpx3XTSAoeFVMHagD1KqUHtrGY7zSdWHuJeAVpowfkLjtlK4NlE4pEmHaKQ9/khM00Kmi2VFg2a6ChYUQFKZtoFbFeMX43nXPDP1TKguKlHY9UxBVlalaaSVzr5EsaOzhpVdKHzXctR6v0HGBVIQrOyqm6mh3g8KF1w2Lc+GWUdoOClW6LrpB4yELAeMjix7KhNrHuL49nq4DgmBV554BN4zy952KOoAL8YV80HitcKUbePLzAh9g2e6cJz7LqTws3ZVTB1iUQafyg4o/ZXXgB4LC7Uq51rZkAqUPTFRgXWCqjnEPRBfoL7jrlcrHLyUClY/OTlFGvyzou/1VezIgUv6GUUKIzcEr2ABVHbBBCURv0K8BlY+NZMrMMGzOE9BxSiIyaPkTVrnRqblplExgOIWT2y2K8ss2y4mtFQAntlpK1/P9CdyxUUIdp1QuYAMYr0xYJU+FSas4VbpOyRJBNUpkztvg2ysXadErRqa3g8uSfrGCN1Z5lqwZ4dqP51CgSKAKsPzFUW79dI5Pf09wISZvKBVciMXT9LbGXRdZkwqDTZPTmFjj4aOLnXngFho0aNCgQYMGDRo0aNCgQYMG/yf8CxKkSBGWfs1VAAAAAElFTkSuQmCC'),
  ('halloween_hat_lantern', 'Świecąca dynia', 'hat', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAEGElEQVR42u2XS4wUVRSGv1NVXd0zMCQo6IoEF0h0kIkJmJGXSBiCUeLKjca1O42JCxMjssBXTHSjcWWMxJ0LYgYFMcYAAUZJjLw0KBEkGl7Og35M36q69x4Xt6fHHSxG2jH1Jf2oW6dv6pw+/znnCjfhm8136ZahDNoKEeHlw71D52rsudjCKVQiIXOKCMQCsQi5V/ZcbAn/YaKbGWy5z8DWdbPWiYAFHt/AIysMhQ8O517Rzm+sh8zrzTefDwEgEjh4DBL49qcaoz+kUBX4+igA1Vi6QahE4TOSsLH+Sw+97cW+Ods6uSUrhX2nq3y4Vlm1I4dXU3YM5RBD22k35Z0qtqMUYeZt7tjw7GLtX2o4+G5bbl8GJMFqURKx+smcU5+nxAKogoeKBD9VQ+p7hUTC4lxLoPGXnVPnby0DCgWFTQ8Ysp1VtgAjgybcS4VCoS8WjFMigZoIxit9sdB2cyuCk/sbcvtrgIaCR6aMDBpGVpog9Cc2hggKeA0ySESwne8za/O+CB44W4X9RzvCllld7z3CkTM1FBCks6x4hYqEwpjMgwDIpacW6p3rhpg4dpK95ys8dk/OwjWrmDxxhsOXqjz3oIVtw9h9x0lqAg6IgZFh+OI4l6eVRcOr+f3wSQ5cTNm+PGfZxiGmxk7x2a8Jm5cVyOC9uDPnGP2twvblBXesuZ/2jz/z5YUKr5ye6mmYokahTOeOq8ZjFYzrSN/DVOFRq/DVGMknW8EqTePh/UfJR4/TLJTLbc+1RkHmwj/en8DUtOWa8XgFp4opPIWHQpW2g4ZxGKe0rO+9BJxC3bhuEjes0so9baukkTBtFd7eCPYlmlln2Km8SfreJhamgleYzj2FKsYpxnWuO8PQlbbSn8Y0itmCqKrUC6Ua9V4jidfQw9tOabug4VbucApN64lFaLxwiHpxiCXV4PD40w+xqCLUC6VhIVWlZcM0aBwk3mNcyKIFiVC4YDczHk8XHkHIVXufAdeN8ueNjMKD9eGBnNdwrfBHy9O/ez3Og+4cpvb6OjIHlTfWU3gYSKCZuW7Fr+fanQe8wkSmXG3kJAJt55nMILeeehHsep4B/3S45ZTMwYAIIpC5MNnVm5a7Px7FmIxkQR+8M0m79QHGKdeNMuBDc3AKuYes8ORe8YTZwBQe9ZC50EjqZjbDeh6AplX6RLotfzJXtFlwwyiJQF8ME7vGYNduxl8b44pC/8trufTWCbx25v4IJvIgoaZVUuvJPRinTObK0li4litWlZZVlkSC1SCRnrfB51cMaNopRqZzgkuimWIFz6x0LF4zyNXvzqJAGkHmYdnDqxj//iyf/hJhfQheLRasD8XTdI7GLRtkFQvdQ5PVEFjj4KMLzXkwLZSUlJSUlJSUlJSUlJSUlPyf+BuWoUqA07heKQAAAABJRU5ErkJggg=='),
  ('halloween_hat_skull', 'Czaszka', 'hat', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAD4klEQVR42u2XTYscRRjHf1Vd/Ta9yUaiEJAVBcGDiGBMMG4OxoMfScSD6EX0A4j4TTwIUTQixIggHhRNwGzYyczObO90dXdVdVeVh4mBKBjiZdcwv+PTXdD1f17+TwseQowx/tvzjz/6ED+OZFlO13VIKUmShDRV9L3hvfc/EJxg5KO8/P21L/8Rs8ailKLve0IMAAzjQN8bkiThpPNIAry6+wZff/H5A7FyUmKMJU1TirxAKUUiE6SUPKR4/n8CACSJfECEVrdIKVFKrbM/DAAIKZBSnngB1KMeeP3KWwBc/+YqFy5fIcsyYozEGHHOEUKgKArGcfxfCPCfv/DC5SsAOOfI85y2W1dCVU3QWpOmKX3fP34V8HfSLMV7T6pS0jTFOkearmOJSh7fCrhvkyEihEAIQYyR4ANZlmGdJUuzEy+AuPX7bzFJEkII93t4HEci8MSZMzy988za7vqOvJw8cNg7y/50ivee1WqFlJIQAqdOnQJAa40xhlXTUFUVrdZkeY5KFGmqGIaBS7uXj3VPkFpruq5jNpvh3IAxZj3NnWM6nTI6C7C+fAwcHS4B6HWDblv29/dZLBZYa8myjMlkwtHREbP5nBAC3nusMQxuwDrHta+uoluNtZa6ro+/Bbz3aK0BgRDrrPV9z927U8qypG1btvMnOZ2f5aiuiTGyXTzFubPPsb29TQiBru8ZxpGmWWe863sW8xlt27I/nTKZTGh0ww/Xv+P8xdeIIbBarZhU1fELEEJASknf96yaBu8DbddRbZ1iuVyilOKvdSZNU1SSEO9tfLPZDK013nu6tsWYHmMM4ziSFSXWWqqqYhhGtNaoJME6R98bhJAnwiXUfD5n9J4iL4D1QPOjJ3hPBPb29vjl5o8YYzh39lkAfv71BmW5vuDW1hbL5ZKiLAFYNQ3i3nD0BA4PDxnHkbIsef6FF6nrmjzPsc5SFsXxC7BaHVEUJcPg0K2jLEuyNCPGgNaag/kcIQRlWXLjp2+ZTCYsDg4IIXAwn3Hr5k22Tp9GIBjHkcENRCJ+HFFpihACZx0qUVhrSVRC0zSUZcliuTz+FmjbFq0bQBBDoK5rFssFBwcHmL6jLAvOv7xLbwyvvHSJo7pm9+KbdF2HMQYhBa1uWK2OWK0aGt3grMM5x/6dO9zZu41Sirqusc7Stu26rWJkuVgcvw1+9uknscgLhBDotiVJ5Nq/BYQQ2NnZQUpJXpTEGMmyDGctwY+M3nP7j9s454hEqqrCOUdRlLStRkpJXdcIIVAqxRhDmqYMw8BWVdF2LW+/8+6J/l3esGHDhg0bNmzYsGHDhg0bNjx+/AnrhzsDDB3liQAAAABJRU5ErkJggg=='),
  ('halloween_hat_mummy', 'Mumia', 'hat', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAE1klEQVR42u2XzY9eVR3HP+f1vjzPzPOMtUo7TIsVMCbuSEzVbowbNPEvcGviQgRfFlIk0KK2ZQHEhSYmJiYGg8GoMcYAiRhFjKDQ2qowCTRGSjMTMjPP88y9z3PvPfeee1xcMhVcFMdZlOb5rM753ZObc37n+3s5gqsQQghvNXi8cwghkDbmwTOn8E2DtRGz2QwpJUopjNEURcl9J04KrmH0VVf4GpS5MhcKFSU706qsiOOIoihoQ4tEUjc1TdOglOJaR151xX8eHiin2c742aefJEkTyrLCGEMcxWitUVIhpeTt4nl3OuBtxL2FnfGxT93ONJ8ipUTrTkx1XXdCkQIp5bvfAX9/8bkr4V9X//XdWosQghACzjm8952N68QBH7nt6JXwN1GXFlwJbQOAc44oipjOOiX0eil5nmOMoSiK6yAE2k7SdTm9khZsDLKTvLEG7z1GG6y1VM5hTGdT+npIgrJLgibuAfDH3z711qrYBoQQO2HQ+vZNR1RYY695B4h/Xnw1KKVo2xbnHFubG3jvCSFw0weOsLxyqCt3xYwoSdkebRDHMVJIhFSsra/jvWd7exspJaOtTfr9fldjjaUsS7azjF6vxzTPKcsCrRRaG9Jej4994tj/1SecPvXtUFWOEyd312/o1y9dwhiDVIo07REnKVprnHOsr69jlCRJEhaW9kFoCUhs0qfIM1xdsrr6MkpKFhYHDAYDDhxcJs9zKueQqmVrc5PReIRdXqFyDmsjEII4SRiPx7s++LPP/D6cv3CBL97xJXHyxP27rrd6YXGRpmlo28BkMmIyHmOtJe31+cf5c9x88+cQSvHG+hqzPKMNAVeVVFXFjSuHWFhYpG4a6qbh9UuXiCJLluX0Fxb50x9+x+EP3soNNxwgyzOyyQRtNKENNHXNSxf+uqtNP/LwQ+HsuXPcedeXBUBRlLsPgbMv/CUAZFmOjSyucgQCUkoEcOLe4/zmme9QvPINPvv5nBDg6R8PYOUMnzz2Be69/wG0MTR1TZIkRFHErChwzqGkpG4aBILReMRwOOxKZeOJoggE3P7pz+xJq/y1r34lPPTwI//zv/STv/4VR265lSiK0EozGA7xjaf1nn3738d3v/8D1i4vUsrv8cMfaay1XFhfI5kaHn3scX72+E94/8Fl4jjGuYo4SRFvJsel/e/lp489yqGbjhDHMdM8x1hLFEVUrmL5xpU9S2Z10+xOAU898URwrmtlK+dIkoRyNiOElnw65fChw12bG0ckvT5pmrK5scFgMKBpGlZXVwlAv9dHSkFZVmxPxjS+wWhDC0zzKWmaUlUVSiu2NrtEWlWOO+686x3d2i9/8fPw4tmzPPDNb+3p40qvrV3euX1jLePxGKVUp4B9+zlw8CCN94xHWxRFwUbbkqQ9ZrMZ3nvyvHsbTEYjBsMlKlcRxQnaN/i25fJr/yKOY7a2NlkcDAhVYDBcQmtNG7J3tMl7jt8dnnv+eU6feXDPX5ba2AgbxUgh2M4yXvrbeW776FGEEEy2J1y8+CpL79mHqxtCCFhrybKMyXhE4z1KG1zlQEq8bzj3wp85+vFjFEWJUpI4ThFCMBwOKcqSV1Zf5pYPfZj+Qp+6vrpsj9/99XDq9BnBnDlz5syZM2fOnDlz5syZM2fOHvFvVVQmtUnzxUoAAAAASUVORK5CYII='),
  ('halloween_hat_ghost', 'Duch', 'hat', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAADNklEQVR42u2Wy27kRBiFvyq73HZ3q0k6yQopYpHnRLBB8FoIsYOZMBmiZESYIYnUnemofYsv5bqwsGIJIc0sIpFW8Lersuq3fer8F8Fn8N77Tz3/4fvvsMYQRROqqkJKSRAEKBVS1w1ff/OtYIeRTw3QNi1hGFLXNc47ADrTUdcNQRCw64RPDZBME+qqJooiFAoAa+2je3ZegCc74KF8QEpJGPZadl0HgJACKeXLFyCKIoQQeO/RWmOt7ff4nwigtWYymfBQ9U6YzaaUZYlSirquX34NUJHCWosKFUopWq1Rqt8LwuDlO8A7jxBiSANnHVEU0eqWSEU7L4CoqsoHQYBzDq01zjm6rsN7z8HBwWdbmTEGay1pmiKlxDnHYrFACEGe59R1TZZlzOdziqIgjmPCMEQpRdd1nJycPOucEBZFQRRFpGnKbDbDGEMYhnRdx+3tLcfHx58McHNzw6OAe3t7BEHAdrulbVuSJMEYQ9M0vSvaFuccQgim0ylZlj1/DXj8QGC4tTiO0Vqzv78PwBeTQzyevL3v1/EReE/WbnDO0bYtQRBQFAWTST8RWmsxxrBarVgul+R5PrzUOUeWZcxms+cXwDmHlJKyLLHWYq2lLEuklGw2Gw4PD/H/Go8dgt65eZ4PFd85N6SQ1hopJfP5HK01RVGwXC5p2xZjDHEc70SXCNfrNcYYkiQZXPCY1wBpmgIeT9/no6gvbB6PMYbFYsFmsxnOZ1mGEALn+rH4/v5+iJ+mKXVdE8fxkCI70QattcMtJUnCZDLBOUdRFHRdx/XdFUmS0DT9fH/x/ozlcknTNKzX638Ip7XG+14cpRRCiOHcY6rkec50OmWz2Tx/Gzz77fUwsTnn2G63fPz4kbu7O26vPzCdTgGo65ovj75ib3qEc46yLKmqir/eXyGlJE1Tsiwjz3PatkVrzdnpa96cvkIpNRTGsiwJwxDnHH+8u3x+Adq25fL8d6qqIsuyoRVef/iToij4+acfybKM1WqF9w7v/fCTb05fUVc1p7/+Qp7nQ+oIIbg4f4ux/fri/C1hGNI0Dd570jTl6t0lxnSMjIyMjIyMjIyMjIyMjIyM/Nf8DV/rFeavOkm3AAAAAElFTkSuQmCC'),
  ('halloween_wings_fire', 'Piekielny ogień', 'wings', 'data:image/png;base64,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'),
  ('halloween_wings_bone', 'Kościane skrzydła', 'wings', 'data:image/png;base64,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'),
  ('halloween_aura_souls', 'Dusze', 'aura', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAgElEQVR42u3UoQ2DYBRFYST18NfTUVDoOjZomIEECSEkJChISpqmIzBJFZIFUAxwcSigtpDz2afOFc+ygEXUfrR3v5ZvnTa+6gfd+kmP5rUaafKnOkkmrTdHMFlz3IGcuJD3HeUm5WbEJQh3A3/d/57t38UjAAAAAAAAAAAAwDnNAoUkPjAvlm0AAAAASUVORK5CYII='),
  ('halloween_aura_pumpkins', 'Dyniowe ogniki', 'aura', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAZElEQVR42u3TsQ1AABCF4XcaEvYQjUqhkZjACIawhk5YQGIajXVUp6Kjx/9Vr70/OQm4ZHXivz1+a2L3qfKxjG4jLEP+GGhu09cFtHP0RehmUiCpW3fjHwAAAAAAAAAAAIBPOQCgqRDL61BCDQAAAABJRU5ErkJggg=='),
  ('halloween_aura_ghosts', 'Duszki', 'aura', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAj0lEQVR42u3UMQ6CQBhE4RebhYpGT612ikCi3kDjlTSEKAS2gtWY/BY2nsGd7wbzigH5enS9NffWTueLRTf+eqvt1/5wjCbCDKAfBrJkgQGZm5OkKVEFCGGi8TXP15tubPHexxVgGieqsiCEQLHLcc7F9QGbbW4Ay9XaAIqyiu8IRURERERERERERERE/t0HulVBDaQkFUMAAAAASUVORK5CYII='),
  ('halloween_aura_magic', 'Czarna magia', 'aura', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAT0lEQVR42u3TsQmAMBRF0ewkKO5jJQjZw9bCxsJCspNDZIVvZ+cC8ZwN3oWXEryW4Yzfjs/jFfWOmPvjM8K+lrYDTd0WfgAAAAAAAABNegAFxQ+HRc8O9QAAAABJRU5ErkJggg==')
on conflict (id) do update set texture = excluded.texture
  where not exists (select 1 from private.migrations where id = 'tekstury-0.32');

-- ===== MiB Coins i sklep (od 0.23.0) =====
-- Saldo w profiles.coins, każda zmiana w historii. Coinsy kupuje się na stronie sklepu (link w app_config, przycisk
-- „Kup MiB Coins” w Kosmetykach); na razie dodaje je admin w panelu.
create table if not exists private.coin_log (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  delta integer not null,
  balance integer not null,
  reason text check (reason is null or length(reason) <= 200),
  by_admin uuid,
  created_at timestamptz not null default now()
);
create index if not exists coin_log_user on private.coin_log (user_id, created_at desc);

-- Ustawienia launchera widoczne dla wszystkich (także bez profilu): na razie tylko link do sklepu
create table if not exists public.app_config (
  key text primary key check (key in ('shop_url')),
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
revoke all on public.app_config from public, anon, authenticated;
grant select on public.app_config to anon, authenticated;
drop policy if exists app_config_read on public.app_config;
create policy app_config_read on public.app_config for select to anon, authenticated using (true);

-- Dodanie (albo zabranie, gdy p_amount < 0) coinsów graczowi; wynik: nowe saldo. W bazie mogła już być funkcja
-- o tej nazwie z innymi nazwami parametrów (np. p_note) — wtedy create or replace się nie uda, więc najpierw ją usuwamy.
drop function if exists public.admin_give_coins(uuid, integer, text);
create or replace function public.admin_give_coins(p_user uuid, p_amount integer, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v integer;
begin
  perform private.need_admin();
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000000 then raise exception 'coins_amount'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  update public.profiles set coins = coins + p_amount where id = p_user and coins + p_amount >= 0 returning coins into v;
  if v is null then raise exception 'coins_not_enough'; end if;
  insert into private.coin_log (user_id, delta, balance, reason, by_admin)
    values (p_user, p_amount, v, nullif(left(trim(coalesce(p_reason, '')), 200), ''), auth.uid());
  return v;
end $$;

-- Link do sklepu (tylko https); pusty usuwa przycisk „Kup MiB Coins”
drop function if exists public.admin_set_config(text, text);
create or replace function public.admin_set_config(p_key text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_key is null or p_key not in ('shop_url') then raise exception 'config_key'; end if;
  if nullif(trim(coalesce(p_value, '')), '') is null then
    delete from public.app_config where key = p_key;
    return;
  end if;
  if length(trim(p_value)) > 300 or trim(p_value) !~ '^https://[^\s<>"''/]+\.[^\s<>"'']+$' then raise exception 'shop_url_invalid'; end if;
  insert into public.app_config (key, value) values (p_key, trim(p_value))
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ===== Motywy świąteczne (od 0.25.0) =====
-- Wygląd każdego motywu jest wbudowany w launcher i mod; tutaj są daty, włączanie, „Włącz teraz” (forced), nagroda
-- świąteczna, dodatek do nagrody dziennej i kolekcja: kosmetyki z kolekcji są na sprzedaż tylko w czasie święta.
-- Daty: 'MM-DD' albo 'E-7' / 'E+2' (dni od Wielkanocy, liczonej co roku). Koniec przed początkiem = przez Nowy Rok.
create table if not exists public.themes (
  id text primary key check (id ~ '^[a-z]{3,20}$'),
  name text not null check (length(name) between 1 and 40),
  starts text not null check (starts ~ '^([0-9]{2}-[0-9]{2}|E[+-][0-9]{1,2})$'),
  ends text not null check (ends ~ '^([0-9]{2}-[0-9]{2}|E[+-][0-9]{1,2})$'),
  enabled boolean not null default true,
  forced boolean not null default false,
  gift_coins integer not null default 0 check (gift_coins between 0 and 100000),
  gift_cosmetic text references public.cosmetics (id) on delete set null,
  daily_bonus integer not null default 0 check (daily_bonus between 0 and 1000),
  items text[] not null default '{}',
  sort integer not null default 0
);
alter table public.themes enable row level security;
revoke all on public.themes from public, anon, authenticated;
grant select on public.themes to anon, authenticated;
drop policy if exists themes_read on public.themes;
create policy themes_read on public.themes for select to anon, authenticated using (true);
insert into public.themes (id, name, starts, ends, gift_coins, items, sort) values
  ('niepodleglosc', 'Święto Niepodległości', '11-08', '11-12', 50, '{niepodleglosc_cape_flaga,niepodleglosc_hat_kotylion,niepodleglosc_aura_iskry_magic}', 1),
  ('boze', 'Boże Narodzenie', '12-01', '01-06', 0, '{zima_cape_sweter,zima_cape_zorza,zima_cape_sniezynki,zima_hat_mikolaj,zima_hat_renifer,zima_hat_elf,zima_hat_balwan,zima_wings_lod,zima_aura_snieg_snow,zima_aura_prezenty_ghosts}', 2),
  ('sylwester', 'Sylwester', '12-31', '01-01', 100, '{sylwester_aura_fajerwerki_burst,sylwester_hat_cylinder,sylwester_cape_konfetti}', 3),
  ('walentynki', 'Walentynki', '02-10', '02-15', 50, '{walentynki_wings_amor,walentynki_aura_serca_souls,walentynki_hat_wianek}', 4),
  ('wielkanoc', 'Wielkanoc', 'E-7', 'E+2', 50, '{wielkanoc_hat_uszy,wielkanoc_hat_pisanka,wielkanoc_cape_pisanki,wielkanoc_aura_platki_snow,wielkanoc_wings_motyl}', 5),
  ('primaaprilis', 'Prima Aprilis', '04-01', '04-01', 1, '{primaaprilis_hat_blazen,primaaprilis_cape_glitch}', 6),
  ('urodzinymc', 'Urodziny Minecrafta', '05-17', '05-17', 50, '{urodzinymc_cape_trawa,urodzinymc_aura_kostki_ghosts}', 7),
  ('dziendziecka', 'Dzień Dziecka', '06-01', '06-01', 100, '{dziendziecka_hat_smiglo,dziendziecka_aura_banki_souls}', 8),
  ('wakacje', 'Wakacje', '06-25', '08-31', 100, '{wakacje_mask_okulary,wakacje_hat_slomkowy,wakacje_cape_palmy,wakacje_aura_babelki_souls,wakacje_wings_papuga}', 9),
  ('urodzinymib', 'Urodziny MiB Client', '10-10', '10-14', 200, '{urodzinymib_cape_rok,urodzinymib_aura_konfetti_snow,urodzinymib_hat_tort}', 10),
  ('halloween', 'Halloween', '10-15', '11-05', 50, '{halloween_cape_pumpkin,halloween_cape_bats,halloween_cape_bloodmoon,halloween_hat_pumpkin,halloween_hat_lantern,halloween_hat_skull,halloween_hat_mummy,halloween_hat_ghost,halloween_wings_fire,halloween_wings_bone,halloween_aura_souls,halloween_aura_pumpkins,halloween_aura_ghosts,halloween_aura_magic}', 11)
on conflict (id) do nothing;

-- Wielkanoc w roku y (algorytm Meeusa/Jonesa/Butchera, kalendarz gregoriański)
create or replace function private.easter(y integer) returns date
language plpgsql immutable set search_path = '' as $$
declare a integer := y % 19; b integer := y / 100; c integer := y % 100; d integer; e integer; f integer; g integer; h integer; i integer; k integer; l integer; m integer;
begin
  d := b / 4; e := b % 4; f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30; i := c / 4; k := c % 4;
  l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  return make_date(y, (h + l - 7 * m + 114) / 31, (h + l - 7 * m + 114) % 31 + 1);
end $$;
-- Dzień z zapisu daty motywu ('MM-DD' albo 'E±n') w roku y
create or replace function private.theme_date(p_spec text, y integer) returns date
language sql immutable set search_path = '' as $$
  select case when p_spec like 'E%' then private.easter(y) + substr(p_spec, 2)::integer
    else make_date(y, substr(p_spec, 1, 2)::integer, substr(p_spec, 4, 2)::integer) end;
$$;
-- Okres motywu, który trwa w dniu p_day albo zaczyna się najbliższy po nim: rok sezonu (rok początku), od, do
create or replace function private.theme_span(t public.themes, p_day date, out season integer, out d_from date, out d_to date)
language plpgsql stable set search_path = '' as $$
declare y integer;
begin
  for y in extract(year from p_day)::integer - 1 .. extract(year from p_day)::integer + 1 loop
    d_from := private.theme_date(t.starts, y); d_to := private.theme_date(t.ends, y);
    if d_to < d_from then d_to := private.theme_date(t.ends, y + 1); end if;
    if d_to >= p_day then season := y; return; end if;
  end loop;
end $$;
-- Rok sezonu, gdy motyw trwa w dniu p_day (null, gdy nie trwa albo jest wyłączony); „Włącz teraz” trwa zawsze
create or replace function private.theme_season(t public.themes, p_day date) returns integer
language plpgsql stable set search_path = '' as $$
declare sp record;
begin
  if not t.enabled then return null; end if;
  if t.forced then return extract(year from p_day)::integer; end if;
  sp := private.theme_span(t, p_day);
  return case when p_day between sp.d_from and sp.d_to then sp.season end;
end $$;
-- Ostatni dzień trwającego motywu (do odliczania w sklepie); null, gdy nie trwa albo jest tylko wymuszony
create or replace function private.theme_until(t public.themes, p_day date) returns date
language sql stable set search_path = '' as $$
  select case when t.enabled and p_day between sp.d_from and sp.d_to then sp.d_to end from private.theme_span(t, p_day) sp;
$$;
-- Czy kosmetyk z ceną można teraz kupić: spoza kolekcji zawsze, z kolekcji tylko w czasie jej święta
create or replace function private.on_sale(p_cosmetic text, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.themes t where p_cosmetic = any (t.items))
    or exists (select 1 from public.themes t where p_cosmetic = any (t.items) and private.theme_season(t, p_day) is not null);
$$;

-- ===== Sklep za MiB Coins (od 0.24.0) =====
-- Kosmetyki z ceną (cosmetics.price, null = nie na sprzedaż) i oferty (pakiety albo jeden kosmetyk taniej, z datą
-- końca) kupuje się za coinsy w launcherze; kosmetyk można też kupić znajomemu (trafia do jego prezentów). Do tego
-- nagroda dzienna: 10 coinsów za każdy dzień, a co 7. dzień z rzędu 50 więcej. Każda zmiana salda jest w coin_log.
alter table public.cosmetics add column if not exists price integer check (price is null or price between 1 and 1000000);
alter table private.coin_log add column if not exists kind text not null default 'admin' check (kind in ('admin', 'buy', 'gift', 'offer', 'daily'));
alter table private.coin_log add column if not exists item text;
alter table private.coin_log add column if not exists to_user uuid references public.profiles (id) on delete set null;

create table if not exists private.shop_offers (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 40),
  items text[] not null check (cardinality(items) between 1 and 20),
  price integer not null check (price between 1 and 1000000),
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists private.daily (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  last_day date not null,
  streak integer not null default 1
);

-- Gracz ma kosmetyk albo czeka on na niego w prezentach
create or replace function private.has_cosmetic(p_user uuid, p_cosmetic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owned_cosmetics where user_id = p_user and cosmetic_id = p_cosmetic)
    or exists (select 1 from private.gifts where user_id = p_user and cosmetic_id = p_cosmetic and claimed_at is null);
$$;

-- Cena oferty dla gracza: pełna, gdy nie ma żadnego przedmiotu z oferty, 0, gdy ma wszystkie, a gdy ma część —
-- tyle, ile ze zwykłych cen przypada na brakujące (zaokrąglone w górę; bez zwykłych cen: według liczby przedmiotów)
create or replace function private.offer_price(p_offer bigint, p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  with it as (
    select coalesce(c.price, 0) as price, private.has_cosmetic(p_user, c.id) as has
    from private.shop_offers s cross join lateral unnest(s.items) as x(id) join public.cosmetics c on c.id = x.id
    where s.id = p_offer
  ), t as (
    select coalesce(sum(price), 0) as full_p, coalesce(sum(price) filter (where not has), 0) as miss_p,
      count(*) as n, count(*) filter (where not has) as miss_n from it
  )
  select case when t.miss_n = 0 then 0
    when t.miss_n = t.n then s.price
    when t.full_p > 0 then greatest(1, ceil(s.price::numeric * t.miss_p / t.full_p)::integer)
    else greatest(1, ceil(s.price::numeric * t.miss_n / t.n)::integer) end
  from private.shop_offers s, t where s.id = p_offer;
$$;

-- Sklep: saldo, kosmetyki na sprzedaż i z aktualnych ofert (owned: gracz już go ma albo czeka w prezentach; price
-- tylko gdy można go teraz kupić osobno), aktualne oferty (full: suma zwykłych cen, mine: cena dla tego gracza) i od
-- 0.25.0 trwające święta z kolekcją (until: ostatni dzień)
drop function if exists public.shop();
create or replace function public.shop() returns json
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id, private.today() as day),
  offers as (select * from private.shop_offers where ends_at is null or ends_at > now())
  select json_build_object(
    'coins', (select p.coins from public.profiles p, me where p.id = me.id),
    'items', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'type', c.type, 'texture', coalesce(c.texture, c.image_url),
        'price', case when private.on_sale(c.id, me.day) then c.price end, 'owned', private.has_cosmetic(me.id, c.id)) order by c.price nulls last, c.name)
      from public.cosmetics c, me where (c.price is not null and private.on_sale(c.id, me.day)) or exists (select 1 from offers o where c.id = any(o.items))), '[]'::json),
    'themes', coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name, 'until', private.theme_until(t, me.day), 'items', t.items) order by t.sort)
      from public.themes t, me where cardinality(t.items) > 0 and private.theme_season(t, me.day) is not null), '[]'::json),
    'offers', coalesce((select json_agg(json_build_object('id', o.id, 'name', o.name, 'items', o.items, 'price', o.price,
        'full', (select coalesce(sum(c.price), 0) from public.cosmetics c where c.id = any(o.items)),
        'mine', private.offer_price(o.id, me.id), 'ends_at', o.ends_at) order by o.ends_at nulls last, o.id)
      from offers o, me), '[]'::json));
$$;

-- Zakup kosmetyku dla siebie (p_for puste) albo w prezencie dla znajomego (z wiadomością); wynik: saldo po zakupie
create or replace function public.buy_cosmetic(p_cosmetic text, p_for uuid default null, p_message text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_to uuid := coalesce(p_for, auth.uid());
  v_msg text := nullif(btrim(regexp_replace(regexp_replace(coalesce(p_message, ''), '§.?', '', 'g'), '[[:cntrl:]]+', ' ', 'g')), '');
  c public.cosmetics;
  v integer;
  v_gift bigint;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  select * into c from public.cosmetics where id = p_cosmetic;
  -- kosmetyk z kolekcji świątecznej (od 0.25.0) można kupić tylko w czasie święta
  if not found or c.price is null or not private.on_sale(c.id, private.today()) then raise exception 'not_for_sale'; end if;
  if v_to <> v_me then
    if not private.are_friends(v_me, v_to) or private.is_blocked(v_me, v_to) then raise exception 'gift_not_friend'; end if;
    if v_msg is not null and length(v_msg) > 200 then raise exception 'gift_message_long'; end if;
  end if;
  -- oba profile zablokowane (zawsze w tej samej kolejności): dwa zakupy naraz nie dadzą jednego kosmetyku dwa razy
  perform 1 from public.profiles where id in (v_me, v_to) order by id for update;
  if private.has_cosmetic(v_to, c.id) then
    if v_to = v_me then raise exception 'already_owned'; end if;
    raise exception 'friend_has_it';
  end if;
  update public.profiles set coins = coins - c.price where id = v_me and coins >= c.price returning coins into v;
  if v is null then raise exception 'coins_not_enough'; end if;
  if v_to = v_me then
    insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_me, c.id, 'shop');
    insert into private.coin_log (user_id, delta, balance, reason, kind, item) values (v_me, -c.price, v, c.name, 'buy', c.id);
  else
    insert into private.gifts (user_id, cosmetic_id, message, from_user) values (v_to, c.id, v_msg, v_me) returning id into v_gift;
    insert into private.coin_log (user_id, delta, balance, reason, kind, item, to_user) values (v_me, -c.price, v, c.name, 'gift', c.id, v_to);
  end if;
  return json_build_object('coins', v, 'id', c.id, 'name', c.name, 'type', c.type, 'gift', v_gift);
end $$;

-- Zakup oferty: przedmioty, których gracz jeszcze nie ma, za cenę z offer_price
create or replace function public.buy_offer(p_offer bigint) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  s private.shop_offers;
  v_price integer;
  v_items text[];
  v integer;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  perform 1 from public.profiles where id = v_me for update;
  select * into s from private.shop_offers where id = p_offer and (ends_at is null or ends_at > now());
  if not found then raise exception 'offer_missing'; end if;
  v_price := coalesce(private.offer_price(s.id, v_me), 0);
  if v_price = 0 then raise exception 'already_owned'; end if;
  select array_agg(c.id) into v_items from public.cosmetics c where c.id = any(s.items) and not private.has_cosmetic(v_me, c.id);
  update public.profiles set coins = coins - v_price where id = v_me and coins >= v_price returning coins into v;
  if v is null then raise exception 'coins_not_enough'; end if;
  insert into public.owned_cosmetics (user_id, cosmetic_id, source) select v_me, x, 'shop' from unnest(v_items) as x;
  insert into private.coin_log (user_id, delta, balance, reason, kind, item) values (v_me, -v_price, v, s.name, 'offer', s.id::text);
  return json_build_object('coins', v, 'price', v_price, 'items', to_json(v_items));
end $$;

-- Historia coinsów gracza: 50 ostatnich zmian (albo 50 przed p_before); friend = komu kupił prezent
create or replace function public.my_coin_log(p_before bigint default null)
returns table (id bigint, delta integer, balance integer, kind text, item text, label text, friend text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, l.delta, l.balance, l.kind, l.item, l.reason, f.nick, l.created_at
  from private.coin_log l left join public.profiles f on f.id = l.to_user
  where l.user_id = (select auth.uid()) and (p_before is null or l.id < p_before)
  order by l.id desc limit 50;
$$;

-- Nagroda dzienna (doba w czasie polskim): 10 coinsów, co 7. dzień z rzędu 50 więcej; drugi raz tego dnia: claimed = false
create or replace function public.claim_daily() returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_day date := private.today();
  v_streak integer;
  v_amount integer;
  v_bonus integer;
  v integer;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) or not exists (select 1 from public.profiles where id = v_me) then
    return json_build_object('claimed', false);
  end if;
  insert into private.daily as d (user_id, last_day, streak) values (v_me, v_day, 1)
    on conflict (user_id) do update set streak = case when d.last_day = v_day - 1 then d.streak + 1 else 1 end, last_day = v_day
    where d.last_day < v_day
    returning d.streak into v_streak;
  if v_streak is null then
    return json_build_object('claimed', false, 'streak', (select streak from private.daily where user_id = v_me));
  end if;
  -- w czasie święta dodatek z panelu admina (od 0.25.0; najwyższy z trwających)
  v_bonus := coalesce((select max(t.daily_bonus) from public.themes t where private.theme_season(t, v_day) is not null), 0);
  v_amount := 10 + case when v_streak % 7 = 0 then 50 else 0 end + v_bonus;
  update public.profiles set coins = coins + v_amount where id = v_me returning coins into v;
  insert into private.coin_log (user_id, delta, balance, kind, item) values (v_me, v_amount, v, 'daily', v_streak::text);
  return json_build_object('claimed', true, 'amount', v_amount, 'streak', v_streak, 'coins', v, 'bonus', v_bonus);
end $$;

-- Cena kosmetyku w sklepie (null zdejmuje go ze sprzedaży)
create or replace function public.admin_set_price(p_id text, p_price integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_price is not null and p_price not between 1 and 1000000 then raise exception 'price_invalid'; end if;
  update public.cosmetics set price = p_price where id = p_id;
  if not found then raise exception 'cosmetic_missing'; end if;
end $$;

-- Oferty: wszystkie (także zakończone) z liczbą sprzedanych
create or replace function public.admin_list_offers()
returns table (id bigint, name text, items text[], price integer, full_price integer, ends_at timestamptz, sold bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select s.id, s.name, s.items, s.price,
      (select coalesce(sum(c.price), 0)::integer from public.cosmetics c where c.id = any(s.items)), s.ends_at,
      (select count(*) from private.coin_log l where l.kind = 'offer' and l.item = s.id::text)
    from private.shop_offers s order by s.ends_at is not null and s.ends_at < now(), s.id desc;
end $$;

-- Nowa oferta (p_id puste) albo zmiana; p_ends: koniec oferty (puste = bez końca)
create or replace function public.admin_save_offer(p_id bigint, p_name text, p_items text[], p_price integer, p_ends timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_items text[] := (select array_agg(distinct x) from unnest(coalesce(p_items, '{}')) as x where x is not null);
  v_id bigint;
begin
  perform private.need_admin();
  if length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'offer_name_invalid'; end if;
  if coalesce(cardinality(v_items), 0) not between 1 and 20
    or (select count(*) from public.cosmetics where id = any(v_items)) <> cardinality(v_items) then raise exception 'offer_items_invalid'; end if;
  if p_price is null or p_price not between 1 and 1000000 then raise exception 'price_invalid'; end if;
  if p_ends is not null and p_ends <= now() then raise exception 'offer_end_past'; end if;
  if p_id is null then
    insert into private.shop_offers (name, items, price, ends_at) values (btrim(p_name), v_items, p_price, p_ends) returning id into v_id;
  else
    update private.shop_offers set name = btrim(p_name), items = v_items, price = p_price, ends_at = p_ends where id = p_id returning id into v_id;
    if v_id is null then raise exception 'offer_missing'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_delete_offer(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from private.shop_offers where id = p_id;
end $$;

-- Historia coinsów gracza dla admina (np. gdy gracz pisze, że coinsy zniknęły)
create or replace function public.admin_coin_log(p_user uuid)
returns table (id bigint, delta integer, balance integer, kind text, item text, label text, friend text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select l.id, l.delta, l.balance, l.kind, l.item, l.reason, f.nick, l.created_at
    from private.coin_log l left join public.profiles f on f.id = l.to_user
    where l.user_id = p_user order by l.id desc limit 100;
end $$;

-- ===== Statystyki sklepu (od 0.47.3, panel admina → Statystyki): wydane coinsy, co się sprzedaje, pakiety, kolekcje świąt =====
-- p_days: liczba dni wstecz (1–3650) albo null = od początku. Wydane = zakupy dla siebie, prezenty dla znajomych i pakiety;
-- dodane = coinsy od admina (np. kupione na stronie); za darmo = nagroda dzienna, świąteczna i kalendarz. Wykres: najwyżej 90 dni.
create or replace function public.admin_shop_stats(p_days integer)
returns json
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := case when p_days is null then '-infinity'::timestamptz else now() - make_interval(days => least(greatest(p_days, 1), 3650)) end;
  v_chart integer := least(greatest(coalesce(p_days, 90), 7), 90);
begin
  perform private.need_admin();
  return json_build_object(
    'spent', (select coalesce(sum(-l.delta), 0) from private.coin_log l where l.kind in ('buy', 'gift', 'offer') and l.created_at >= v_from),
    'sales', (select count(*) from private.coin_log l where l.kind in ('buy', 'gift', 'offer') and l.created_at >= v_from),
    'buyers', (select count(distinct l.user_id) from private.coin_log l where l.kind in ('buy', 'gift', 'offer') and l.created_at >= v_from),
    'gifts', (select count(*) from private.coin_log l where l.kind = 'gift' and l.created_at >= v_from),
    'added', (select coalesce(sum(l.delta), 0) from private.coin_log l where l.kind = 'admin' and l.delta > 0 and l.created_at >= v_from),
    'free', (select coalesce(sum(l.delta), 0) from private.coin_log l where l.kind in ('daily', 'theme', 'advent') and l.created_at >= v_from),
    'codes', (select coalesce(sum(l.delta), 0) from private.coin_log l where l.kind = 'code' and l.created_at >= v_from),
    'held', (select coalesce(sum(p.coins), 0) from public.profiles p),
    'top', (select coalesce(json_agg(x), '[]'::json) from (
      select l.item as id, coalesce(c.name, max(l.reason)) as name, c.type, count(*) as sales, sum(-l.delta) as coins
      from private.coin_log l left join public.cosmetics c on c.id = l.item
      where l.kind in ('buy', 'gift') and l.created_at >= v_from
      group by l.item, c.name, c.type order by 4 desc, 5 desc limit 10) x),
    'offers', (select coalesce(json_agg(x), '[]'::json) from (
      select max(l.reason) as name, count(*) as sales, sum(-l.delta) as coins from private.coin_log l
      where l.kind = 'offer' and l.created_at >= v_from group by l.item order by 2 desc, 3 desc limit 10) x),
    'themes', (select coalesce(json_agg(x), '[]'::json) from (
      select t.id, t.name, count(*) as sales, sum(-l.delta) as coins from public.themes t
      join private.coin_log l on l.item = any (t.items) and l.kind in ('buy', 'gift') and l.created_at >= v_from
      group by t.id, t.name, t.sort order by 4 desc, t.sort) x),
    'days', (select coalesce(json_agg(x order by x.day), '[]'::json) from (
      select d::date as day,
        (select coalesce(sum(-l.delta), 0) from private.coin_log l
          where l.kind in ('buy', 'gift', 'offer') and (l.created_at at time zone 'Europe/Warsaw')::date = d::date) as spent,
        (select count(*) from private.coin_log l
          where l.kind in ('buy', 'gift', 'offer') and (l.created_at at time zone 'Europe/Warsaw')::date = d::date) as sales
      from generate_series(private.today() - (v_chart - 1), private.today(), interval '1 day') d) x));
end $$;

-- ===== Powroty graczy i używane funkcje (od 1.1.0, panel admina → Statystyki) =====
-- Powroty: z profili założonych w ostatnich 90 dniach — ilu było w launcherze (private.activity, trzymana 120 dni) dzień,
-- 7 i 30 dni po założeniu albo później (liczone tylko profile, które są już na tyle stare); grupy tygodniowe (od poniedziałku,
-- czas polski) z powrotami po 1 i 7 dniach; aktywni dziś, w 7 i w 30 dniach.
-- ===== Ankiety (od 1.1.0): admin zadaje pytanie z 2–6 odpowiedziami (opcjonalnie do daty), gracze z profilem MiB głosują
-- na stronie głównej launchera (głos można zmienić, dopóki ankieta trwa); wyniki gracz widzi po oddaniu głosu =====
create table if not exists private.polls (
  id bigserial primary key,
  question text not null check (char_length(question) between 5 and 200),
  options text[] not null check (cardinality(options) between 2 and 6),
  created_at timestamptz not null default now(),
  ends_at timestamptz,
  closed boolean not null default false
);
create table if not exists private.poll_votes (
  poll_id bigint not null references private.polls (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option integer not null check (option between 0 and 5),
  voted_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
create or replace function private.poll_json(p private.polls, p_user uuid, p_results boolean) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('id', p.id, 'question', p.question, 'options', to_json(p.options), 'ends_at', p.ends_at, 'created_at', p.created_at,
    'active', not p.closed and (p.ends_at is null or p.ends_at > now()),
    'my', (select v.option from private.poll_votes v where v.poll_id = p.id and v.user_id = p_user),
    'total', (select count(*) from private.poll_votes v where v.poll_id = p.id),
    'counts', case when p_results then (select json_agg((select count(*) from private.poll_votes v where v.poll_id = p.id and v.option = i - 1) order by i)
      from generate_series(1, cardinality(p.options)) i) end);
$$;
create or replace function public.polls() returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  return coalesce((select json_agg(private.poll_json(p, v_me, exists (select 1 from private.poll_votes v where v.poll_id = p.id and v.user_id = v_me)) order by p.id desc)
    from private.polls p where not p.closed and (p.ends_at is null or p.ends_at > now())), '[]'::json);
end $$;
create or replace function public.poll_vote(p_poll bigint, p_option integer) returns json
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); p private.polls;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  select * into p from private.polls where id = p_poll;
  if not found then raise exception 'poll_missing'; end if;
  if p.closed or (p.ends_at is not null and p.ends_at <= now()) then raise exception 'poll_closed'; end if;
  if p_option is null or p_option < 0 or p_option >= cardinality(p.options) then raise exception 'poll_option_invalid'; end if;
  insert into private.poll_votes (poll_id, user_id, option) values (p_poll, v_me, p_option)
  on conflict (poll_id, user_id) do update set option = excluded.option, voted_at = now();
  return private.poll_json(p, v_me, true);
end $$;
revoke all on function private.poll_json(private.polls, uuid, boolean) from public, anon, authenticated;
revoke all on function public.polls() from public, anon;
revoke all on function public.poll_vote(bigint, integer) from public, anon;
grant execute on function public.polls() to authenticated;
grant execute on function public.poll_vote(bigint, integer) to authenticated;
-- panel admina: nowa ankieta albo zmiana (odpowiedzi tylko, dopóki nikt nie zagłosował), lista z wynikami, koniec, usunięcie
create or replace function public.admin_save_poll(p_id bigint, p_question text, p_options text[], p_ends timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare q text := btrim(coalesce(p_question, '')); o text[]; v bigint;
begin
  perform private.need_admin();
  select coalesce(array_agg(btrim(x) order by n), '{}') into o from unnest(coalesce(p_options, '{}')) with ordinality as t(x, n) where btrim(x) <> '';
  if char_length(q) not between 5 and 200 then raise exception 'poll_question_invalid'; end if;
  if cardinality(o) not between 2 and 6 or exists (select 1 from unnest(o) x where char_length(x) > 80) then raise exception 'poll_options_invalid'; end if;
  if p_ends is not null and p_ends <= now() then raise exception 'poll_end_past'; end if;
  if p_id is null then
    insert into private.polls (question, options, ends_at) values (q, o, p_ends) returning id into v;
    return v;
  end if;
  if exists (select 1 from private.poll_votes where poll_id = p_id) and (select options from private.polls where id = p_id) is distinct from o then raise exception 'poll_has_votes'; end if;
  update private.polls set question = q, options = o, ends_at = p_ends, closed = false where id = p_id returning id into v;
  if v is null then raise exception 'poll_missing'; end if;
  return v;
end $$;
create or replace function public.admin_polls() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return coalesce((select json_agg(private.poll_json(p, null, true) order by p.id desc) from private.polls p), '[]'::json);
end $$;
create or replace function public.admin_close_poll(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update private.polls set closed = true where id = p_id;
  if not found then raise exception 'poll_missing'; end if;
end $$;
create or replace function public.admin_delete_poll(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from private.polls where id = p_id;
  if not found then raise exception 'poll_missing'; end if;
end $$;

create or replace function public.admin_retention()
returns json
language plpgsql stable security definer set search_path = '' as $$
declare t date := private.today(); v json;
begin
  perform private.need_admin();
  with p as (
    select pr.id, (pr.created_at at time zone 'Europe/Warsaw')::date as d0 from public.profiles pr
    where (pr.created_at at time zone 'Europe/Warsaw')::date >= t - 90
  ), r as (
    select p.d0,
      exists (select 1 from private.activity a where a.user_id = p.id and a.day >= p.d0 + 1) as r1,
      exists (select 1 from private.activity a where a.user_id = p.id and a.day >= p.d0 + 7) as r7,
      exists (select 1 from private.activity a where a.user_id = p.id and a.day >= p.d0 + 30) as r30
    from p
  ), w as (
    select (r.d0 - (extract(isodow from r.d0)::integer - 1)) as week, count(*)::integer as new,
      (count(*) filter (where r.r1))::integer as back1, (count(*) filter (where r.r7))::integer as back7
    from r group by 1
  )
  select json_build_object(
    'd1', json_build_object('base', (select count(*) from r where r.d0 <= t - 1), 'back', (select count(*) from r where r.d0 <= t - 1 and r.r1)),
    'd7', json_build_object('base', (select count(*) from r where r.d0 <= t - 7), 'back', (select count(*) from r where r.d0 <= t - 7 and r.r7)),
    'd30', json_build_object('base', (select count(*) from r where r.d0 <= t - 30), 'back', (select count(*) from r where r.d0 <= t - 30 and r.r30)),
    'active', json_build_object(
      'day', (select count(*) from private.activity a where a.day = t),
      'week', (select count(distinct a.user_id) from private.activity a where a.day > t - 7),
      'month', (select count(distinct a.user_id) from private.activity a where a.day > t - 30)),
    'weeks', coalesce((select json_agg(json_build_object('week', w.week, 'new', w.new, 'back1', w.back1, 'back7', w.back7,
      'ready1', w.week + 7 <= t, 'ready7', w.week + 13 <= t) order by w.week desc) from (select * from w order by week desc limit 8) w), '[]'::json))
  into v;
  return v;
end $$;

-- Używane funkcje w okresie (7–90 dni): ilu graczy z profilem MiB czegoś użyło; „active” = byli w launcherze w tym okresie,
-- ustawienia wyglądu i założone kosmetyki liczone wśród aktywnych
create or replace function public.admin_features(p_days integer)
returns json
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 90);
  v_day date := private.today() - (v_days - 1);
  v_from timestamptz := now() - make_interval(days => v_days);
begin
  perform private.need_admin();
  return json_build_object('days', v_days,
    'active', (select count(distinct a.user_id) from private.activity a where a.day >= v_day),
    'rows', json_build_array(
      json_build_object('id', 'game', 'users', (select count(distinct a.user_id) from private.activity a where a.day >= v_day and a.played)),
      json_build_object('id', 'friends', 'users', (select count(distinct x.u) from (select f.from_id as u from private.friends f where f.accepted union all select f.to_id from private.friends f where f.accepted) x
        where exists (select 1 from private.activity a where a.user_id = x.u and a.day >= v_day))),
      json_build_object('id', 'messages', 'users', (select count(distinct m.from_id) from private.friend_messages m where m.created_at >= v_from),
        'count', (select count(*) from private.friend_messages m where m.created_at >= v_from)),
      json_build_object('id', 'party', 'users', (select count(*) from private.party_members pm where pm.joined_at >= v_from)),
      json_build_object('id', 'invites', 'users', (select count(distinct g.from_id) from private.game_invites g where g.created_at >= v_from)),
      json_build_object('id', 'daily', 'users', (select count(distinct c.user_id) from private.coin_log c where c.kind = 'daily' and c.created_at >= v_from)),
      json_build_object('id', 'shop', 'users', (select count(distinct c.user_id) from private.coin_log c where c.kind in ('buy', 'gift', 'offer') and c.created_at >= v_from)),
      json_build_object('id', 'codes', 'users', (select count(distinct r.user_id) from private.redemptions r where r.redeemed_at >= v_from)),
      json_build_object('id', 'outfits', 'users', (select count(distinct o.user_id) from private.outfits o where o.created_at >= v_from)),
      json_build_object('id', 'ideas', 'users', (select count(distinct i.user_id) from public.ideas i where i.created_at >= v_from and i.category <> 'bug')),
      json_build_object('id', 'bugs', 'users', (select count(distinct i.user_id) from public.ideas i where i.created_at >= v_from and i.category = 'bug')),
      json_build_object('id', 'cosmetics', 'users', (select count(*) from public.profiles pr where pr.equipped <> '{}'::jsonb
        and exists (select 1 from private.activity a where a.user_id = pr.id and a.day >= v_day))),
      json_build_object('id', 'style', 'users', (select count(*) from public.profiles pr where coalesce(pr.settings->'style'->>'p', 'mib') <> 'mib'
        and exists (select 1 from private.activity a where a.user_id = pr.id and a.day >= v_day))),
      json_build_object('id', 'parts', 'users', (select count(*) from public.profiles pr where coalesce(pr.settings->'parts', '{}'::jsonb) <> '{}'::jsonb
        and exists (select 1 from private.activity a where a.user_id = pr.id and a.day >= v_day)))));
end $$;

-- ===== Zestawy kosmetyków (od 0.47.3): założone przedmioty zapisane pod nazwą, zakładane jednym kliknięciem =====
-- W launcherze (Kosmetyki → Zestawy) i w grze (menu Kosmetyki, most cosmetics.json → cosmetic-request.json z polem outfit).
-- Najwyżej 10 zestawów na gracza, nazwa 1–24 znaki; ta sama nazwa zapisuje od nowa. Zakładanie bierze tylko przedmioty,
-- które gracz nadal ma (peleryna i plecak razem się nie zakładają, jak w equip_cosmetic).
create table if not exists private.outfits (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 24),
  items jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table private.outfits enable row level security;
revoke all on private.outfits from public, anon, authenticated;

-- przedmioty zestawu, które gracz nadal ma, z właściwym rodzajem (bez plecaka, gdy jest peleryna)
create or replace function private.outfit_owned(p_user uuid, p_items jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k.key, k.value) filter (where not (k.key = 'back' and p_items ? 'cape')), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p_items) = 'object' then p_items else '{}'::jsonb end) k
  where k.key in ('cape', 'hat', 'wings', 'aura', 'mask', 'pet', 'tail', 'back') and jsonb_typeof(k.value) = 'string'
    and exists (select 1 from public.owned_cosmetics o join public.cosmetics c on c.id = o.cosmetic_id
      where o.user_id = p_user and o.cosmetic_id = k.value #>> '{}' and c.type = k.key);
$$;

create or replace function public.my_outfits()
returns table (id bigint, name text, items jsonb, missing integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  return query select o.id, o.name, o.items,
    ((select count(*) from jsonb_object_keys(o.items)) - (select count(*) from jsonb_object_keys(private.outfit_owned(v_uid, o.items))))::integer
    from private.outfits o where o.user_id = v_uid order by o.created_at, o.id;
end $$;

-- obecnie założone jako zestaw (ta sama nazwa: nadpisuje)
create or replace function public.save_outfit(p_name text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_items jsonb;
  v_id bigint;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  if length(v_name) < 1 or length(v_name) > 24 then raise exception 'outfit_name_invalid'; end if;
  select private.outfit_owned(v_uid, p.equipped) into v_items from public.profiles p where p.id = v_uid;
  if v_items is null then raise exception 'no_profile'; end if;
  if v_items = '{}'::jsonb then raise exception 'outfit_empty'; end if;
  if not exists (select 1 from private.outfits o where o.user_id = v_uid and o.name = v_name)
     and (select count(*) from private.outfits o where o.user_id = v_uid) >= 10 then
    raise exception 'outfit_limit';
  end if;
  insert into private.outfits (user_id, name, items) values (v_uid, v_name, v_items)
    on conflict (user_id, name) do update set items = excluded.items
    returning id into v_id;
  return v_id;
end $$;

-- zakłada zestaw (to, czego nie ma w zestawie, zdejmuje); zwraca nowe założone
create or replace function public.wear_outfit(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_items jsonb;
  v jsonb;
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  select o.items into v_items from private.outfits o where o.id = p_id and o.user_id = v_uid;
  if v_items is null then raise exception 'outfit_missing'; end if;
  update public.profiles p set equipped = private.outfit_owned(v_uid, v_items) where p.id = v_uid returning p.equipped into v;
  if v is null then raise exception 'no_profile'; end if;
  return v;
end $$;

create or replace function public.delete_outfit(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_logged_in'; end if;
  delete from private.outfits o where o.id = p_id and o.user_id = v_uid;
end $$;
revoke all on function private.outfit_owned(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.my_outfits(), public.save_outfit(text), public.wear_outfit(bigint), public.delete_outfit(bigint) from public, anon;
grant execute on function public.my_outfits(), public.save_outfit(text), public.wear_outfit(bigint), public.delete_outfit(bigint) to authenticated;

-- ===== Błędy launchera (od 0.47.3, panel admina → Błędy) =====
-- Launcher sam zgłasza swoje błędy (okno, proces główny, utracona postać 3D), także bez logowania. Bez danych osobowych:
-- treść błędu po wycięciu ścieżek z nazwą użytkownika (robi to launcher), wersja launchera, system i losowy numer instalacji
-- (tylko do liczenia, ilu graczy ma ten błąd). Ten sam błąd (hash) to jeden wiersz z licznikiem; najwyżej 2000 różnych.
-- Naprawiony wraca na listę, gdy przyjdzie z wersji nowszej niż wszystkie, w których go widziano.
create table if not exists private.launcher_errors (
  id bigserial primary key,
  hash text not null unique check (hash ~ '^[0-9a-f]{16}$'),
  kind text not null check (kind in ('ui', 'promise', 'main', 'gl')),
  message text not null check (length(message) between 1 and 500),
  stack text check (stack is null or length(stack) <= 2000),
  versions text[] not null default '{}',
  systems text[] not null default '{}',
  installs text[] not null default '{}',
  count integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  fixed_at timestamptz,
  fixed_ver text
);
alter table private.launcher_errors enable row level security;
revoke all on private.launcher_errors from public, anon, authenticated;

create or replace function private.ver_num(v text) returns integer[]
language sql immutable set search_path = '' as $$
  select case when v ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then string_to_array(v, '.')::integer[] else array[0, 0, 0] end;
$$;

create or replace function public.report_launcher_error(p_hash text, p_kind text, p_message text, p_stack text, p_version text, p_system text, p_install text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_msg text := left(btrim(coalesce(p_message, '')), 500);
  v_stack text := nullif(left(coalesce(p_stack, ''), 2000), '');
  v_ver text := case when p_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then p_version end;
  v_sys text := case when p_system ~ '^(win32|darwin|linux)( [A-Za-z0-9_.-]{1,24}){0,2}$' then p_system end;
  v_inst text := case when p_install ~ '^[0-9a-f]{16}$' then p_install end;
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{16}$' or p_kind is null or p_kind not in ('ui', 'promise', 'main', 'gl') or v_msg = '' then
    raise exception 'error_invalid';
  end if;
  if not exists (select 1 from private.launcher_errors e where e.hash = p_hash) and (select count(*) from private.launcher_errors) >= 2000 then
    return;
  end if;
  insert into private.launcher_errors as e (hash, kind, message, stack, versions, systems, installs)
  values (p_hash, p_kind, v_msg, v_stack, '{}', '{}', '{}')
  on conflict (hash) do update set count = least(e.count + 1, 1000000000), last_at = now(),
    stack = coalesce(e.stack, excluded.stack),
    fixed_at = case when e.fixed_at is not null and v_ver is not null and private.ver_num(v_ver) > private.ver_num(e.fixed_ver) then null else e.fixed_at end;
  update private.launcher_errors e set
    versions = case when v_ver is null or v_ver = any (e.versions) then e.versions else (e.versions || v_ver)[greatest(1, cardinality(e.versions) - 8):] end,
    systems = case when v_sys is null or v_sys = any (e.systems) then e.systems else (e.systems || v_sys)[greatest(1, cardinality(e.systems) - 8):] end,
    installs = case when v_inst is null or v_inst = any (e.installs) or cardinality(e.installs) >= 500 then e.installs else e.installs || v_inst end
  where e.hash = p_hash;
end $$;
revoke all on function public.report_launcher_error(text, text, text, text, text, text, text) from public;
grant execute on function public.report_launcher_error(text, text, text, text, text, text, text) to anon, authenticated;

-- Okres próbny launchera (wersja robocza 1.1.0) został wycofany: bez tabeli i funkcji (skróty komputerów usunięte)
drop function if exists public.trial_start(text);
drop table if exists private.trials;

-- p_fixed: false = do naprawy (najczęstsze i najświeższe na górze), true = naprawione
create or replace function public.admin_launcher_errors(p_fixed boolean)
returns table (id bigint, kind text, message text, stack text, versions text[], systems text[], players integer, count integer,
  first_at timestamptz, last_at timestamptz, fixed_at timestamptz, fixed_ver text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select e.id, e.kind, e.message, e.stack, e.versions, e.systems, greatest(cardinality(e.installs), 1), e.count,
    e.first_at, e.last_at, e.fixed_at, e.fixed_ver
    from private.launcher_errors e where (e.fixed_at is not null) = coalesce(p_fixed, false)
    order by e.last_at > now() - interval '7 days' desc, cardinality(e.installs) desc, e.count desc, e.last_at desc limit 200;
end $$;

-- do naprawy w ostatnich 7 dniach (licznik przy zakładce)
create or replace function public.admin_count_launcher_errors()
returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select count(*) from private.launcher_errors e where e.fixed_at is null and e.last_at > now() - interval '7 days')::integer;
end $$;

-- naprawiony (zapamiętuje najnowszą wersję, w której go widziano) albo z powrotem do naprawy
create or replace function public.admin_fix_launcher_error(p_id bigint, p_fixed boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update private.launcher_errors e set fixed_at = case when p_fixed then now() end,
    fixed_ver = case when p_fixed then (select v from unnest(e.versions) v order by private.ver_num(v) desc limit 1) end
  where e.id = p_id;
end $$;

create or replace function public.admin_delete_launcher_error(p_id bigint)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from private.launcher_errors e where e.id = p_id;
end $$;

-- ===== Kosmetyki na święta, nagrody świąteczne i kalendarz adwentowy (od 0.25.0) =====
-- 43 kosmetyki do motywów (ceny to propozycje, zmienia je admin). Nowy rodzaj: maska (osobne miejsce, razem z czapką).
-- Czapka z teksturą szeroką na 128 px (klatka 128×64) ma drugą kostkę nad głową: dolna od (0,0), górna od (64,0); od 0.33.0
-- czapka z modelem 3D w teksturze (kawałek tEXt „mib-model”) rysuje się jako ten model.
-- Kosmetyki adwent_* są tylko w kalendarzu adwentowym (bez ceny).
insert into public.cosmetics (id, name, type, price, texture) values
-- [kosmetyki-swieta]
  ('niepodleglosc_cape_flaga', 'Biało-czerwona', 'cape', 800, 'data:image/png;base64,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'),
  ('niepodleglosc_hat_kotylion', 'Kotylion', 'hat', 300, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABTXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzIsNCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSwtMy41LC0zLjI1LDcsNywxXSxbMTYsMCwtMi41LC0yLjUsLTMuNSw1LDUsMV0sWzI4LDAsLTEsLTEsLTMuNzUsMiwyLDFdXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMi45LDYuNiwwXSwicm90IjpbMCwwLC0xNl0sImJveGVzIjpbWzM0LDAsLTEsMCwtMywyLDQsMSwtMC4xXV19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzEuMSw2LjYsMF0sInJvdCI6WzAsMCwxNl0sImJveGVzIjpbWzQwLDAsLTEsMCwtMywyLDQsMSwtMC4xXV19XX0y8csgAAADOklEQVR42u3UzW8bRRjH8e/sm73OxjZ2HSdVaHEISShEQgoVfwSIUy/0v+PCDcGVK7c2VZQopKR5aV7q4DRughPver273nk4tLWKipAQORQxn9Mzs6NZ/Z4ZjeKV8/OuuK5LlmVorbFtm1rthgLIskSiKMKyLNI0pVgsEgRlxRt2WssSao2nFJ8e/qIAtlvLYgEjEe68mgPodDriui5aa0SEZrOpANbX10RrwfNc4jjm7t0vFMDq6kPxvJfrtRZWVj7/07//Det1Ua831PMXl2TaJk5lHB7AdQuqWq2pMB6hrQJn51dvbXQwjGknMdtxNJ5bOthUO3HEznDAD82WAGitpVKpUK/XqVar1Ot1hsOhbG1tiu/7XHx9H9/38X2fn99fkv39XfH9IpdffYPv+1QqZX6aXZDraoBzddWTcrmq9g+fyXSjSjzM0BY8PWrL3O1ZpfVILMtRR+2OTDeqDOIU8iJ7B8cy37qldlvLshVH9PSIm26R0yzh+2ZLFv0JHscROXDTLdDJEn6cnpO9vT3yPOfyakB50sfzPEQEEWE4HAIQRQPyfEQqQhRFjEb5uPZ9n2tLDzhaa05Ou9K8UaFz2qVUKhFMFJmcdHl61JY8z9k/bEslKNAPY8IwZGa6gVKKzcdPhC/voUVYKZUBaLouj6I+AFqEll8CFHN2ic1ByMLCwl9e342NdRERUhGyLEVrTSg572UZWgt9nRNkGUmSMpLra4ETBAHtziGVoMBUo0aSJDiOQ6Hg0e/3GQwmENEEQUCSJMxMN+j1LvFcC6UUI4FUhIfRFVOux8Uo43VCVymexAPKjks3S9F/c3ZxPCCOh8SiCcMQ23aItYzrocirN+jlmuuikiSWg+MOpaJHpTzB+cUlhUIB11GcdF5wa7bJafd3GvUayAjBxnEcXEfx7Lcunyx9pAC+nbotIhBYFveeH4xP+bupDyRHsFHcPztUvGNUr3ch1WpN/bqzLxYax7GplAPOexGL863x99W1DZlpNrBtm8nA5/jkjDuL8+9coH/cgDcHDx6tieO4lEolPl748K1wW9u7IiIkScLKZ8v/+fCGYRiGYRiGYRiGYRiGYRiGYfy//AEAiaoin9fhUgAAAABJRU5ErkJggg=='),
  ('niepodleglosc_aura_iskry_magic', 'Biało-czerwone iskry', 'aura', 900, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAVElEQVR42u3ToQ3DMABEUS9g0CXcBTJlFRUbGxh4imx2ZWUpT/reBv+kKwW+5pz52/i1VpJkjHE6wvHY8q7P+47Ue/8Z96ote23xFQAAAAAAALicD2U7FtZMMXecAAAAAElFTkSuQmCC'),
  ('zima_cape_sweter', 'Świąteczny sweter', 'cape', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACl0lEQVR42u2YvWuUWRTGf+e+d2aycVQyrlEEiygS0HULC20stFBS+QUiCqL2aQTxLxCxVFa2WCwXsZFYiIorQXBBBG0UP0biF4ifKJNkMvN+3XMsEq1nweadfX9w2gPnOfd5LvcKwHh91PiJnG83hYIg4/VR21BZyqhfghfHgDgSUyriaLgqLU1pacbH0OVe+oUtUaWnxvdCVgghPMDpk0JlOMf/OgBqgKDdDEsS8ALBiKdi9p6FQH/hAO4evgxAc9d1wmxGc88NtJMzdXQSccLUkUlw88sMZj1VoSwwcbyOX1ajsmKQ0EqQaoQb9FgSQEDncpLXs+z7s8vvLuqp8UMNxbHAhfPGagdLXIogeAwjY0g8nzQlEuF+BreAgPWfBboW6FggNSUxZeWn2ywVzztNWOw8HzTl+yr7zQIOIDFjUCLWfr5DakoIgRhlzec7zGhOXSLyhc2HHqsoeICqCDlGc/lWVr24RhzHND5O8mF4G3MWaFugNq9V31nAAyiw+vlVGo0GcRwTQqDValFrTrB+aIh/l23mq2X/UQApjgAdCzxZN4YAG1/dIk1TqtUqz0Z2EjBmNKdj4UcG9JMADkDNaFtg5NEV3qwZY3p6mscjOxh+cIm6RPwiEYsk+nECeqlCWcAAj/D0t13UxDGgypwFXm7ajwBty2lpzne79F0GfLWMSIWVrkpqxtsth1BsYVija7pgAdefIXhmtxHVFbc4YFmGq0WId5gZ2s1Bjey9cvCa6z0DCvIenM+ARLm4/w9EhIkDfxHaOZfGzhFmUm4e+xvt5pzafqIvM0DG66N2cUeKXz6AG/RoJ0ecIJX5e98MwkyKzmYc+qfKIkt6ajwntUL9C5SUlJSUlJSUlJSUlJSU/I/4BuTNniRkxpzHAAAAAElFTkSuQmCC'),
  ('zima_cape_zorza', 'Zorza polarna', 'cape', 1200, 'data:image/png;base64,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'),
  ('zima_cape_sniezynki', 'Śnieżynki', 'cape', 900, 'data:image/png;base64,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'),
  ('zima_hat_mikolaj', 'Czapka Mikołaja', 'hat', 600, 'data:image/png;base64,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'),
  ('zima_hat_renifer', 'Rogi renifera', 'hat', 600, 'data:image/png;base64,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'),
  ('zima_hat_elf', 'Czapka elfa', 'hat', 500, 'data:image/png;base64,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'),
  ('zima_hat_balwan', 'Bałwan', 'hat', 500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAABACAYAAADS1n9/AAAFNElEQVR42u3ZS4skWRXA8f+5N56ZSfVLRp3p6QYpmVGEFgRBwe/kTsWFCg6OG92pq9n6AQYEN7PRhYhuZjEulMFpu9qunmoqIrIqnvfhIrOyHpTTi15UknN+qypuxIW498S550QKLxFjjJ81/oOfvIv3jjTN6PsWEYO1liRJGYaOX//ip4LaWsmrTjAMPXleMPQdIUSsBecczjmstTuxSPe/sB9D8BhjiURiCIx+4Kh+Kp/7ACjLGV3XkmUZCRCB4P1Z9tiJAAgxUORzYowIQoiewfU78WzmVSc4PT3BGINNVrHkpgkAEYMxZjcWScwmoEUEIxYjogEAkGUZIkKMkWkcCd6Tphki7EwAxBiIIWwCYZey2yvv0DSOZHlO17aIMZSzOW17QpKm9H23GwEAiAgiQgieSERkN4L7lWuAJM0I3pMkCUmaMk0jSZISvMfaZCcWaXIDkxuIRIirYNAu4EJ6RJLNMeC9Jy8KxmEgy7KdWKRP64OdbWWlbdtorSWEwDiOhBCYpokYI/fu3XtpK+ecw3tPVVUYYwghsLe3h4jQNA1d11HXNYvFguVySVEUJElCmqZM08T+/r5+J7jJDLBcLsmyjKqqmM/nOOdIkoRpmjg4OODBgwefOcGTJ084C6Dbt29jreX4+JhhGCjLEuccfd+TZRnDMBBCQESYzWbUdb0Vi1Ak83VFJxdaP8/oOwEo0714eRR8dAyuFYAiXcRNsbC+MITz+/NkFgVZHSHrWWL0jL6/8eBPzjaIdaHTNA1FUTCOI3fu3Hl5jxwCwzBgrWW5XJLnOW3b4r3HOcezZ8+4e/cuTdNcuqeua+bz+fZUwyaBC5V9iO5SGWglOS8IAR/9pY7ASrIqqePqqoC7kmsFc6HmdtFtx3OHEDDG0LYtdV3jvefk5ATnHEdHR5sLF/mda/9umgbnHCcnJ7RtS9d1TNNE3/f0fc9isWAcR5bLJWmaMgwDbdsiInTdFnUJ8ewljv+nE4jrsbMrzq+Ts/9jJBKunUOuzLQ1R8Dh4SHOOcqy3GSBs3MdoKoqbt26xfPjA8ZxRH78Ju9/123O/729PY6Ojjb313W9bpcCAC9evNjMX1UVXddRFMXmiNiONu/yplzdoqtjcuU7QHzJpsYYiQLEsHUdRALgvd+8pWVZkuc5IQSWyyXTNNE0DWVZ0vc983ef8vbz5wzDwDRNHB4eXgqccRyJMeKcI01TRIS+77HWbo6KpmmYzWaXMswN18LXbvb5qGzeeEFWnc81QSSX5rmY/WWdYWSdaLYoA3zwlw/53re+tjmbj4+Psdbivecfj4949OgRr919g6fPP+H11x7yycG/2H/4No//+zHee/720b/59je+QlVVWGs3BZ/3nj/9/SPqquI733xrM28IgbIsCSHw1w//uRWL8KPiS3zVzsjF0EZPgvDnqeI37X8A+N3sIV+3c0SENnoyDO8Pn/LO6ccAvFPe53WTMxG5LQkTkT8MR7zXHQDw/fyL3Dc5qQggFGL443DE7/2zmw/9n//qtzHP89XDnZ5ijCXN0lW0hsCX33gTYwzDsCoU0zRlHEfmiwXeeZ4ePGYaRyIwm82ZxpG8KNZzGZq6QkSwScI49CRJyuQmZrM5Xdvyy5/98EZz4qpCN9cmhBgDwurb/3n9LqzPAEL0hHjxE7GcJ5O4KgVjDBe+Gp4Prn5UCptOQSmllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSnx//AyMLxp2YTpwqAAAAAElFTkSuQmCC'),
  ('zima_wings_lod', 'Lodowe skrzydła', 'wings', 1500, 'data:image/png;base64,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'),
  ('zima_aura_snieg_snow', 'Płatki śniegu', 'aura', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAkUlEQVR42u3UMQrCQBRF0bf/dgKBNEOYGQgJJDALcAE2WlhZprFLYy3PykqyAOM9O3iXz5cgLctiSaq1WpKmafLfRVjX1ZfNTintjp/n+Zhh+r737Wnb9vlhj+P4NXQYBl83O+e8G6GU8ruB2rb16f5y13W7I2KMx7yAEIIlqWkafy6CzwgAAAAAAAAAAIBjeQNmJkik/2xQ9QAAAABJRU5ErkJggg=='),
  ('zima_aura_prezenty_ghosts', 'Prezenty', 'aura', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA0ElEQVR42u3SsUpCcRzF8e+9998giGa02ugguLQ46Cv0Du31Cs5BSy+Rg4MIDg6CzaKbkxgkhAStXdMb+b+/FsN3uPd8prOew4Gj7kPJ/nPv8ZRz5fPl0gZP5VyVDwCmF037JaU9fwdvjJtVXg/f3MfLIOsDhAAT/8O1K8E2BQ+ts3MW5vPzgNlzxRo1RxhAFIEZdEcJt5048w9wAOu7KgVX5Gq4wkUBXzd11vsNEJOLAUaHLSu/o9BPCENI9h+8WYqIiIiIiIiIiIiIiIhkyB8CoD6tYNLNxAAAAABJRU5ErkJggg=='),
  ('adwent_hat_pompon', 'Czapka z pomponem MiB', 'hat', null, 'data:image/png;base64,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'),
  ('adwent_mask_broda', 'Broda Mikołaja', 'mask', null, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABEUlEQVR42u3UIY7CYBAF4NdQEsoRCA5XQbgGJ0BUktT1CiRILBhEEzAYNI6gG0JS2dZU1K/tdtb8b9W6lWvovs/NiElm8jKAiPxn3l8M2Ww2HA6HMDM45zAej1HXNc7ns9f7A0RRxNFoBDPDYDCA7/swMwRBADPD5XLxlDMREXljr9eLh8OBP3WWZUzTlH3Yzf+teb1e6ZxD27ZYr9de27aI4xjz+ZxBEGA6nSLPcwDA6XQiSTRNg+126/XiAM/nE8vlErPZDPv9novFAl3X4cN8uM8vTCYOq9UKXdcxDEOQRFmW/Yr98Xjk/X4nANxuN1ZVxbIsWdc1i6LgbrcjADweDyZJQj0KEREREREREXkX32KAfMDxLoVFAAAAAElFTkSuQmCC'),
  ('adwent_aura_gwiazdki_snow', 'Złote gwiazdki', 'aura', null, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAk0lEQVR42u3UMQrCQBRF0Y91JqIW7iwggssQEQsLC7sEVFLFIkLSBKzcghuwzypE7J6lgRB7M/d0U94Hf8zwdY2H8q150Hw8X7/7q2zRz4GyrVN9m0jvUo9qrHIftkKLdC7VU12Os84R8l34vwPd85FOa6d04zojzknU3xNJloHMzA6rwLt/AAAAAAAAAAAAAD74AKjlLL3ZXlTQAAAAAElFTkSuQmCC'),
  ('adwent_cape_gwiazda', 'Gwiazda betlejemska', 'cape', null, 'data:image/png;base64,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'),
  ('adwent_wings_aniol', 'Skrzydła anioła', 'wings', null, 'data:image/png;base64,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'),
  ('sylwester_aura_fajerwerki_burst', 'Fajerwerki', 'aura', 1200, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAgElEQVR42u3TMQqDUBBFURchuAKXEUghsUoTRAiCbQoRt2IR0MYPRlEU1xQIuI9nZyW/jnBPe5uZgXEcYDfcItn60qTWXnSTTrv8HMb6uRd9gsfhEkOVSF9P3ft52DPTy1+lvB3Pe4T6ercOb8rY2l+1EX8EAAAAAAAAAAAA/KUNlQMmEWG+BNsAAAAASUVORK5CYII='),
  ('sylwester_hat_cylinder', 'Sylwestrowy cylinder', 'hat', 600, 'data:image/png;base64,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'),
  ('sylwester_cape_konfetti', 'Złote konfetti', 'cape', 900, 'data:image/png;base64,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'),
  ('walentynki_wings_amor', 'Skrzydła amorka', 'wings', 1200, 'data:image/png;base64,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'),
  ('walentynki_aura_serca_souls', 'Serduszka', 'aura', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAArElEQVR42u3TMQ4BARCF4YeGZEkIF2CjUEs0Cp2CW7iBZqNSCI1CJyFikz2DXqJyAJ0jKHSatRnFqsgegP2/ZpLJZJJ5yUiI7Uotk6Ttu6bKudIx81Z2LLftVuvZstj8CsEfeCZJwXDyVwFlJekU3vXwD6rnCopkysftj8GMLqO9hdEzcVmwWP9uODPHtWu1a3PHTTxi0x//93tMnUb6/h8AAAAAAAAAAAAp8QIu3yy/PDBt0AAAAABJRU5ErkJggg=='),
  ('walentynki_hat_wianek', 'Wianek z róż', 'hat', 500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAB+klEQVR42u3VPWgTYRgH8L9pl7uclyZv2mguXiLVktiEVi/oJRURhzoJCn4gtFFU1PiBiyKCSLq22K2uFisWEUv9yKLYTaX1pFQUldpBO1ShxooVQzU+DkrawZscjOfzm/68z8sLz5+DAypcw8Bm6vXEydMapkC2ka5tzVHgWJwuqo205JRBcDq1VbddMnw+5fwC+jwJ2yUnj1x1fgG1+6K2S/r3xP64AFelFzA3VbSdDd2ugeMLuCQfsJ1tObvI+QUcrOu3nc0+Lji/AJcqwRImhbvT9O74AIlMjMLdaRoTKfLvjPz7BYQ6kjTsW0ciE6NQR5JeHbpMeqdJT0WaRFuUpKiC5VUSvkzMosXswXSkFy65GrFqNz7cmYLeZZIlTBLtUdK7UvT+xA3SO00aFSny7W6g4OlmGvImybt9BWnnDHrY3kNLTzbRXa9Bvl0rqepvF1D69C13a38Nso9WI379OQ7XP0DxRQGaosFaW0Jh8A36sipywxuw6sIItkXymHv9EZq0DPc3fcf0lQnc3KviqGUg3v8MmdA9FMdnoCsaLKOEmfwk8jvcyDxJoH7wJc7oI/j69jN0OYjRplJlfObuZKD8O5PX1M1n42dWWoLlM2X9fF68MUQL7wGAe2H+9a7cXFs+kxL+32bGGGOMMcYYY4wxxhj7L/wApc2t6F7p5UYAAAAASUVORK5CYII='),
  ('wielkanoc_hat_uszy', 'Uszy zająca', 'hat', 500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABY3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3sicGl2b3QiOlswLDAsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMCwwLC01LC05LC0xLDEwLDEsMl0sWzI0LDAsLTUsLTgsLTEsMSwzLDJdLFszMCwwLDQsLTgsLTEsMSwzLDJdXX0seyJwaXZvdCI6WzIuMiwtOSwwXSwicm90IjpbMCwwLDEyXSwiYm94ZXMiOltbMzYsMCwtMS41LC05LC0wLjUsMyw5LDFdXX0seyJwaXZvdCI6Wy0yLjIsLTksMF0sInJvdCI6WzAsMCwtMTJdLCJib3hlcyI6W1s0NCwwLC0xLjUsLTUsLTAuNSwzLDUsMV1dfSx7InBpdm90IjpbLTMuMjQsLTEzLjg5MSwwXSwicm90IjpbNTUsMCwtMTJdLCJib3hlcyI6W1s1MiwwLC0xLjUsLTQsLTAuNSwzLDQsMV1dfV19BaBOGwAAAy5JREFUeNrt1U9rJEUYx/FvVXV190xmTELCLhgCgRwiBMOCBDzkDXjwkIuvQPDkRUHYF+BBD+7Riyfv4mXfhXhJNksyczAihCRqglMz1dV/qspDMrMGI2HVyCL9OVU/RddD/aiiBNeePXkaXV2RJpqyrgBQUqJVwqQsaLxHSYkQAoBePkfjG2zl6OdzhBiQQmLchH7e5c2P3hX8wbMnT+PYWd5+/N6d9b29vZhlGUIIvPdUVUWSJGxubgqAg4ODOJ3LsoyiKBBCsLW1JQCOjo6itRYpJf1+HyEEIQTW19dv9AZIpoMQIzFGXFXSSXN88DTBMyomdLOcNImUdUWMESkldVMTiWiVEGIAYHy9+cifTde/q352dhaNMfR6PYqiIM9zFhYW0Fpzfn4elVIYYxBC0O/3cc6xuLiIEIKTk5PonCNNU7TWaK1J05TpesfHx3Ftbe1GCOL7z7+NZV3Sy+eIRHzwaJUAgrK52rAQAgE0weNDQEmJFJKqqZBCIqUEwHtPnua4ytHv9hjZMQ/ml5iuP3b26t/r/2+rz+1uorXmwRcH/PDBGjFGtNasrq4yHA7pdruMx2PWvvqRsw/foGma2fzh4SHee7TWPPxygPn40Wx+ZWWFwWDAxsbGjQCStz7ZFdyj7z77JlZNRRM8E1fMwhNCcFt9DrDWEmKg0+lgrWUymQDQ6XQwxhBCQMsE7z3GGObn5ynLEqUUzjmyLKP0NcYYlFJYa1laWsIYw19egfvyy+gSBMQIjW9wMZDrjJEd31ofj8dXJ0QqLi8v6XQ69Ho9mqahqirqukZrzenkAmsfkuc5FxcXLC8vY62laRpOT0+5eN2jrr+FEAwGA7z3/30A73z6/kudsOe7z6NSihACaZpSliUhBJIkwTnHaDRCSokxP5OHDYwxOOfY398nTVO2t7df9Ht8d797D+BlVdXVC2QbR1mWszsMUBQFOzs7Lzb49T/v98oFMH1mfysns7sfQqAoCrrd7r/eT75qAUgpGY1GvJZ28d6jlMJ7T13XOOf+/wFMr8Dhrz+RJAlJcnVIh8PhbNxqtVqtVqvVarVarVar1Wq1Wq3W3/M7b76/VllBdBUAAAAASUVORK5CYII='),
  ('wielkanoc_hat_pisanka', 'Pisanka', 'hat', 500, 'data:image/png;base64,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'),
  ('wielkanoc_cape_pisanki', 'Pisanki', 'cape', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACvklEQVR42u3YS0hUURjA8f85cx1thlR6jT2kaBFEUJHQCysKslJoUVTkQoqgiIKINlELe6K5sAKLVhVBIPagwJ6IICERPYmiQHoYpkyOinPnjnPnnntPC6P1LNrM7f7g2x44H9/5vo8jACrqYpp/6PWNuCBPiIq6mF6yI4ZZfQBJCINCXLJIDIooZq7ZzLuJO7H6hhg43oJRtTGng9XTx3mRCAOgd1YNUSvF3cowYHH6SRsfptViZYYZiW5DZ21SXxIAaNfDTySAsmyuL0tDx1l42MDhdZtwzDQFRYUIKZnz8SbCkH8TkEvkCwNAK49BZVG87ghxx2SC1CxI3OFTeAdIQc/MLai3fX8SoH1VAQaAO5al9nw9LzaVEgMqn8OkSIiwENhxExESlH3v4KsPn4ABoNIOxeUNrOg8CUimzGuioCRK64ezGCWSquQuhmesBe7lnACRTz3AyypCkTBTF5xnkVqKm3G48/McAxvn07t8HvezV/9eXHteTpFXFTAz0Y2ptqKSGb6VVSNsBUJT3vWZ5IjHiKkJFRq+7AESoD+2Cq08hCGR4RCzf7TTf/kSI2WfKV45iNnWjD1k+XcKuOks03va6Zu1AXP4KAlnP7v3tXDlmMOQ9qhf3oCbXuzLPWB8DHrwvXQNqb6DdFVPIB5Psv3NXvbUXiQ8KYI9WIXxcxTl1zEIGmGE8Ow0ax7E8ewMoNGuh51IoVI2pT1dJPy6CWaHLMb6R2msv8DNwqW0lqym8cRFpvc+xXM83IxiILrYvz1ASAGe5kxLAYf21xCVYZquRdDeelQyg5ACrVz/ToGSHy+R3R0IKbiwuZNTDS72rdvYv0yMZ49wRsfQr577sgJERV1MZ0YVkckFhCMhnDEXIQXSECDGG6RtKrKmS1GpgTVjYU4HR/vf59W/QCAQCAQCgUAgEAgEAv+R30/1x6i82Ws+AAAAAElFTkSuQmCC'),
  ('wielkanoc_aura_platki_snow', 'Płatki kwiatów', 'aura', 900, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAWUlEQVR42u3TsQ1AUBiFUcMpRCyiUCnEGlqRV7zIW8gaZvh1Onpxzgb3S25VwS21U/x2fO7miOOMtRkfI5RSXgPtW//tgEs9vA5IKUXOOXwFAAAAAAAAPucCdEIYf3wHOLAAAAAASUVORK5CYII='),
  ('wielkanoc_wings_motyl', 'Skrzydła motyla', 'wings', 1200, 'data:image/png;base64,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'),
  ('primaaprilis_hat_blazen', 'Czapka błazna', 'hat', 400, 'data:image/png;base64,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'),
  ('primaaprilis_cape_glitch', 'Glitch', 'cape', 800, 'data:image/png;base64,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'),
  ('urodzinymc_cape_trawa', 'Blok trawy', 'cape', 700, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACeUlEQVR42u2XO2tUQRiGn5lzNlly342QizEhNxOMqKAosQro/7Cytre1EiFgoYXW/gMFEYVAinhpQgySi0nUxCXmstnsenb3zJyZsdgQ2y1s9nge+JqBGfjeeeedGQEwM5F1/EPmVvOCBkHMTGTd+OwA/ZdakSnJ5kKB0eku/LSktTNFuaQJDjWF7ZDlu9+ZGOioa+HVnWJDCCEBnHUE+Qjpwch0FwgIDjXzz3co5hS6bClshwBY6+qqRkECbL0/BmD51QGVI03pl6JajJi8nUV4EIUW6dUmWFdfNZQAfVNt9D4sI6SgWjSMPVb8XPrNyts8o48UUWhRgT0RwNVVjYIP0PtCodpS3Hjjs/Rsl3A0y/S7FK3NHvNf9rjyNAP7il0aa3frFkBFFhVZUp7kwmAXkXG0p32OAs31893sFxWCWp45Fy8FJEBkHE2+R5MvWdzMo43l4/oBvhRUtSWdkqzljmMZgj7At70S/Zk0n9YPmTxXc8DFoQwC+LB2gDYOT4rTEIydA0Z622m/dZ/Lwxn8k0YXVvYplDVXx7oZP9tBX7Y1viEYRpa91w8QQHPKw1jH1FCGyFiOAk1VGVRk4+uAtmt3CLVFCIEUUNWGpa08yjg2ckVSviR3GMTSARLg88snSCFI37xHRRmcg+G+Dpx1DPa0UdWWnkzLSQjWVw11BM50pimUNW5uFk8KhKilvQFwoCPLxm6JJk/G8xoUQuCcwzhHEJrT1Jeidg0KIejPtsT3CKjIImXtqeOAIIxY3DyiWNE0eYKKMqdNxfIvEBnL11yJMHJUlMGcdCCEYPnHMaH+OxY3ByQkJCQkJCQkJCQkJCQk/If8ATyILTpFO0pEAAAAAElFTkSuQmCC'),
  ('urodzinymc_aura_kostki_ghosts', 'Bloki trawy', 'aura', 900, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAoElEQVR42u3SOQrCUABF0fvjWIikEbTQXhA34GrciTtxB/a2CpaCRQhYRRBxACMETRySb+Eu/O+Ur3xccJwBGM8GtlQx2OK37NcJ80lkXDjAA7AW4sMTv1uj2alyDO/OFFAGaE0zRu0GyTIj2MUMbZ2NIwd4AO/csgjOfApLv+eTvnK3CoguDwBW2yuegdMtRUREREREREREREREROS/fAGl/S4r/sIZbQAAAABJRU5ErkJggg=='),
  ('dziendziecka_hat_smiglo', 'Czapka ze śmigiełkiem', 'hat', 500, 'data:image/png;base64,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'),
  ('dziendziecka_aura_banki_souls', 'Bańki mydlane', 'aura', 900, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAoUlEQVR42u3UIQ7CQBCF4VmOQDgDhsPgsBgclGRJwKzG1RBMDZSymwaxiqugOQGGGwyqoqEcgO7/qREj5j0xIokzzbCNdx09VF4TkXw2NUm1YOuozey916qqtGtv76L2sgC3KVvB1tfbV9DsUquISAjhZwnLk//PghbHonX4Lis6gzh71t7+gHl+0OHTyHs8kNKu0voBAAAAAAAAAAAASMAH76UtVEz3wkUAAAAASUVORK5CYII='),
  ('wakacje_mask_okulary', 'Okulary przeciwsłoneczne', 'mask', 400, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAd0lEQVR42u3SwQ3CQAxE0V3WWhP3EIkygAPl0QAF5ZKekEJgckEIUCrI/ne0NYexnBIAAADalP8Htez1vS47WwnlpHd4fk0/m+l5z5u6kFvoPEr98Sq3kFvoNDx0uNzkFmriTdxCtXSfstW6dsoDAAAAAAAA27IAfWwaVe9FU5cAAAAASUVORK5CYII='),
  ('wakacje_hat_slomkowy', 'Słomkowy kapelusz', 'hat', 500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAABACAYAAADS1n9/AAABFnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3sicGl2b3QiOlswLDAsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMCwwLC03LC04LjI1LC03LDE0LDEsMTRdLFs1NiwwLC00LjUsLTEyLC00LjUsOSw0LDldLFs5MiwwLC00LjUsLTkuNSwtNC41LDksMSw5LDAuM11dfSx7InBpdm90IjpbMCwwLDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzAsMTUsNC4zLC0xMC41LC0yLjUsMSwyLDIsMC4yXSxbNiwxNSw0LjMsLTExLjEsLTMuMSwxLDEsMV0sWzEwLDE1LDQuMywtOC45LC0xLjAsMSwxLDFdXX1dfVXhoZ8AAAvqSURBVHja7dn7b5xVesDx7znvdW4eX+Lc7SR2EhPHdhJICMmGhbINTVkorYBVsgQWELtbqVut1J+qqpWqldo/oL+0ldpVK8GuIGTRQikXQckGAiHBGMd24iSOEzuJL7EdX+f2Xs7pDzOgLqpUCLaEtucjjUZ639H7PjPneZ/znDOCW/Tiz/bp+XyIY0uiWJHybaJYIwVYlgQgiBS2JQgjhW1JokixqmEVSmmyqzZi25L3Xv01e/ZtQ6XXUpNNcvVCLwnPxqldTzbtM3blLJYU3P30S4Il8pt/fVRnMy461YjvO7x15CXuvnc79etaCSPFxNBZcvkQy5IsX7+FKIp548hR2nbcRu3azdiWZGbkIt/50a8WJcY316/XAnBF+XIFrYm1RgIaSEmJAgKtsb/wOQnEQKw13x0a+j/jsW81yIVCxHf3t1O3rp1cIeD1559j77dvZ2VzB77rMDLQRb4QUdPQipSCyaE+Pjp9gc6P+jj42LdYvWktN2fzrK33aViZwamrR0qB25Alk3SpWrsG17FxCle5cTPPUjp9soc//+F+3KaNlKYWaFqZYEVdklUrq4mVZmxQ0915loce3E3tsgzZTIKB1Ulam+pIrqjD8xxODPUvakwtnkdRKZJSklMKIQRpIShozUAQYAEbXRcNWEBJa3whsIRAA0Nh+KXuc8sJoJTGqdvEpd5O6msS/P73DmFZkqv9XfiezfINHVQrRWG8n1de/ZAn/uxHvP9hPw99/zGyK7JMXukhihX3HzxMKYjIjZ/HlpLaxq2kUx7jl7p5581TPPD4YaJkbkkT4I8PH8RdXs/8+U4W8iF/+MRTWNVJpvtOE4SK6jWbuffhJho3rWJ8sJuFUTjw+JNYUjJx5QzStcmu3Lho8cjKuy8lBa2xhUACYWWgFaC0xhOCktYIIUgKQag1OaXISInW+ivd6ysTAjzX5vSJT5maKZCtSlBdlcD3bGxbMpcrUgoiglBx/4HdKKWQUhDHijhWnDzeSRxrorh83LbKU4kUAsuSKAUPPLiHmmyC1188sqQJUCxFRFHMa69+QDbtYtkW0XT+85iiqByX41icPP4JlhQUiiHFUojv2tycLeL79qLFYwmBXRnQQGtKWhMDOaWokhIbSEpJDAggUApbCBwhsCrlX33Je32tCjA11MfDP3gSBEwMniFfjFjfejuFYkh+/Dwlralb18ZCvsRwfxdSCGZHL+KVkjzwxA8oFEKimxcJI0X12lYcx2ZsoJsbUUxzx51opRi5+Cm3tbcA55YsAebGLjIpxzn4kx8TFAIWrvdRDCKWNW0nI+DKO+8ShoqpxBSPPvssGs3FM6epSrl49Ztpakjw9pvvLFo8gdZMxzEZKSlqTbYy2Epr5pQiqiQGQLFS+ufjmFTlc/lKL7CkFaAq5eC7FmEU49hWuTlJOGgNvucQxYqZ+RKx0lRXJdBa49oSpXSlPAkQEEaKUhDjew6uayMECCEoFQNuzuTRWuP71pJWAMeS1GZ98F0EAikg6duQdMFzkEIQKcXsQkAQRkxNl6ek+XyIEIKZuQJK6UWL57OGL9SaGikJK8diwBcCVRm4SGtcIZBCICoD7wnxlZ7qr1EBwF/Rws2hXgq2hVu/idrqJMPnPiEIFS3b70RrzdC5TzhxrJNHnnma4x+c54P3z/Djnz7L5b5OAJrbdjIzl2f8Ujfz+ZDlG9pI+A5D/V18erKb+w8dpiqcXNIE6DrVQ/uuHzJx5iOSCYdU8w6wBNN9p/Fci8zKjbz3wlHu++ufMDV0hunZEo1bdlAKIkoTFwhCxbLGlkWLRwBpKZlXikBrElISak2y8u5Vuv7PeoNCpUmUlYrgwJeeAuTXidKSkjDS5IsRVWkfS0qqUi5ClM9Pz+YRwLfv24ltS9IJm4cOfQ+lNbYlqK3ysB2JZUkcW+K7Fr7n4Lk2maTL7Xu3U5X2iRfx6frf7Lz/QbTWpFMuYaQATWlqAceWoCGV9Pi9h/8IaUlm5wMyKZdcPsC2JMVShCXLT+FisyqD/NkqIKcURaUQ/6NSFLUmrCwPrcqLSrO4pBVAa83oQDd167aSrfKZvNxDsRSRXdvK6nrJtf5yJUivaiGT8rhx+QwAN66co5oamtp2UiiGnO86xbJqn8yaVlJKM3LxU6rSHsvWt5MJIqaHe5i6dmNJE0DmrvLJh4M0tnRQiEKGjx1jdiGgYXM7YaQYHeyhWIw4PnmZmjWbmc6HTJ/8kEzSpWbNZjQwdrln0eJJSMmlIIBK4ycrTd+CUlRZFq6UlJTiahh+3ii6lSVgUNkzSEi5tAkghKA26xPHMXPzRaQE37PxXJsoiskVImoyHqmEW57jXZtcIaLBs8rzVSFECKjOuEzNFFGZIkIILFl5qiyJbUnmI0XCu/UOu+uF7+swjKlr3IJjWxz99+fZs28byxrLGzr5iQFm5wMsKVBKUwwiTr7fza69HYRhTKEYUp12yduSIFL4no1SioHeC2zdsYVkwsW2JZmUQ+cvD2lLCvxlzSitefPIS+ze20FqRTOZlM/opV7in3UyF8e4Qny+YZOQElnp/tGavNZElT7AqXT3sjI16Mr5z8p8XFkuxpXVQkpKAqUIteY3GzboqHKNUmU6+ey+FiC/Yr/wxRKArGlmcrCXZMImvWoLx478grvu0ZSCmNWbOrAti+mrvbiOxbtvnSLhpzj27qf85d/+lKG+jykGMS07dvPGP/wT937HwnUt0qtaSPgO08M9TEwX6O/q5cL1W98IOv5uF08dvgdZk8H3bFbWeGxsqKZ6bS1SCk6NXOD0yV6eeeIe0iuy1FanuJBxqEq55Y2gWNF9eoCTJ85w+ODdLF9Xj/RszvyXTXNDlmw2iefa9EeKk+938wcHdtF822pUKaK7xqO1qZbshgbiUsTUsMWuwUHBN8gtB/Nvf3WXfvyZQ8xc7StfqLqZ2uok08O9zC0E1G9oI1cIeO/lF9i+exvrW+/g5//8HO177qa5sR41c4koVtSta0NrGB3oJuHZrGrZwexsnteff479B3ZT09hO/6Uxtu7/u1uK9cTRv9B3tDVw+ewnRLFm87adlEoRubF+pmaLRIm1zOdKNK+rR8wNMp8LWNHcQRBEjA/2ks14jBZr8VyblcurKNy4AMDK5m1EUXmZalmS0WINqYTHhsY65q6fw7ElItuE49jMXDtLKYiJkg10HPj7b1QC3HIF8BzJcH8XK5racR2by32dvPdyDw8++RSv/uO/cNe+chl/5NlnmZxe4MrZTqQQzIxcYtaapKahlfpsgonLPRx7+xT3PXqIE79+gW1BhNbwJ888TRCWe4Cb16Zv+Qvm8gEf91zl3VdOsntPG3NnhgEYGRyhKu2SXRkRx4r+S2Mcf+0YHTtaGClcJeG7jF6bwZYSt6a8wTU2MceHb73HHXduYXB6EKU14cwsxVJMzeospSDi7MUx3n/tBB13bIGUh+tYTF2/gWNL6hvr+aa55Wx87m/26CBSpBMOuWKELct70AC+azGfD/EcizBWKKXxHItCENG2dT1CCLy6Dbxx5Ffs3L2VpG8jqxpxHIuZkYt0nT7LgccewXEsxgbPopTmvkX6o8X4QgIc//mj2rElTs16PNfmjSNH2b6rlXUtHRSLIRPD/QgBNWs2EwQRuYnL5U0SIFYKkWkklXD5zxePsndfB6nlTdiWxfz4RXKFiMZNbcwtFJkZHUBrjSUlriNZ1bQVpRRvHHmJu77VQWr5RoqlkHDmCgKByDTgujY3r18obw9LQcK3SdQ34zk2r/ziBTru2MK6lnamZwvMjAxQnXFxazfguTa58QFmcwH3/+nLJnG+jI//Y4/uen3vby0ex8fH9ZUrVz4/Njk5qYeHh7X5tX53fL5YDKLfHtdr165prTXpdJrh4WE9OjqqtS5v416/ft0kwe/KFND39j7teZIo0ojnzxJriA/eRvv+E6Z0/j9gD48USCYslIJoLkYKQXyjZH4ZwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMwzAMw1hq/w0l0GRmZjp+XQAAAABJRU5ErkJggg=='),
  ('wakacje_cape_palmy', 'Zachód słońca', 'cape', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACj0lEQVR42u3VP2gTUQDH8e+7uyRtoqkxqK1KQWgREaFVKKhjURdFK4KbKA5uUtxEdBERq4PgpiCtQ2lRxKKSwYIuQlGQFlz805r+NdYm3jUml9zde89Bundw6XkfON7yuOHHj98TAAkrpfmH6kFFsEaIhJXSnZkTpGPNGMLAFDGk9jGERcJI4ikXT7m40uF9cRjz5NlV/Vg+7V8TQVh/D42vqjSYaaT2AYGvXGpyGYGBRuMGzt+rShEmFsCd9Ab2NLSw3khQ1wGBVvhakbEaUVphyxofa5LDDqBDGMCp0kssM8bs1gvsLPQjhEG++TwV5WEiqOuA36oe3gbkjpc5+jxD6/f7AEyf/wX6DqlGAyqKFgHT8z4Mha8BBsCRZ0nenXbQWjN5xqH1QRpuFuDaAsQFhbJkZc20Uqv61lQDngyfJbN3B+LxLdSNGb5dHQZGwHPh+ney9gAz43kYuh3ODUjELXxforWkVnyEZRqk0h7ELdylh5TLNRoa4uHdgJ75/cRjbUAfnYVjICUfgpd0Th/CzG7Cn83j57+GNwB75BnGxi2sVwHOwABISatp8qU3R3tfEV2roOyllREIXwBN3d2oy5eIPcmRXZdGFn8y1v6Wrs8HyZ7LIouLBAuzlF4MramBW3UAzqtR0ghKg4NgxSDw2QmMXxyl456N9mqoXyFuwN0umyujPq976sRiAUKA70vsuQJveqDkVJnMV+nNAUqHLwAhBBr4ND5GS1sHi1MT7Np3gK8TYyxXfbSCmblyeBtQqdYRCNr2dFFxPZq27ebHUplk8y62NyWZK9hsFjYwFc5XwPMkWmsqroe97GKaBo2mwDQMSk6VcqWO5wehbEAkEolEIpFIJBKJRCL/oT+QmVMqnfxhvgAAAABJRU5ErkJggg=='),
  ('wakacje_aura_babelki_souls', 'Morskie bąbelki', 'aura', 900, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAkUlEQVR42u3UKw7CUBCF4TNdQ2/L1lgDSBQGREkghFBTEkRDwjUsrYI1dFAVvIKm9//UiBFzjhgpcTYMk+bm6nvJTN18akm1UNZXH+YYo4fNyX/tjcpr4PJweQta7FuXpGJ7/lrCrI3/WVBY10+H56vjxyChany0PyBf7lwyKct0rxZp/QAAAAAAAAAAAAAk4AH2uSWqVZ8uqQAAAABJRU5ErkJggg=='),
  ('wakacje_wings_papuga', 'Skrzydła papugi', 'wings', 1200, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAABACAYAAADS1n9/AAAQM0lEQVR42u2baZCdZZXHf+d5l3t7ubc7nc4CSWcRErJ0FoIICRDAQh11tKZKSj/MoJQlijVTLmiVjqXWODOUOFVSI85QUuAMo4674ggUbkMIAZyIYNZOJ4GETsja6eXu977Lc+bDc7sD6LiNRst+/1+6+q33vu9zz/mfc/7nPM+FDDMa8rt4yKJNn1KbRojxURsTVY9xeu9d8rtc6MDGTyo2RbwQgFb5EKf2fE4yF/4BCDBw+a0q4oHxQJVcYREAxu8gjRugCVHtOJq2UJSocpTTQ3fLb+pwY0JUUxBDrnsR4gUAaBqhaokqI1gb4QXdNCcPZIT4fRJg4Ss+ocbvBIHl3/ggXhdoAigc/stvoDYCMYgYbBrjBZ2AkMY10JS4cZrGxD5G9/37L33noo23qQK5wiLUpnhBN2BJkzrG6wBNsWkL4+VYdPeb8YsQjYHfDfve8PcYP09j8gCjQ5/PyPBrwP+10ntcZ8V9H8e2QHxHm2gUgl5HAJs2QBUvLGKTGqjFJg1sGrWjVsj3XECusARUdXT43l/onIWX/YOG3QtRG4NaxHiobWHTVjvyW6iNURTEw+sA23Tr0BhWPvBx0jp4Odj/phXaGN/L//WuDL9GBhjY+Em94N4PY1zmRVPwusCEoBaSSUcIrwMO3fAlxHiAoDbCePlpx6EWE3STRiVGH/8QcdqkmVRf9O6usFeNeMy/5k7SuIYYf/pzNmkAiogB8VAbMXDnWx0BWuAXIK2BybtnJSUI+kAM/Gzz239l1pnRBFhw6cfUeM5yjYn9nNn/BZmKxuVf/ShehzOu1wnxJKhCbg6kdUcCE7rrJoCRmz8PmGm2iAlQTfDCHk5seReCMP/az1E68j1OvyRFD1x+q4bdA4xuuwVFmbf5Dud0E7RTfh7FYuMai+58Oybv3pnUnBTBA1KwkXN+POHo7RdhxzVvm/5eC17+MTVBJzZpIMbn+e0fn9HkEC2fp/hAQ6EJC//iJozfyZGtn+XaQ8cwoXN+Uj5rXCykrbbBE/dXwjYJ3vkFRAyqCsDpbe8HYM4VnwJVjN8BQPnYI5weukcABi77R833XoiqtjVEi9Pb3gcI8zZ/hqkOQ0Q4//a/cim/rT8wjoS2BWkDglnt9TXcNRQeedn5LLz6HRgvx5Ef/StUFPoN1BTpPTGjCeBPF4GcgMDzD90NCTAGW5YugKrl2tMnMB0QdDuDqnVZIZgFkjiDawqmw6V7BU5vuwWAeVf/CyKCTSPUOvUOOk0QAJs2UbWkcRUAz+9i3ubPoppy8tH3ADB/82cBi9fhnC+u2pBMuuWGsyCtgq27dWgEj8w7D/ICFp5/+B5HGF9cGqsq1GwmAmkqhAKTFrrFWTMAWsDpFIAtHfO5pn4STVxkmcBF3VSk+UWwFdi+pH/6wfM2fwZVi01qqFo8vwvxO7Gxy9kiZwNPvJA0rmK8PCIeaVzB+B2oTZiz8Va8sIeTW/8GQTi5+r1s2D4GxukRxInA6IzzK02XlbYMnA9WXEWaUOgVKCu0FCKFTgEvkwY+g2uJcVEbikfZxhR3DkGiMMs4QnjwiJnP5tGTSOAUNx5E4648bL9gNoJw6b4zaAoj7/o3bNJw6V686egW4yFeznUJUwIR2p4DEXH3eaHzrFpQRW3K3E23sfjumzABbF8+G4BXDDsipDV3uwAmBw/PPt+VtKRd2gouC5TXrUKAggmwaolR4OQMJ4AIAR5VG2MQDFBdt4rup/ZCybooiRU8QQLw8i7CxMDPLneOv+TpMdcZJJBUXLs25Xg3G3Dt3OjjH0FR5my6zan8Npqlg4SFAU49+j5AmXvVPzsR6eXaLWGKmBARR7qL/8e978kV/SjKpbvHXDeSBxsDZeucbpw+IYHowtUURKirZdJGFMQni3+Q8bnXaqJKp3gEIggQtyOy86k9rm422qJpXLm6dpKnL5sNKBc/Po5XcB2B1+kI4OUhLsOxW+7h9BMfaveaztT9G29FbUL11HbO7P/ii+y/4OUf1XzPhQCc2vb+tpB0NXrOpttYfNc7Seuu/NgYgh43AAr64Ker2kQYGuPhjvOc43PiUr0BBtdiUQxCSWOK4jOhCX3iI6d+OLNFYA6DihNmZZvSLR6dYrDA2IaVzN4zDHUnmoqDMUoflzw9jvguC6QN14fH47DjKkcMQVBV5l75aTcYQqBd86U9LXwpWpURwu6FiHj0X/YJTNgNNkWMz6ltt3BmrcsegrBu2xnSpptBaAQXbz8DAk+u7KMoQnmXD70GLEyuWUmHWJpqaalFUQzue56xcaYB6prS1Y7+GKWkCTUVUpQ+E1AYOFurK/tCSJVrWmAb8LPLXC3Wdh1/+c5xMC4TjNx8B4jgZgyOAGpjyscfZezgV38u6lxGUC3M3+QEYNJCsYhNmHvFPzFwxzuwLTCd8NT6PkRk+r3rHh3H64DKoRDKSmFNPC0yR3s9rCohgi+GZjurNDSlb2rCNZMJkKCkKKpQ0xQPwRdhSWknKAz3rGHB1mEoCIULonYkzwZVNvxk3PXanpsGRmOuPfO6QExAGpXbbV0HqlA58dgvdP5ZEnxJgs7zNFdYBGLc2FcVrJA2pnpGWLtlnLDPacR4AnZs7nPiboqoQyF0C5W1q+ifeApEONO7gapNCUWoa0q3+IxnGQC/IL6LfrXkMCwt7wSEw8V1LCnt4KLSbmQ9IEJlfwixctXEKbxuF+lqwe9yjvF7XGZIyo4ARgSbNFGbUjn5+Nkp4S9BVD1KVD1C4fzNiHiI8bA2cmNeccOdoNeJTTFOe1z82DgmD1v9edAhFFZMOXYHiDDaczH9k087kvVuIMRQ1xQjmQyU0txXakstS0s7f04VD/WswUc4b+s+KAp21GIC4crKKXZc3TfVwzmZJzI94JGXPCm2LVpJ/Teyds7v1MDk2quU9pRQXtA5Wvee9qX1j46zrWee41gD6BLqmwapa8rS0s6zOx/qVry3OEheDPNHt87sUXBX2KvTDhM3JZsSW9PGRqcF3NSV9dvGEc91ABKCrccghmCWh1o4+p47QAyV49sYe+brv5WR+y64XgvzN2L8DhZ8+t2YAOKJFPE9NEkJZnmkdbCRZfer+91GVLvGT61/6rvoWf87/dAmVLU1PrO7ABGZCmJULcd7NxCrJUFJUFpqedljB9w9EVAQNo08j6btcaxxrZkGAbbZJK17mBxUTjyOGP+3dj7A+LPfFBFREOZX3wndHl6nhyp4XR7RWOS2oTtzDD54jB8vWOJGv3UlbihnXruKnBgitQQIk5qwrrznbJZ6wTh6xhJgb2GQVeXdoHCgZy3nt2ulIBzpXU9LLbSUJAG/x7hRquchPsTlGBMEaAK20eDgu2+cFm/jz37rdxJZY898QwAO3GRc8lZl2V1fwPoBfiF0w8IIJMjRrChBXd14uNvlAAMsK+2aLlb7etaysrQbBY70rmf26S0zfBLYxt7iGpaXdrGjOIgHFMVn0eQOFKVKQBRDOmHxPfA6nCoXnOOHb3wbIub/Fe2/kggv6B70plgBVn3126CQ1qtIEJLPCbT3KFDneEUZ6VlPijKuCStLuzjcs56lpR2UbZKJwH39V2iv+Cwr7WJHcTXrynvY37OWRJWqpsw2ARdOiSig+lTI5ScOoUmMBCEHb76B8We//Qepo/PXvU+X3P4pTD5EPPiRmUv/lVP7xDDcsxYBqpqSwzBY3s3O4iDrynvYVRykID5zRx+Z2RrAqtLETcg8hN3FNVxU2sWThVV0iKF4/xAnrU93r4EUui+JgYUM3n8ETeI/aB1VGyFBiG3F7P6zufQD1Z+GNJtKFCvF4jDPv3IFAgyWd3OwZx0NdTucEUqLbDvYN+IGP04tQ0UTflxYyaWVIY497KMKSXtDpVS2rP7Os6i17HnDwFQSYdbSN+rE4e+e00iaN3izVvd/hV3XfRmAwQeex+vootmYi1XIBUKlbFm4ZZjuDS12FtdQ15S8GECwqkxoNgiS4f4rtFM8yjbhssoQO4uDxChzvrWfxa9KqPwkIG7b6cpT+/ALfaTVSffhIIdt1Rl60zLitEWUNs4JCTqCghrxGLz/qDs53FlAbQppiqrlu95i+nqESk0ZuC7h8Pd9jl+/DItyVWWYHcVBEpQA4cIzj83oEmBiVWK1hO0hi48w51v7p3voWl1pRUq5qlN5FzyP9nFgTJhn9X2H6Fr0mnO26OKKt7Ly68PYVgMThKS1EklpDPEDbKtBf68wWVZ8332H3oKw7MFn0Om5ADTVMqmZCPRX/OAg9aYS+oJepeS/NgQIaQqHHvKZd03MyA8CXlcbxusskpTGsEmECUI0TRA/xOQ7XzSl+72nLTGYXB4T5kmqk+7/ME9SGUeThI0nD7C1fzmzr4yYfCKk3lTiGJbe9wxyHSz+/n4myopV4JUzmwCmFbkev1JXDn8v4ILXpkSxEieKMcLRHwYseXUCqsRjx12qFcG2mogfklZLpPUKeg5bKrUpGkfE46dc2k8ibNxiai6cNqr0Xxlx/OGA8ZKlIyfEqbLwupjRbSFJMvWcbBDkN1rQbClhINSbiqol8H2SVHl9dYi0UWP1f81izxsXs+bBY6TVSfzOAmm9im018Hv7Scrj51b9q3O66egirZXxOgvYVgMVQfyAfW9ZyeB3nuO6M000bnFffAldnY4ctYaSpoq1EGUVwGWAYre4tqlbOPrfIYtfHfPnE09jWw3E87GNGiu++DS7X78AABtH2LgJxhCPnUCCED2XLZUm2FYDELyuIjZq4nUVMblOhq5fzupvP0tSnXT3GI/r7UEGrosZvt+nXHVkTyzkw4wA/uBNl0/X72V3frGdSi86W9/DPGmjing+K/5zB0NvWcVF9z6JCfNOhOU60bjVPk14bhDVTyJegG3WMGEerCUpnWH4hg2s/PIu0sqkE4SJO8ySlMdBlTdF+0jKExz+61va40KAh2Z2BpgceVAmnntAJp57QA5/4ANuuAN4+W40ibHNOsYPEc9H04RV3zzA/hsvxbbqiOeDwLMfuJmJ5+4/Zypw8rkH5egnPolt1kEV8XyGb9jARff+xN3gmSm1iJfvQlM3/LFRxOG/fS+TIw/K5MhDMjny0Iw/EPCisI0bpxHP56L/+Cl7r1+GJhHieaTNGmm9gpfrQOOI5fc8wf63X45tVNunfv1zvvC4dhyvuwebtBh6y0pWfW0ICXKk9Qq21WRq4yipjDN846Ws/MoebKuGZMfAXtxRvfRC7+LXKSjRiSdYfs/jLspV8bp70DgmqU0ixseEOQ59+L0I5pxG/wvRs+g1KmJYcuvt7UhPpsuC2nS6hA29eQW5BVdj0xaloz/IjgH9MgK8yLjGR23ChbffTdqsgbWYfCeHPvhuVO0fjTF7Bl6lYnxedps7iGqTGI0jRv7uI0z9lm3yyPcyx/8mBHipgcGd81MbUzr6x3mWvnfx61U1cT9E0ZTSke9nTs+QIUOGDBkyZMiQIUOGDBkyZMiQIUOGDBkyZMiQIUOGDBkyZMiQIUOGDBkyZMiQIUOGDBkyZMiQIUOGDH9q+F9a/x0mP8xQdAAAAABJRU5ErkJggg=='),
  ('urodzinymib_cape_rok', '1 rok MiB', 'cape', 1500, 'data:image/png;base64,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'),
  ('urodzinymib_aura_konfetti_snow', 'Urodzinowe konfetti', 'aura', 900, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAeUlEQVR42u3TPQ5AUAzA8edjZjQ6lUksRnELDiDxMRISg2uYTC4hdpPRM1gsLzEi/9/Upk2TNqkQwGNO1sm/7aTfkykoZZPkyiU921AO6utIdqklhzb+1JHMezK7uzjGRdk8rJuy5oeVdkUFrwIAAAAAAAAAAAC8zwlDgRijsWR4fQAAAABJRU5ErkJggg=='),
  ('urodzinymib_hat_tort', 'Tort na głowie', 'hat', 600, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAEACAYAAAB7+X6nAAAHlUlEQVR42u3dX4hc1R3A8e+5c2dm/2SzRSvEP8Sm5LVCgy8p2AeLL/YpjSGt1Ae1FNpAHwpV0WAbSNPUopBqqUWqLYZWqdH2RSmBYmslSEMWYrEp/gkJNiQmTbI7u/P/3tOH2Q2NrrsDYu7uzPcDw9wzd+fCmfM753fu3YdfYBkxxrjU+RBCYIDFdows9LALdIAJYA6oQiiv7v4naGktID0Me6+DEWAc2H0djB+CdPV3zwBYTgqvf+tmpv5zCupAhL+9d4q/37t5ILq37PI19Clgof8RmAY+M58KSkANwuTq7n/qFF9GG8j+L/cvqAFrTQFD4dD34PB987N+Bt74LvzzwSHpfFzGwPc/izE+en2M8R8xdmKM9RhjPBzjY9fHWFv9/XcPsFz/WzHSnv+l2kAFGJtvz0FYs7r7H5544omYJAl5npNlGXmek+c5MUbGx8dZt24daZoyPT3NxMQEnU6HSqVCCIHZ2VkuXLhAjJF6vU4IgRgjo6OjADSbTdrtNs1mk2q1SrPZJE1TSqUSpVKJLMvYuXNnoT/gmVePxT89NsbWH7Qol8tkWUaWZ/x537Vsuf8io9fewMEH4bYftmC0Cu0uXJ1ycAfctg+a757imR81+foDkSzPKKdl0lLKHx+ZZOsDNd4++R5//fU13HL3GcZGRsmJdDodXnmyyq331rh5+1fCil4BBt3519+J07UZut0uI9URKuUyMUK722Z8ZIyrNmyEZgNKJQhJ770aYLoOa8d4/+ibjI6MEoAsz2h3OoyPjpLlOd0s48LMRaZrM6wdn2C2PkulUqWSpnSyLklI+MLXbil0DIZ+E9hoNmkdeJPxsXE63Q6zvz/CzNwMM7M1ar87THbuA5pPvgYhQLNJ9vhfYKYBo2Ow7zVq9Vnef/pVGq0meZ7T+sNRzl04z9nz/+XMb1/n7PlzdF/5N2fOnyWPkekXp2i0WtTmZpl+ccq7gKLNNeo8/vZO5upzJEnCI2/dR1pK+dXPv8GFW9cB8NNj36F17izdxhy73/o2dLv8eMdGGls+T6Vc4anju6g3GzTbLX72r/up1efY9+g21m7fRAiBp979CWlSIgmBZ44/Qm2uxi9/cS+NL1+/8jeBg+7uL10Xk9B7zlMpJWR5JI+RCIyUE65ZU6HZyRkpJ7S7Od08UikldLKcUhK4WO/S6uYkSbj0g/auFcjySKsbaXVzKqVAK8sZSUtEInmEGCP73zjtHqBIh//+m1hO00sb39psHYCx0RHyGPnc+nVcfdUkjUaLEALVaoWz5y5QrVYYqVY4fuIU7XaH2mydybVr6HYzsiyjUinT6XQ5e+4iY2Mj1GbrjI1UyWNkrt6gnKaEEPjq1u8bAEWvAO35GZwmgXa3N7PLpUA3i1w1XoYwnytD73yaBEpJb4afr3coJb2/zfLIaKVElkc6WSQE6GaRTpYTgdL8HWNa6l0nRjgw9UGhYzD0j4J7AxXI80h7/pFHEqCbR3Lm3+eX6yT0AiMEest+CLQ6vcEFSJPQG+zYm1lJgHo7I5m/PSbppYd2llMuJZR8DitJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJ0lCycOQyOlOnl+x/+YvrVnX/+6pZ8f652UVfwyLffxPpxoOX2unGg+T7bxqIvlm0pA8vnTzB8/fccan9/D138NLJE8OTAj5utt/w2TWmgGFIARpcBkAfDuyZ5MCeyY9tGwADbvvTL7Bl/Y2X2lvW38j2p1/wNtDbwAHYA8Rl9BMgn8RKGODntjViZ+r0Za+FzxaW/MXSQj/f7+f6K3oFGHRFD0LRK4h7AKD17JEljz/t8wZAwfYe2/GR410PbaZ616Yrct4UUKCdt28oNAXsfvm45eOLlNcOFRoAycRmy8cX6eHtdw51/90DSJIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkXWEWjlzGoBeO7KtkzFLVw4dBuvEgAN13blu0PfABMOyev+cOALY+OL1oe+BTwFIrgClgldcOdn4PNwOgDwf2TF5WQPrDbVPAgKeApTaBqz0FeBs47HuAuIx+AuSTWAkD/Ny2RuxMnb7stfDZwpK/WFro5/v9XH9FrwCDruhBKHoFcRMItJ49suTxp33eACjY3mM7PnK866HNVO/adEXOmwIKtPP2DYWmgN0vHw8GQIHy2qFCAyCZ2FzoGAz9/wIe3n7nUPffPYAkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSdIVZuHIZQx64ci+SsYsVTp2GOT7bwIg+ebRRdsDHwDD7qWTJwDYyvSi7YFPAcNePHqQU4BFo4acAdCHA3smLysg/eG2e4ABt2X9jfNHRxdtexvoHmD1poC4jH4C5JNYCQP83LZG7Eydvuy18NnCkr9YWujn+/1cf0WvAIOu6EEoegVxEwi0nj2y5PGnfd4AKNjeYzs+crzroc1U79p0Rc6bAgq08/YNhaaA3S8fDwZAgfLaoUIDIJnYXOgYDP1zgIe33znU/XcPIEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSdIX9D2dl4VaShQjWAAAAAElFTkSuQmCC')
-- [/kosmetyki-swieta]
on conflict (id) do update set texture = excluded.texture
  where not exists (select 1 from private.migrations where id = 'tekstury-0.32')
    or (excluded.id in ('zima_hat_mikolaj', 'zima_hat_renifer', 'zima_hat_elf', 'adwent_hat_pompon', 'sylwester_hat_cylinder', 'wielkanoc_hat_uszy', 'primaaprilis_hat_blazen', 'dziendziecka_hat_smiglo', 'wakacje_hat_slomkowy', 'niepodleglosc_hat_kotylion')
      and not exists (select 1 from private.migrations where id = 'czapki-0.33'));
-- tekstury Halloween i świąt dopracowane w 0.32.0 (cieniowanie, obrysy), a w 0.33.0 dziesięć czapek z modelem 3D w teksturze
-- (kawałek „mib-model” w PNG: stożki, uszy, poroże, rondo, śmigło, kotylion na piersi): podmienione raz, później zmiany
-- z panelu admina zostają
insert into private.migrations (id) values ('tekstury-0.32'), ('czapki-0.33') on conflict do nothing;

-- ===== Pety, ogony i plecaki (od 0.34.0) =====
-- Model 3D w teksturze (kawałek „mib-model” w PNG): pet z kością „pet” (miejsce przy graczu wybiera gracz: lata, ramię, chodzi),
-- ogon i plecak na tułowiu. Całoroczne są w Sklepie; świąteczne w kolekcjach świąt (themes.items), adwentowe tylko w kalendarzu.
insert into public.cosmetics (id, name, type, price, texture) values
-- [pety]
  ('pet_smok', 'Smoczek MiB', 'pet', 1500, 'data:image/png;base64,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'),
  ('pet_kotek', 'Kotek', 'pet', 1500, 'data:image/png;base64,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'),
  ('pet_pszczola', 'Pszczółka', 'pet', 1500, 'data:image/png;base64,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'),
  ('pet_aksolotl', 'Aksolotl', 'pet', 1500, 'data:image/png;base64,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'),
  ('tail_koci', 'Koci ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABIXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMjAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwzXSxbOCwwLC0wLjUsLTEuNSwzLDEsMSwyXSxbMTQsMCwtMC41LC0zLjAsNC41LDEsMSwyXSxbMjAsMCwtMC41LC01LjAsNS41LDEsMiwxXSxbMjQsMCwtMC41LC03LjAsNS41LDEsMiwxXSxbMjgsMCwtMC41LC04LjUsNC44LDEsMiwxXSxbMzIsMCwtMC41LC05LjMsNC4yLDEsMSwxXV0sIndhdmUiOls2LDE4LDAsMC44LDBdfV19zlxoYwAAARFJREFUeNrt0rFuwjAQBuD/Ll1CQuiYIOhCHKkQ3v9JuqEOqURWSqiy1P47UFFS6NbS5b7JvrPku7OBM1W1ZlkuiSsWi0eW5eoiV5ZLOlcP4s6tWFVfMedqVtWaP90TxwnjOL1671+T802ez6iq2G4b+X5wOn0gCbTtMFcUcwJA277IsbmaIgoRgYjAew9VPa2PcUUI7xBRNM0zAJ7K6fuD3HIAd4NpiCCEgOFr1uy6HcbjCbz3KIo503QCEcHhsMdolEBEkOczZtk99vsdAIDkZ2MCgFCNQBIhBERRdMrfuuGLH+Dcil33ClVFmmbw3qPv30ASSZJhs3n61wKNMcYYY4wxxhhjjDHGGGOMMeY3fACZFme5x8ObmAAAAABJRU5ErkJggg=='),
  ('tail_smok', 'Smoczy ogon MiB', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABGXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAsMi4yNV0sInJvdCI6Wy0xMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMS41LDAsMywzLDNdLFsxMiwwLC0xLC0xLDMsMiwyLDNdLFsyMiwwLC0wLjUsLTAuNSw2LDEsMSwzXSxbMzAsMCwtMC41LC0yLjUsMC41LDEsMSwxXSxbMzQsMCwtMC41LC0yLjAsMy41LDEsMSwxXSxbMzgsMCwtMC41LC0xLjUsNi41LDEsMSwxXSxbNDIsMCwtMS41LC0xLjUsOSwzLDMsMF1dLCJ3YXZlIjpbNCwxNiwwLDAuNywwXX1dfajeSWIAAAJRSURBVHja7dLPS1RRFMDx733znuO8eb9mlIxyoTMLw0rKijbRok1QUGGLIEIhijYtoqJli6AgqP6IyAgiiSCiHxJERFD0SywaGA3MMTSd5qc6zXu3jQsHHEJ0UXA/q3vPPZd7zuUIFjmWeCSjjgvAtl6BYTQQbohw9FSnYAm9iadStwS7Trj4QcDJMzuXzDvSdk/uO5+g7/TWmvM7V9qloQsOXxgRAHevJqShCw6dSwuAgWtJWSz79F78JgDk0HYpNr8VAP6bbhna8W7J95ZDX7yJOg7r7W6Gxx6i621s2tDN59THupcNK4QRiuD7PoYRrptn2hYh3aiJPbiRlMXZgEDC/esL6wACCTcvtUlDFwSBxLVC3L7cLnv2eFRKPj+edEnL1CiUAvIvtkhn9wexah/gy3lS48+xHA/fr/J+6DWOHat7OaBKNjuOaXYyP1eqmxcO2QS+XxM7cDa97MIzj7vkur2fBMDXgY2yo2d4xRMg+pKDMuo6hIRBMZcnFltLxS8yV6gQcRqpBnOUcnks18OXVSqFCl58ISdfwfZcpmfG8GIt6FqE7EyGeLyVyek0pmMh0MhmM2jCwHSi6FqYUq5A/+j+FRe/GnQ9Ck2NSUYmXuHGWjC0CFPTo1iuRzySJPV9ENtrotnsIJ15Sdhu4OdsinxuirjXymR5At0Mk69MUMjNELUdJstfuDVy8J9o8K8TcLzrmcz+Gsd11yDQyOd+4rjN+PI35UIB07aQSOaLFYyoRv9wz3/RmKIoiqIoiqIoiqIoiqIoiqIoiqLU+gMIldagOL/umQAAAABJRU5ErkJggg=='),
  ('tail_diabel', 'Diabelski ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABNXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsMC4wLDIsMSwxLDJdLFsxMiwwLC0wLjUsLTAuNSw0LDEsMSwyXSxbMTgsMCwtMC41LC0xLjUsNiwxLDEsMl0sWzI0LDAsLTAuNSwtMy4wLDcuNSwxLDEsMl0sWzMwLDAsLTAuNSwtNC41LDguNSwxLDEsMl0sWzM2LDAsLTEuNSwtNyw4LjUsMywzLDBdLFs0MiwwLC0xLjUsLTYuNSw4LjUsMywzLDBdXSwid2F2ZSI6WzgsMjAsMCwwLjksMF19XX1TLOxNAAABO0lEQVR42u3QP04CQRQG8G9cMzOQUM8s1CyEa6DFiihq4gX8g4paGe9gYryHWhlJxJtoYWXYGwg7m80+m5UYFq20e79q3pf3TfGA3MBa2jeGMOfM9+lwQX5gDB1ZW8j7xtDJgvzYWjr1/UI+sJb25v7/aLVm83ujUej8paWvR6gUOkoVFrpKYbdcLuRbWiNcsB8qhbaUhbwtJbo/7G9qPZtfg4DGaYq3IKCo2aQUwEu9/m9HEH1jqKM1Rs7BEwI9rXE7mcATAmtK4TlJEGcZdkolPMQxPAArUmLoHJYBrGuNp7y7oRTup1N4QqCjFEZJApdl2P7WXZUSj87BA9DTGsO8282755UKCAABcERIiaCEwF0c42o8Fpe1GqVEuIkicVGt0nUUCTDGGGOMMcYYY4wxxhhjjDHGGPvdJ7MFbDthgyiWAAAAAElFTkSuQmCC'),
  ('back_mib', 'Plecak MiB', 'back', 1000, 'data:image/png;base64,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'),
  ('back_skrzynia', 'Skrzynia', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABBXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMsMS41LDIuMjUsNiw0LDVdLFsyMiwwLC0zLC0wLjUsMi4yNSw2LDIsNV0sWzQ0LDAsLTAuNSwxLDcuMjUsMSwyLDFdLFs0OCwwLDIuMCwtMC4zLC0yLjQsMSwxLDVdLFs2MCwwLDIuMCwwLjUsLTIuNDUsMSw2LDBdLFswLDksLTMuMCwtMC4zLC0yLjQsMSwxLDVdLFsxMiw5LC0zLjAsMC41LC0yLjQ1LDEsNiwwXV19XX1ybZFvAAADVUlEQVR42u2Wz4scVRDHP1Xvde8v1PwBJv+HyCYuTkw8SSCIehDRXCLkGg/m6A/woIjZeMhFcslFchB0xIOCAQkhehG8GFz8eZIg7rIzme5X5eF1z7qxR0fRQ8b+3Lpfdb2uqm/Ve0IH6wdLr82JQQCozVGBIII7iEBlTlQBh6vfT4Q5OHyodHMnGahmf+aONT7ds50KqAifftft9/SZsx5i4Pwbr3auHxsccVVl+NEnf1h/4uRjXhYFly6/KwCxy4HjnDqqrJawM4aVUtgcGojz/KPKaAKrpRAU3vrAmJfKnGc2lBhgrYTksDnMCThzXJkkiAq3a3jn426/L5x7xUMMjEcjzr74kr/28rmOJAhu3vm9uzMaj6fPnQkwBzMYV7kabcXMYVJDEaBK2TY58+OwXORvx1X20yrLmrVkeW+VblHduvUzlhLmxvLS8sytktnMBJRl+ecJCCp89e3aVI7JINk2IvDFzVWWoqICuxMDduaOXwQ+/3oNc2elUHYrw3wHcL7cugeAUWUsRyX5r50+Ll54/S/bzd1nJrCu077nbgWYc/2bbVoVFSqo5ABubO2ggKpQmxOEv8WNre2cZBFqd6IIInDt5jbWDAFntgLmIQTFZrRACEpKe0mQw4dKv7NK0lTeyYMpeX4XtenlBEGzTWUQJNsU+jsJOtOBKU1bBW2ia2JToPa8ps0QNHcKzS3hrQI92xpw9Y7BONhY9xgjVVWBQ4gh+9YcqJmhqsQQmFQVBw7ch5tx5b2hAMiDBws/fUwJTY+//aERVXh2IHkI3oYywObQcODUIEd57wq8+b6jwHODHGURcjLOD51J8mlg5vsTWzXtGTX3u8N0/zYpKu04y+tm2f9nP1T/XBodRCFP3SrBagm15VMAhNEERhPY9b0/KWO2/WU3H4+5b4W1pewHz9P+2o//7o/+V8gD9xeez/q9CrWSl6YlWvmmplpt9ZJle2klT26D2uD6T3dHAjoZbKz7Iw8f6ZwiTz950p96/ISzIGjnS1XcZ8QoLBTdN0GzmcdISmnfMbKQCUCEouxeqqoaM2PhW2BWlVNKqOriKOD40Q03s2lg7YVBVRk8tO4atLkdGjEEkhkiCzYIenp6enp6enp6enp6enp6ev5P/AYMTZdkxWrSqwAAAABJRU5ErkJggg=='),
  ('back_jetpack', 'Plecak odrzutowy', 'back', 1000, 'data:image/png;base64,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'),
  ('back_mis', 'Plecak-miś', 'back', 1000, 'data:image/png;base64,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'),
  ('niepodleglosc_pet_orzel', 'Orzełek z koroną', 'pet', 1500, 'data:image/png;base64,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'),
  ('niepodleglosc_pet_zubr', 'Żubr', 'pet', 1500, 'data:image/png;base64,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'),
  ('niepodleglosc_pet_bocian', 'Bocian', 'pet', 1500, 'data:image/png;base64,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'),
  ('niepodleglosc_tail_bialoczerwony', 'Biało-czerwony ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAPoSURBVHja7dTNbxNHHMbx78zu+m2h3iSQJiFNDDEEiEyQoEVVb3Cteuq1PfbGof9Bz/1DeuqpRUK9FIlSkBpFCKK8EefFdiAEOyF+We/7TA9BKlIdJO77uc3qeTSj3fmt4D0PHvypHadIr9ejULAxTQPf97l160vBAAsL/2jLMomiiGw2i+d5BEGIbRfQWnPz5hcDe79/dUd72zvYwmAt9DhfLqNqDRKteZNE3H1TH9j7ZfyCzgmJIQQWggRNoDXfvqoOzD99uqiFEARBiOu63L595385+f6i3e4wPz8PCGq1OpOTk8RxzEmUSiiVSkxNTXF4+JYwDLl+fZ5KpUIYRif23K0d5jJ5ZjM5Jq0M/k6N69kClWyec2bmxF5PKT6RBgA7cUCgFR8ShhHtdhulEvL53MCM+f5ibGyUhYUFMhmLUmmKlZUVbPvUiRtks1mWl5cJw4iXL19y7VqFxcVFRkZGaDQaJ/YSNEuBhxTHX0AKwVroEWmNFOLE3ikpCbUm0Zoxw0IKgfGBF1CtVrl69QobG1Wmp6cGZsT6+pr2PI/h4SHa7TYAWmu01uRyOeI4xrZtjo6OsG2bfr+PEALHcWi1DrDtAkop+n2PoSGHJEmQUqKUot1uMzJyBs/rU//hRzK1OoHWFC+WCatbxFrzOokozc7ydqMKgD1zAW9zC0MIGlHIhUwWC0GMJtEQao0tJa5SSAGx1gDkxfFlHv/jV5IkodlsMTw8hGVZ+L5PsVhkdXWNK1cuI6VkZuaiAJDPnj2jVJpmc3OTlZVVyuUyURSxtLTMxMQEnU6Hhw//Ym5ujt3dXXq9HpVKhU6nQyZjcenSZcrlMoVCAd/3GR0dpdls4rp9btz4nFLpPEEQoLZrXLRyeEpx+GKDM4bJhGmRFZLmiw1mrCyeVvQ2t7j8bjzOmRlWA48jlbAfxyyHHgpNVyWshx4SEMCrOES/e769vc3+/j6madBoNGi1Duh2u+ztvcY0Der1Omtr6/+NwNmzZ3n+fIlezyWfz/P48WOiKMZxijx69Df5fJ6xsU+5f/8+QkhOnxa4rkuz2QLg8LCFYRg8efKE2dlZHMfBMAw8r4/v9+l2u6yvvwCVcJDExGjQ0FcKW0pCrZBCIoUg0BpPJbhaESpFoBUjhnXc05pxw2IvPv63FA2TgyTG1xpTSF7FEVIIvvv6G8FH+KgwwL17v+lcLofr9nEch06ng2keT6JpWiiVUCjYdLtdcrkcvu9jGBL3p5/xd2p4WnO6NE17e4eskGSFIPnsHKqxi4EgnBwnt7tH8O5qf/9666PPmEqlUqlUKpVKpVKpVCqVSqVSqVQqlRrgX4TP5lwd75MJAAAAAElFTkSuQmCC'),
  ('niepodleglosc_tail_orli', 'Orli ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACo3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAsMi4yNV0sInJvdCI6Wy0zNSwwLDBdLCJib3hlcyI6W1szNiw3LC0xLjUsLTEsLTAuNSwzLDIsMl1dLCJ3YXZlIjpbNSwxNCwwLDAuNywwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCwxMCwyLjI1XSwicm90IjpbLTM1LC00MCwwXSwiYm94ZXMiOltbMCwwLC0xLC0wLjI1LDAsMiwwLDddXSwid2F2ZSI6WzUsMTQsMCwwLjcsMF19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAsMi4yNV0sInJvdCI6Wy0zNSwtMjAsMF0sImJveGVzIjpbWzE4LDAsLTEsLTAuMjUsMCwyLDAsN11dLCJ3YXZlIjpbNSwxNCwwLDAuNywwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCwxMCwyLjI1XSwicm90IjpbLTM1LDAsMF0sImJveGVzIjpbWzM2LDAsLTEsLTAuMjUsMCwyLDAsN11dLCJ3YXZlIjpbNSwxNCwwLDAuNywwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCwxMCwyLjI1XSwicm90IjpbLTM1LDIwLDBdLCJib3hlcyI6W1swLDcsLTEsLTAuMjUsMCwyLDAsN11dLCJ3YXZlIjpbNSwxNCwwLDAuNywwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCwxMCwyLjI1XSwicm90IjpbLTM1LDQwLDBdLCJib3hlcyI6W1sxOCw3LC0xLC0wLjI1LDAsMiwwLDddXSwid2F2ZSI6WzUsMTQsMCwwLjcsMF19XX36KSWOAAACcUlEQVR42u3WT2vUQBjH8e9MJslmN5s9VBA8WIseFKyvovQFSL0t9S34mnwDfRX2UGpR0LaCuOKl2ENdqJs/k2QeD4p62pZk29N8rkPmgV+eZ2YUSxwdvZXZbMb6+n2Oj0/Y3X2p6GDv3iOZNRXPoiEfbMGr82+d9jk5+Sjv3r1nc/Mpp6ef2Nl50Wmf/+lli861OOew1hJFUeciA60ZKI0DGpHO+5RlSdM0LBY5ZVmxCksDiKKIpmnIsgxrbeciBkUpjp+uxdE9gMEgoW1bgiBgMIhvPoA4HhAEASLQtm3nIg4hUZpIKQLVvWutrRiPx4i4Xj/k2gEURc5isUDEEYZh99YVoRBHKUJI9wCKoqCqLGma9hrJawegtUYE4jgmSZLuHSBCrDQaegwAJEmCiPsbxo0HYIxhMsmo65q6rjsXiZWmFenV/r8pRGA+n9M07UoCMMsWv24/57yuMCbim+2e+J2913z/eMzdJ4+5/PwFptMrv9nffyPGGMqyQERQSlMUOdPpVLFCy88A56hESLVmpIPORSaTCePxmNFoxHB4vVFK0xFaK4bDEZPJhKZpVvbXr90BAsRKsXAO1+P+zvMc5xzOuStn9/DwQIbDEWFoiOOYtm3RWrOx8YDLy0sODw9kbW2NjY2H6sYDSLVmVjusCH2yV0phbU1VVRiztCTz+ZyzszPiOEZECMOIPM+JooiyLMiyjIuLH7fTAQZFojUjrbF/Tt8u6rohSQYEgbnyBbe1ta24RUvPgBahco7cOcY9zoAsG2Otxbl2ZS+4WwmgEqHtdXP/u76MCUnTtNeL0vM8z/M8z/M8z/M8z/P6+wWqOhUpo/iZOwAAAABJRU5ErkJggg=='),
  ('niepodleglosc_tail_kotylion', 'Ogon z kotylionem', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABeXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTUzLDEuMzY3LDEsMSwyXSxbMTIsMCwtMC41LC0xLjgxMywyLjUyMiwxLDEsMl0sWzE4LDAsLTAuNSwtMi45OTMsMy4zNDgsMSwxLDJdLFsyNCwwLC0wLjUsLTQuMzcyLDMuNzYxLDEsMSwyXSxbMzAsMCwtMC41LC01LjgxMiwzLjcxOSwxLDEsMl0sWzM2LDAsLTIuNSwtNy44MTIsNC43MTksNSw1LDBdLFs0NiwwLC0xLjUsLTYuODEyLDQuNjY5LDMsMywwXSxbNTIsMCwtMS41LC02LjgxMiw0Ljc2OSwzLDMsMF1dLCJ3YXZlIjpbNiwxOCwwLDAuOCwwXX1dfb4azx0AAAIVSURBVHja7dDNS1RhFMfx77kz915mmhnJQKZc1aZFBAbSagppqxEhZAZu+q9atJFaFLmtbSlpiI3iLqI3xIh8YZz3uXPvOS10pGlw50Lo+aye8+PhnOc5wpHl5femmlAq3Rb+srj41gqFIcbGbvTl5fJHU00YH7/Zl6+ufrAo6lIq3fqnzztTTZiYuNOXb25uWBRFfX3MzHpnEZFeFkUtgiBEJCWfLl+3NELeS5FweL2pStbz6JrhAZEZeS9FhDH6ZaNvbo/XO2SzWcIwHLgQhiHNZnMgT5IY3w8GG3oeSRIP5IVCHs/zBvJqtUoURcd1vV61VqvRm0KtdmCqsYERBBkajQZmZnVNaJiyrzFNVWqasK8xv+MubVMqR/VWHNFW5STp5xev2LU3r9iefEAXo1xes+9TD/FFOP/iKdv351BgbW3VPt+dxRdhdGGeb/cekfNSrK+XbXtqhroqV1+/5OfULIqxtLRoOzOP8UXIPXvCj8kZumasrCzb1vQcPkJxYZ6t6TnUOO4TBAFmxt7eDiLC8PAFdnd3AAiCgGw2y+GChJomqBkGnPNSxGakRPgVdxERQgTF+NrtnLgA4Yyp1Q6sUqng+z5JkuD7PqpKJpPB99MkiSIi5HKFU3m7d9YWkM8PSTqdptVq0el0GBkpSrF4SdrtNs1mi3q9fmqfdxzHcRzHcRzHcRzHcRzHcRzHcZz/yB9zCgfhoyxhZQAAAABJRU5ErkJggg=='),
  ('niepodleglosc_back_orzel', 'Plecak z orłem', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABDHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSwxLDIuMjUsNyw4LDRdLFsyMiwwLC0yLjUsNC41LDYuMjUsNSwzLDFdLFszNCwwLC0zLjUsMC41LDIuMjUsNywxLDRdLFswLDEyLDIuMCwtMC4zLC0yLjQsMSwxLDVdLFsxMiwxMiwyLjAsMC41LC0yLjQ1LDEsNiwwXSxbMTQsMTIsLTMuMCwtMC4zLC0yLjQsMSwxLDVdLFsyNiwxMiwtMy4wLDAuNSwtMi40NSwxLDYsMF1dfV19SrIczgAABLBJREFUeNrtmM+LHEUUxz+vuqer5+eOWQWzoieFIKKGFRTxIogHf+FFEBFExf9CBBG8+l94FcSLIp78kWwUWePOrgkeElFBcTM72z+mq7rredjJGrMzgeDBLMzn0tDV9Xjv+17Vq2rhOjY3v1dVZTKZYIxBFbz39Ps9fnvxVVoIpQbaxlCFQCKGQhte+u1nud7WR2v3aqmBSISgkMjBJwGwIgigwAu/Xjwy99PPvlATGVBI2ym1r6mbGlWlqio6nQ5RFBGaQGIT8jyn9jXPPvP0EVs3Ir7+hXOO9fV1dnd3abfbWGuZTCZsbW3hVLm7lTAwEYpShEDfRHxXFUcMf3LXfdoAJ6OELDSIwIqJqIG1zz/i16de5LaPP+Sv519hZ2ekp07d/y/HgwYefvA0zjl6vR67u7v0ej3ObWyQJAnr64+Q5znOOeraY23K5cuXuFmOCJBlGVVVMRwOUVWKoqBpGkQMoEQC41CjgABTDXSNmWu8DIFTScokGLpi2HFTapTxk8/zxOZXJEnCPZtf8tkDjx2Z2+l0KIoCERiPr2CMIcsyBisrTCZ7AIgI1lqGwyHj8ZhqWv13AeI45syZM1hrcc7R7/fZ25uwunqCPYm44Cq8Kn1jkFk5hzmGsxAQgY1pTjmrFK9KjZKK8MVDj3PibcOf7zXUenR+CIHt7RGDwQrTsqRuapqmIbUpaZry7bfn8N6jqsRxTDtt47y7aQFke3tLnfNYm2CMoSxL+v0+AEVRkKYpzjna7TZXrowROchOluUMh8ODrAz6VFWF9zXOOYwRTp9ev6m1+OXXZ1VVyfb3EWOwSUJiLWVZUhYFnU4Xm1ryPCeKImpfk9gEIwc+9/o9BKEoC6y1eO9J05QnHn/0xn6MRj9qnu+rqurGxhnd2Rlp03idTgsNodarbG+P9OzZb1S1UVXV0WhLz5/f1Ospy1zPnTurHBPisizx3hNCjYjBe48xMdb+szrG413yPDvsCFVVMZnsYa0lyyZYaxER4rhFmrZptzvHJX7M1Q2nLEuqaor3NQB17QBlb+8KIQTyvDhcFr3egDRN2d/PiOOYVivBe4/3Du8dzrljI0B84bmXaVqWlSji0jQnEYNpWSIRKg2HG91+7RkDg5blpxD4pXZMNbCW9vCqtGbfB2A0py3esgJYERBwqjRAqYFMAyckAiARQx4Ck9BwsO9DQIln5ZOFBqdKQFGgbyJ6Jjo+SyALAQNMQoNXxavSFUOugSIEalXaIigHIv3R1CRicCh29sw1HIrzV1Oz29THpwJE4KKrCCgdMeTa8N00JxahngU5DQedvmcifq89F8OURIRYhB+qggRDLFBoIELoiOFY81b3dn2zuzq3lb0zuFPfX1mbO/ZGd1Vf656YO/b+ypq+u3LylmuPc1NVo0Qy//yQiMEzPw4FIubP8yhTDRwLAQTQBblqbhBIS4RmgThTDcTI8RBAgWiBr0UIC7OsysIgwy16NlxYAc2CEkhm9/hF1WEWjLZEcHrrqSCvd1fVXNMSgioOJZ3t5JXqYUgxMDARBmGizcH/g2uCiq+5HcYzKQNKAO4wMR7lg/0/hCVLlixZsmTJkiVLlixZsuR/5W+Yf5zAcAiCuAAAAABJRU5ErkJggg=='),
  ('niepodleglosc_back_flaga', 'Plecak z flagą', 'back', 1000, 'data:image/png;base64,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'),
  ('niepodleglosc_back_harcerski', 'Plecak harcerski', 'back', 1000, 'data:image/png;base64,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'),
  ('zima_pet_pingwin', 'Pingwinek w czapce', 'pet', 1500, 'data:image/png;base64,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'),
  ('zima_pet_renifer', 'Mały renifer', 'pet', 1500, 'data:image/png;base64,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'),
  ('zima_pet_balwanek', 'Bałwanek', 'pet', 1500, 'data:image/png;base64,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'),
  ('zima_tail_laska', 'Laska cukrowa', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA6nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEsLTEsMCwyLDIsM10sWzEwLDAsLTEsLTEsMywyLDIsM10sWzIwLDAsLTEsLTQsNSwyLDMsMl0sWzI4LDAsLTEsLTYsNCwyLDIsMl0sWzM2LDAsLTEsLTYsMi41LDIsMiwyXSxbNDQsMCwtMSwtNSwxLjUsMiwyLDFdXSwid2F2ZSI6WzQsMTQsMCwwLjYsMF19XX0SDcZPAAACG0lEQVR42u3S207iUBTGcd/CHhNLKe0za2J0Jio4M0qBUqFIWzxg6dQWBTwRhzf5z4WOcQZNJsbL/bvc68vKWit7ZeWVumpxfn7KN6XMxcU5K+/YV0xGowuqsklRXL6Z25VLhGGfhmoRx9FSxlUtTk5iDpQySTJcqv9QyqTpiKpskmU/+bd3nmd4auXN3h9WFJfUnpdrq5V3G4dhn125xNnZKQ3VejM3HJ7RVC2SZMiBUl7KjEYJddWiKHK+KeZSPU1HHCpl4jhk/1X9WLPpajY3NzM8tUJTtVgsHj/nCPuKSRyH7Dxf+L1cTTEZj3OaqkWaJn/ljjWb6XSCr1Vehnx8nDPQHabTCZ5a4e7u5mXwSHfIspS+bnN9PcZVLbIsJdQd8jyjp9nMZk/9bm9n9HoBg0HMtmTgunV8v01VNj9+AE+tMJ8/0NNsTnSHyeSKSHe4v7/jWLcJNJv5/IFYd1gsfnGkVejrDldXBR3tablId/C1Cnl+SZ5n1GSTJLnAU5/evitlxuOCPdnEdeusr67h+x47colGo862ZOD7bdZX1+h0fGqKSRB02JFLxHHIlmQQBF02Vtc+77v/MRhEbEkGcRzhuodsPA+3J5u0Wg3CsM8XqUSz6bItGXhei6Mjn6ps0u12+CqXCIIOUdRnUzLYlAxarQavf1MQdNmSDNrt1ucvIAiCIAiCIAiCIAiCIAiCIAiCIAjC//gND5Gj+3zjqn8AAAAASUVORK5CYII='),
  ('zima_tail_lampki', 'Ogon z lampkami', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAQOSURBVHja7dXfb5NVHMfx9znP06drn6ftxgaMbWzt1nZbHSqSIS6GxCA/FC4NMTFi1Avx1gT+EU0k8YLEBGOi8cIYicOA8UIujPze2qe/Vui2Tlo2tqVb07XP8QICRFsT7p/X3Tn5fp7n5OSc7xE8Y98Hh1V+6S6qqRjuHSS/UADg4ZWcoIUr+/erz6ImuXwOaRp8v76Ns6MBcoUcssPDyqVMy9z05KQ6GXpIZPsAhQcLXFzv5i2rwkh/hNxigZXpdMvcHwcOqOOBZcI7Bvg8t8EJX5mR3RH++vrXlvXBqSEVi8ZJp22iw1Guf3P5P3Xy2UF+sYAW8CI0ydz9Inqnj/9zJtGJtbML7+5Ofq72cCZq4u8K4NkR4FJ1e9vcO94yAIG+bfyy3s0RFhG6xBcy+W4l1Db3tq/My6/sZW7pHifMCi/t20uuONe2XvoN8qW76AEvc/eLLWv0f080ljcRmkA5iuZGHWFobX+QLeYRJQ1Vb3A8WEOVmoiyBlLwpr/cfueaDk5ti1vXb3I6GkYUBI3VGrdn7nB2dBD+bB0TuuTGtWsgBEIKbl6/gfC0Xx8KlHJAAUq1/ubkh0dVtlQApRiLxEkVMghdEu8fJl3MARDti5AtFVANh6ubOzkVN7EzNledfj5KBEnaSaShc6W6nU/3dDE7O8Plxi5OjwawMzZ6qIPfV3s42PmAaG+Yc8k1DvnLRAfCZEt3mV7r5kjwAdFdYS7kNnnV/zdj4Rj2fI7p5S4OWxWi/RG+SK1xLLTMWCTG+TurTFllYruHOZ9c5/VghXj/MKlMivhInMy9HE69wVhslFTaZnw8gV3I4FTrJCZe4OqXPwkAmSlkkV4dFKTyabSAF6fWIJVOIQwNp9Ygnc+gmQZqq8l7QwZWTwjp1Tk14qMj6MfTbXJxvZuPh314/F400+CTuIW1I4S3L8QPlRBTzKOaDgBvyEWQ0BE0ubTWzSE1j9AlCJhURYQEw/LxYyXEYavCRGKC7MIcR31lErExkhmbA54SL07swc5nmPIuMRFPkMraIAS2ncKpN0GBnU0jpCCZnEXVmwhdMjsz8/QEhA4OK6QA5/FREQIECClAiCeLFvJx/9AkmmXQXK0hdIn0eRC6ZGt5A6FJ9E4fzbUaquE86iGaoPGwhlOtI/0eUNDcqKN3+tBMg7DVi23b6EEvTt3B2ayjBbxolpchs5fc/ByqqRDi6TVwthykR6IcBerRnNpqgiZZ/a11w27nuYoBgq8NKmHoWO+Ps/bVbTTTwH8yRvXbNM5GHdmhY50aZ/XcLTTLwHw3TvWC/WTzwjsHKCwVEZpkqKePQulxc5KCwZ4+iitLoBSDPf3cqyy0fYFcLpfL5XK5XC6Xy+VyuVwul8vlcrlcz+kftRWNo4C9j8AAAAAASUVORK5CYII='),
  ('zima_tail_lis_polarny', 'Ogon lisa polarnego', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAQHSURBVHja7dPrTxRXHMbx7zmzM7MzC65c6n2B3RQBF1CbKmmtSWOvsUmttQl/qdE2TTC1lYqAxhuIuoAsuy7s4t5m2Ln3RZvUWnjh+/m8+yXPc/LLyTmCtyzcfxCtFgpkMgOEUUh5s8QHhw5x8bNPBXu4dftOlDQMwiAkigI6HYee3l6iMCIMfc59dGbP3m+zi9GbnR22tl4zlM0hpcS2bDY21jmVn+DzCx/v2Vu4/yByHIcgCEnqOkIKNE1jcjy/Z35xcTFSVRXLsuju7iaf/39Ovj24jsu1H6+iJ3VMw+T7H66gJ3X287r8mtOnzzA+MQFI6vU62WyOgcGBd4/+jygKOT81xdWfppFSomoaE5OTXPrya6Tcv6frSc6dO086fQDP98hmc7iOu2++XC7j+z6VSoV2u71nJvH2oGoqd/6cQ/xzT8vLy0ix/0InR0f44/fbJJNJFEUhnU7zfGUFgN1de9/e2uoqUkoC3yep6ywtLeG7Lrqu02rW9+11dnd59Oghtm0jhOT5ygqe5+2f73QQQmAYBkLs+UgQDx8/jWrVKtlcFikVVgsFjhw9iqZpPHn8mJHREcIw4uWLFwwMDqLqBo16nVQqhVQkjuMQhRG6ruJ5AVJKzFSKRuPvTKPeQFEEXiAJgoD1tTVOZDKoqsrKs2VO5cexrDbdB9KsFQpkczmElDxbesrxExkOdumYpkkQBti2TV9fP2EYEobhO3u4hGHIof5ehBC0221UVaXVamGaJr7voygKruuiaRpDQ0MCQNbrdc5PTVEsFnn16hUTkxPUqlWq29t8d/lbHMehWq1y6YsvcF2H+4sLfDg8TBiFPH3yhNP5UfLjYzSbLQqFlwyfHKbZaFDaLHH48BHy4+PoukGz2eDs2UlOZDIIIRgdHeOrby7TbrexLZvjx45hpkwqlQq9PT18cuEi7XYLy7bIZQdptdqEYUR/fz+l0iabxSJD2Sye51Gr1hgbGcbzPGZmZlheXqZWqzE7O0u5XGZmZoadnR3K5TILCwuUSqV/v4CiKMzN3SUIAhKJBPP35kkmkzSbTa7fuIkADvb0Mnf3Lh2nQyYzgO97FDeK9Pb2USxv09ffD0AqlcLzfGq1Kj09B/F9H9/3qVa3WS0UyGZzNBtvWF9fZ3RsDN/tEPguW1sVAt9HELGxscHIyAiGoRL4PkEQcP3GTXRNJ9XVxdzcHFEUIYD5+XuYhollW9z4+RfSB9JMT08L3sN7hQF+vXU72rVtwjBA03SElOhqAsf18H0f0zQJwwBV1bAsCwEYpkntTRMpwLJtEkqCrq4uHNcloUiUhEq71QQhMQwD33NxHBdd17h25fJ77xiLxWKxWCwWi8VisVgsFovFYrFYLBbbw1+Ff9+bqG9lFgAAAABJRU5ErkJggg=='),
  ('zima_back_worek', 'Worek Mikołaja', 'back', 1000, 'data:image/png;base64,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'),
  ('zima_back_choinka', 'Choinka na plecach', 'back', 1000, 'data:image/png;base64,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'),
  ('zima_back_piernik', 'Domek z piernika', 'back', 1000, 'data:image/png;base64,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'),
  ('adwent_pet_pierniczek', 'Pierniczek', 'pet', null, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAADFHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtMywwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMywtMSwzLDQsMl1dLCJ3YXZlIjpbMCwwLDUsMSwwXSwic2l0IjpbLTIwLDAsMCwxXX0seyJib25lIjoicGV0IiwicGl2b3QiOlswLC02LDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzEwLDAsLTEuNSwtMywtMSwzLDMsMl1dLCJ3YXZlIjpbMCwwLDYsMSwwLjJdLCJzaXQiOlstMTAsMCwwLDFdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTYsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMjAsMCwtMS41LC0yLC0xLjAyLDMsMSwwXV0sIndhdmUiOlswLDAsNiwxLDAuMl0sInN0YXRlIjoic2xlZXAifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzEuNSwtNS41LDBdLCJyb3QiOlswLDAsLTM1XSwiYm94ZXMiOltbMjYsMCwwLC0wLjUsLTAuNSwyLDEsMV1dLCJ3YXZlIjpbMCwwLDIwLDEuNSwwXX0seyJib25lIjoicGV0IiwicGl2b3QiOlstMS41LC01LjUsMF0sInJvdCI6WzAsMCwzNV0sImJveGVzIjpbWzMyLDAsLTIsLTAuNSwtMC41LDIsMSwxXV0sIndhdmUiOlswLDAsLTIwLDEuNSwwXX0seyJib25lIjoicGV0IiwicGl2b3QiOlstMS4wLC0yLDAuMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMzgsMCwtMC41LDAsLTAuNSwxLDIsMV1dLCJzdGVwIjozMH0seyJib25lIjoicGV0IiwicGl2b3QiOlsxLjAsLTIsMC4wXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s0MiwwLC0wLjUsMCwtMC41LDEsMiwxXV0sInN0ZXAiOi0zMH1dfUcZjjcAAAIbSURBVHja7dLPS5RBHMfx98w++zy7rinerVP3DA2LUFt19VL0D3QJ+kXQIRbKIrEuFUF0CCQ6RacOndYuuaaZBVkEiQc9dQivhSi6+zzPPPPt8GgkgYdagmBeMDDfh2Hm88x8FVseDgYiAkbSOqvB14rzk3XFL+4XAwkykAjkPYVIOr9YTdf1tBdkbmVDFfcVRIDXXzdUb3tB3qxsqAf9gRweq7B4+yQHbkzQ3VNSAMsL81It99J3Z4rqlUHKM6ECWPz0VqIopvNIUQF8fPdKbGLp7i3tyPQ3fm70aCgnYSJktSJKBCPQ6ivOvtx5AY+Hc7IeCXt8xWYsBJ6iboTL0+GuoZYX3stUuY/O0Qq5XMDMyDD9dycRIIoiPtw6TtdohdaWFuZGigA0Z8EKxDZ9kO25CL/l+uMLGC/lpNlPi6Hxz1TOdeBnIDSgdXqYsdCUTUOESVpbAa3SYSzkPchoOPWiMcFmqxMSxzG+76OVRimF72eJtr4dOjrQkHM8raBuQICmM5cIRfC0op4IeaXY36b5smqpGVi3wvV5nycDhtPTWW52hRQ8RWyFvXnN0nfbqM6kr3SiYW2+Gx1bIUqEzVjwnz+lZmAtFKIE1iIhNELNCOuRUDNw7WBE24VnjHSEaKBmhNU6LH2zZP5J5MZS944FkljIeTtbO0wgs9XiAFdnw//w9xzHcRzHcRzHcRzHcRzHcRzHcRxn2w/iiOk7amaPYQAAAABJRU5ErkJggg=='),
  ('adwent_pet_sowa', 'Sowa śnieżna', 'pet', null, 'data:image/png;base64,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'),
  ('adwent_tail_sople', 'Ogon z sopli', 'tail', null, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA7nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTEsMi4yNV0sInJvdCI6WzI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLDAsMywyLDNdLFsxMiwwLC0xLjUsMSwxLDEsNCwxXSxbMTYsMCwwLjUsMSwxLjUsMSw1LDFdLFsyMCwwLC0wLjUsMSwyLjUsMSwzLDFdLFsyNCwwLC0xLjIsMSwzLDEsMiwxXSxbMjgsMCwtMSwtMSwzLDIsMiwzXV0sIndhdmUiOls0LDEwLDAsMC42LDBdfV19YYTZPAAAAh9JREFUeNrt1M1v0zAYwOGf7SZp0iYVB+DKASHQYEJCsCFNA4lNHPbfcgBxAHYBiY+tBYmNwmnTBNK2rGvTNImb1Bw2xgo3DhsHPze/tl9/vJYFpzx70zFKKdJ0SBS1MMYAsHR3RpweZ4wx7z5uMHf7KH6QVaa99oFHC3MCoJdPzKdOmwfzdwRAUhmz/n79pP3Ly7VNUxQFuiio+z6P52en+s/C1IKrna/m4qXLfPuyQRi1uD5zg87aOisLvzf+tvPZ+EGDQf8QqRSu6+J5HulwiOt5eJ6HlJJ+v08QBAz6fdzjmOd63Lp25STX09dtEzQa5FmGUorlezfP/AJqpxtFnrGzvYXr1RmNUrqbXVy3PjUhyzKqqqJWq+F6Hoe9HlGrRZZlFEVBrDWu5zLWY3RRkCQJUkqGyYBmGE7lqqqScjym7vv04pjzIFbbXVOWJfW6j5QSISXZKCVoNHAclyzLCIKAeH8PVauhdIrWmrHWCCkIw4jxWKO1Joxa9A5i8jw/ia8sPZyq6qt214RhhDEGrTW+7xPv7+G4LsaYoz0IweLs1TN5DbWd7S2EENT9gDwf0WxGgCHe20VISZ5ntFoXGCYDlFI4E00zDEnTIc0w4iCOaUYhIBgmyV8H/lP/sMfuj+9Mjv+XqizxgwClFEJKqrKiKsvz+QP+xZPnL4zjHFXPcRyWF+8LLMuyLMuyLMuyLMuyLMuyLMuyLOu/8xOiAe1Nn3RF1wAAAABJRU5ErkJggg=='),
  ('adwent_back_prezenty', 'Plecak z prezentami', 'back', null, 'data:image/png;base64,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'),
  ('sylwester_pet_sowka', 'Sówka w czapeczce', 'pet', 1500, 'data:image/png;base64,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'),
  ('sylwester_pet_kotek', 'Kotek z muszką', 'pet', 1500, 'data:image/png;base64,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'),
  ('sylwester_pet_iskierka', 'Iskierka', 'pet', 1500, 'data:image/png;base64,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'),
  ('sylwester_tail_zloty', 'Złoty ogon z gwiazdką', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABWnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTUzLDEuMzY3LDEsMSwyXSxbMTIsMCwtMC41LC0xLjgxMywyLjUyMiwxLDEsMl0sWzE4LDAsLTAuNSwtMi45OTMsMy4zNDgsMSwxLDJdLFsyNCwwLC0wLjUsLTQuMzcyLDMuNzYxLDEsMSwyXSxbMzAsMCwtMC41LC01LjgxMiwzLjcxOSwxLDEsMl0sWzM2LDAsLTAuNSwtNy4xNjUsMy4yMjYsMSwxLDJdLFs0MiwwLC0xLjUsLTguMTY1LDQuMjI2LDMsMywxXV0sIndhdmUiOls2LDE4LDAsMC44LDBdfV19G/eCTQAAAV9JREFUeNrt0U1LAkEcx/HfzO7stoEaLkRhlBH4kHbt1UgQKgUdeiFd66D0QNHDu4iCComooDp1kSLwYkWlmTQ7HdSFGiOiY//Pafju/JlhFmg7WImr442EwheHq3F1upXUemk9oc629X6+k1S7hZjW94oxdbQW1/p+Mdb13O/uU7ku+O3makn7/lu8szBGMlBDGW2DGJ2CEZ3WenhiFtZYVuvNgQzC6WyX/TkEx/Ndeh6h9IzWQ6kcvIh+H9cN+Ovh1Byrlpf/9AjsZDOpXuoSSgGO3XoPSzA81SSkpyBMDkswSKnw1lSwBINjc0hPgXOG2quE9ABbMJgGgzA7s4AwmT/r2Bz1hufPWoLh8VnC81rnmSaD1Z7tCxioNzxwxvAuFXp7OAYn52FbAsGAg9u7KgyDw7YF+iMu7isPcKM5hv/gorTw6Y+XLxcVCCGEEEIIIYQQQgghhBBCCCHkBx8Vpn77WEpk5AAAAABJRU5ErkJggg=='),
  ('sylwester_tail_serpentyny', 'Ogon z serpentyn', 'tail', 800, 'data:image/png;base64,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'),
  ('sylwester_tail_zimne_ognie', 'Zimne ognie', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAD03RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTUzLDEuMzY3LDEsMSwyXSxbMTIsMCwtMC41LC0xLjgxMywyLjUyMiwxLDEsMl0sWzE4LDAsLTAuNSwtMi45OTMsMy4zNDgsMSwxLDJdLFsyNCwwLC0wLjUsLTQuMzcyLDMuNzYxLDEsMSwyXSxbMzAsMCwtMC41LC01LjgxMiwzLjcxOSwxLDEsMl1dLCJ3YXZlIjpbNiwxOCwwLDAuOCwwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCw0LjE4OCw2Ljk2OV0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMzYsMCwtMC41LC0wLjUsMCwxLDEsMF1dLCJ3YXZlIjpbMCwwLDE4MCwxLjUsMC4wXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMSw1LjE4OCw3LjQ2OV0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMzgsMCwtMC41LC0wLjUsMCwxLDEsMF1dLCJ3YXZlIjpbMCwwLDE4MCwxLjgsMC4xN119LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0xLDUuMTg4LDcuNDY5XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s0MCwwLC0wLjUsLTAuNSwwLDEsMSwwXV0sIndhdmUiOlswLDAsMTgwLDIuMSwwLjM0XX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCw2LjE4OCw2Ljk2OV0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDIsMCwtMC41LC0wLjUsMCwxLDEsMF1dLCJ3YXZlIjpbMCwwLDE4MCwyLjQsMC41MV19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAuNywzLjk4OCw3Ljk2OV0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDQsMCwtMC41LC0wLjUsMCwxLDEsMF1dLCJ3YXZlIjpbMCwwLDE4MCwyLjcsMC42OF19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0wLjcsNi4xODgsNy45NjldLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzQ2LDAsLTAuNSwtMC41LDAsMSwxLDBdXSwid2F2ZSI6WzAsMCwxODAsMy4wLDAuODVdfV19BALZiQAAATxJREFUeNrt0k9Kw1AQBvAvmcl7aUGL5/AaHsAriLgTBBeKVGpLtWClIIjuPIbowmt4Ak8gafPHJjNuopjGjdDl/FbvfcybYeAFqA3GM2VmDM6OAvwyuJypcx7nJ4eNfDi5VWZu5Vc3D7qYJ5iMTht5fzhVjhij/nEzH03VOY+Leu7H245ubkWoevugrgfe74EOAb0DVJ8lKHkElop8Yw9x1yPwu41+/8XfBxHBsly2CsKQUOR5K3fOYZ4krVykgnPuz/qyLFs5rfTvbb/WCz2vVD6t3F+wDsH4+k5FBEWew3kP5xxEBFmWgkKCqIKZQUTI0gWIo3pJjzAMUVUVPosCzAwfd6AqyNIUxAQRAXMEIkIQBCiK4uctM0NVkS7mYI4gqojjuPWjjDHGGGOMMcYYY4wxxhhjjDHGrMEXAKx47I1nbg8AAAAASUVORK5CYII='),
  ('sylwester_back_race', 'Plecak z racami', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACKXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSw0LDIuMjUsNyw1LDNdLFs0NCwwLDIuMCwtMC4zLC0yLjQsMSwxLDVdLFs1NiwwLDIuMCwwLjUsLTIuNDUsMSw2LDBdLFswLDgsLTMuMCwtMC4zLC0yLjQsMSwxLDVdLFsxMiw4LC0zLjAsMC41LC0yLjQ1LDEsNiwwXV19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0yLjUsNCwzLjc1XSwicm90IjpbMCwwLC0xMF0sImJveGVzIjpbWzIwLDAsLTAuNSwtNiwtMC41LDEsNiwxXSxbMjQsMCwtMC41LC03LC0wLjUsMSwxLDFdXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMC4wLDQsMy43NV0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMjgsMCwtMC41LC02LC0wLjUsMSw2LDFdLFszMiwwLC0wLjUsLTcsLTAuNSwxLDEsMV1dfSx7ImJvbmUiOiJib2R5IiwicGl2b3QiOlsyLjUsNCwzLjc1XSwicm90IjpbMCwwLDEwXSwiYm94ZXMiOltbMzYsMCwtMC41LC02LC0wLjUsMSw2LDFdLFs0MCwwLC0wLjUsLTcsLTAuNSwxLDEsMV1dfV19f82ClAAAA7JJREFUeNrtlk2IHFUQx39V3T09u9md6G4CieBmcjHZaEQvCSt4UBH0FhDUHIUcRBS8GPwAgxLEe/QSb4p4MehJj+IpbkBB8JAsaDQ5RMWo2a/Zed2vykPPDjuZnTWCIC79u0xP13uvqv6v6r0WNvDle3d5mghrwclSQYBmLiwuR3aMJYiAKkSDldVImgiqwoMnLsnGdb44csTHk4Sj588LwPtvtD3LhOOvXhaA+56bd00afHPm/sr+ZtubDeXJl38QgDs/OuaocPWpTwTgw9P7PUulb7+Z1q62uztL138ask/tPejuzh8/X9p07sDLvfvv8bTRRBBEFVHFYqQMayBCIx/DzKrB7kiSEDrLXLv8XX+dr+bmXEXIRRhPEr5+/CqNVOh0K1HfvvYpmuaIKJLkvLL7IVRhedVo5sKLM/eizZS4XCAKpxe+JUsFVchS4YmXhkWYnN7nuLP0+5VhAe445G5xpADpgBqilN01kOrZLJIk1RC3SLezgqpibuAgIqgmAws23n2HEAJdFZo7d/L0gdkBxxcurHqrlRJCB5EOhw9/P2BfWPjMQwh0u4EQAnPHH9g08KGdvCmOPu6Aj5yXXjx3t3eDEUpneqfx258lt00kpKnRDQAlqhAKp5EJRRlppEK3cELhNHNhde2g55lSlI4//wK5CMGMX9erZQPPfpBjcakSOIYh+8PzJ/HC0IkMkVvKfT3TEW8d9y0EeORkSpaPEbodBCFt7EB7uy5ALAvKMuBm5OOTrK0ugkM+PoGbIaKVGzfKouDj3c5SUZCJ0FAdchiLlWpXkgZJNj4cUTQ0T/AQiSvFLaUugG8idr8CthLANkyMsSCxDKOs+t8MSapgEMXKAjdDVXH3fvIiipsRy8CNU29hZoy3JkmzDI7ODTg8+0xCCAGzDiHc4NEzgwGdm32NTqfTG2M8xueDB95026uMvb/DiIA7k9MzLghO1Z644xZ7cY4QwC0SY4nFsieYIWj/vxUlMZaopiCCiODuuFn1i/dsldPs9VP98p9MhvvyxNll3CJuBZqNDdmPzZ9Cd2RgjpfDu7p4/cd/0hd/Xz179h1yX+8fXz9QFPfKuWrSLy/p7bybVc8W+4ePWwTglysX/9UA/xNa021v7Wpv2ji37zngU3tnnW2Cjj5VRufoHtneAiCjrw53RJJtI0A6MskRHxaOgxvbvwXYNm2+dQVMTs04AoLieP/+RITWdNvdrVcNDlTXoFmkpqampqampqampqampqampqbm/8lf0O7Eb64SVw4AAAAASUVORK5CYII='),
  ('sylwester_back_zegar', 'Zegar o północy', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA63RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSwxLjUsMi4yNSw3LDcsMl0sWzE4LDAsLTEsMC41LDMsMiwxLDFdLFsyNCwwLDIuMCwtMC4zLC0yLjQsMSwxLDVdLFszNiwwLDIuMCwwLjUsLTIuNDUsMSw2LDBdLFszOCwwLC0zLjAsLTAuMywtMi40LDEsMSw1XSxbNTAsMCwtMy4wLDAuNSwtMi40NSwxLDYsMF1dfV19yD1fXwAAAvlJREFUeNrtlDuoXFUUhr+1z5kz586cmRuiIERIULmCeWCKKMRCSCtYKKQKlyhqlUqwCfgoEpFAIJVgI0lQUbC4nZ2WXgIRNA8T8sBGgwaT+5jHmfPYe6U4c0PCPTMwqSLur9qw2Gvttda/f2HMj18saCM0dFqG1Z4laRmcgnNQlkqnbchyxVoFgUYopCPHq+9dk40c3332jOaFEkeGMBTe/ODm/diDvL0r0cLB11f6m+JHX5rXVkP46OfVTbHDOxMV4Mzvm+8de2WLZlY5fm6ttuYkzMahHQcYgdIqUUPoDRzOQRwJ7TnDyrplkDqyQskLxRihGd2/ztLJ59Q5MEYQAVXl+xPPal3RQIQHrj6MQOHqQwqUWpuSwlV5ZyW8vrRLnUJvaGnFAaPcETWEJ+ZDrFMCIwxHjk7LsG/xqgBcPv+txn99it3xCXAQgDcmbLuOkVWawcT+kSnbCkx9dFA4WqGZfQBppqgqqrCwvUleKN1uAK56yfJvfVThyS1htQW9pKBse32VW7dexK4va9DdP9PoG2Zyk2mp5FK/5cBAZicNTnAT1DH1C4xyR15Wso6bBucULKysl/QHlrmmQQRu3y354/KSkg5BbTW0/h2stfy6/NVMlY1MaUTATck26esoioNHUMDIoYAqWKvkpbLSKwFoxYa8qNQxFwv//nKUHdtPY9f7iAhPP3+Qmxe+YXDl+MQCh3cmahUCGctbwDqIAnhrHFMUQZDxOwoH7+xO1DooFeJAyKyO/zm8uzvRsvJi3Dh3aIRBMbsCwiAQmlFlelmhNCPDcOTY2g3485+Ctb7FGFA1zO/5mCwvSIcjLp77km6njYjQfuFDYLG2wNkax36cMMZAllfOf/tugbVKOzb8fadSwYYRDlLHnpcPiS0t1jmS9tzYE5S9+xcf6yanKmCtZxGBMBQu3UjptANKq4gIqkrUMKz1LfNJZdvJUwfkpx8+1/T6KVoL73PgtSP/2eY9Ho/H4/F4PB6Px+PxeDwej8fj+Z9xD8yTYN+MBIj9AAAAAElFTkSuQmCC'),
  ('sylwester_back_konfetti', 'Plecak z konfetti', 'back', 1000, 'data:image/png;base64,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'),
  ('walentynki_pet_serduszko', 'Latające serduszko', 'pet', 1500, 'data:image/png;base64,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'),
  ('walentynki_pet_mis', 'Miś z serduszkiem', 'pet', 1500, 'data:image/png;base64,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'),
  ('walentynki_pet_golab', 'Gołąbek', 'pet', 1500, 'data:image/png;base64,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'),
  ('walentynki_tail_serce', 'Ogon z serduszkiem', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABtHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTUzLDEuMzY3LDEsMSwyXSxbMTIsMCwtMC41LC0xLjgxMywyLjUyMiwxLDEsMl0sWzE4LDAsLTAuNSwtMi45OTMsMy4zNDgsMSwxLDJdLFsyNCwwLC0wLjUsLTQuMzcyLDMuNzYxLDEsMSwyXSxbMzAsMCwtMC41LC01LjgxMiwzLjcxOSwxLDEsMl0sWzM2LDAsLTIuMCwtNy44MTIsNC43MTksMiwyLDFdLFs0MiwwLDAuNCwtNy44MTIsNC43MTksMiwyLDFdLFs0OCwwLC0yLjAsLTYuMjEyLDQuNzE5LDQsMSwxXSxbMCwzLC0xLjYsLTUuNDEyLDQuNzE5LDMsMSwxXSxbOCwzLC0wLjgsLTQuNjEyLDQuNzE5LDIsMSwxXV0sIndhdmUiOls2LDE4LDAsMC44LDBdfV19h0+WwgAAAexJREFUeNrt0s9qFEEQx/FvVffM7jghqJdsHkTJXwNCQBD04sNIIERy8XVy8CLRGMzG6EN4Nokgkk12JzPTXR42kayLIHhR6M+p+0d3V1PdwpXDlS3L1XPv/aZww+uF56YirB+9nMjfLG5Yrp4Hh9sT+dulDSs0Z6n/YiLfX960XD1LB1sT+cfVbVMR7t+ouzO3YIrgEAp1PPxyINf5bc24tIgirB/3BeDV3KI1GLfE0ZrhZbxXRagt8uj4cKLmTf56MAoNVWymFhhG6bpTeek71LGdyp04LsLldCFRvOhUXoWa2sLPeX9+zXJRhjY+O0fZ663arHpUhG+hpiNKIY7+/Jp9jZcIggIRaIgoDg80FnEIu70Vu27Wr2R/edOCBQrtoCIECwxDTa6eKjTcyUvOmhGZOoJFcvVk4hARhqEmWKTQjEFbUfoOo1CTqacKNXfzGc6aEbNZQRUaVAQviooyaEd0NUeAs3bEjO8yDDXnn9+RifA9NpTiaYjjiwKNGQJ4ERozOqI8O/3029f9EwKw21sxh3BuLaU4WozKIk9PjgRgb37VghlDC3iExycf/qrov0R25hasEEdHlNYMlfF3uoiBUh2D2JKL4hEyUQaxJWA8uWpOkiRJkiRJkiRJkiRJkiRJkiRJkiT/hR/yOMYsFvqzrQAAAABJRU5ErkJggg=='),
  ('walentynki_tail_rozowy', 'Różowy koci ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABOnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTEuMDM0LDEuMzM3LDEsMSwyXSxbMTIsMCwtMC41LC0yLjAyNiwyLjM4MSwxLDEsMl0sWzE4LDAsLTAuNSwtMy4zMzUsMi45ODIsMSwxLDJdLFsyNCwwLC0wLjUsLTQuNzczLDMuMDU1LDEsMSwyXSxbMzAsMCwtMC41LC02LjEzNSwyLjU5LDEsMSwyXSxbMzYsMCwtMC41LC03LjIyOCwxLjY1MiwxLDEsMl1dLCJ3YXZlIjpbNiwxOCwwLDAuOCwwXX1dfVtaTZ0AAAFKSURBVHja7c5NS0JBFMbxZ+ZOI1reghZC6wh6wVAj1K6bFhGZkhX1UXolSejTCEaSIBIRWb4ssqIWfYdcpWR5B26bCm63NuHy/FaHP+cwA3yqxQ6tUmTHwg+1WMY6j+45ejG89Wu/iO5bl3MHjl420lY9lnH0KyNtlSLbjl794z+9Jr6G7sIofB4vULUveFIBCGUCFXvvX56GS0hHH14Po6tM4NrevStBvKsuULZ3V8IPpkzHuwOpEHTGHL3X2Flk15JLU0DxCW5NAvFxtE4akFxAX51BO3eDF9WBngzCLDxCcgFX0o9mrg4OjpFNA81sDZJrYPEJtPN3kFxgMBVC67iBlupATwTwVniAW5Pft31MwLcRxXO2CskFeHwS7fwtJNcwtDaL11wDnHGoxTF0Tu8xXzliIIQQQgghhBBCCCGEEEIIIYQQ8j8fqspq0XlkcTkAAAAASUVORK5CYII='),
  ('walentynki_tail_roze', 'Ogon z róż', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABrXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTI2LDEuMzc2LDEsMSwyXSxbMTIsMCwtMC41LC0xLjczOSwyLjU2NCwxLDEsMl0sWzE4LDAsLTAuNSwtMi44NjcsMy40NTksMSwxLDJdLFsyNCwwLC0wLjUsLTQuMjA5LDMuOTgxLDEsMSwyXSxbMzAsMCwtMC41LC01LjY0NSw0LjA4MywxLDEsMl0sWzM2LDAsLTAuNSwtNy4wNDcsMy43NTYsMSwxLDJdLFs0MiwwLDAuNSwtMSwyLDEsMSwxLDAuMl0sWzQ2LDAsLTEuNSwtMi41LDQuNSwxLDEsMSwwLjJdLFs1MCwwLDAuNSwtNC41LDYuNSwxLDEsMSwwLjJdLFs1NCwwLC0xLC03LDcuNSwxLDEsMSwwLjJdXSwid2F2ZSI6WzYsMTgsMCwwLjgsMF19XX2xw6VcAAABSUlEQVR42u3QvUoDQRQF4HNndyWFoBvIiuYl8p90Yt7CB0iIv89jKwQUAuJDWCmorYhgbWNjYkxm51hs2Gh2bazvV80c7r1zGWAhPKyxeNIgVhRPG9zsVTJ52KswPKhl836F4VE9mw+qLObkxeP6n++G/eqv/GZ7l5dRK83udvY4itrp/aHc5XlpOeux3OWw1MzM/slPT5YgXKbATSxMwcvkUvDBOFuPwANycloCcZyzgoA2pz4mIMv79VaHr3YCA2AUtRmI4MWOEUBwFXU4psXT/AMbxsew1GQgguf5GOvGw0XU4v7breR9gISDKiECMQJIsihjB/EEICBrHji1i2UE8AWYu+QDZjFgBDCS1rtPC/FXegMDMGkXPznzywIigGeSeke4aZzMcUx6Z3HS64D3s3uBUkoppZRSSimllFJKKaWUUkqp//kGmriD7y4AL0cAAAAASUVORK5CYII='),
  ('walentynki_back_serce', 'Plecak-serce', 'back', 1000, 'data:image/png;base64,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'),
  ('walentynki_back_balony', 'Plecak z balonikami', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAADyXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuMCwxLDIuMjUsNiw2LDNdLFsxOCwwLC0zLjAsMC41LDIuMjUsNiwxLDNdLFszNiwwLDIuMCwtMC4zLC0yLjQsMSwxLDVdLFs0OCwwLDIuMCwwLjUsLTIuNDUsMSw2LDBdLFs1MCwwLC0zLjAsLTAuMywtMi40LDEsMSw1XSxbNjIsMCwtMy4wLDAuNSwtMi40NSwxLDYsMF1dfSx7ImJvbmUiOiJib2R5IiwicGl2b3QiOlstMi41LDEsNF0sInJvdCI6WzAsMCwtMTJdLCJib3hlcyI6W1swLDksLTAuNSwtNiwtMC41LDEsNiwxXSxbNCw5LC0yLjI1LC0xMS4wLC0xLDIsMiwyXSxbMTIsOSwwLjQ1LC0xMS4wLC0xLDIsMiwyXSxbMjAsOSwtMi4yNSwtOS4yLC0xLDQsMSwyXSxbMzIsOSwtMS44LC04LjMsLTEsNCwxLDJdLFs0NCw5LC0wLjksLTcuNCwtMSwyLDEsMl1dLCJ3YXZlIjpbNiwwLDgsMC44LDAuMF19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMSw0XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s1Miw5LC0wLjUsLTYsLTAuNSwxLDYsMV0sWzU2LDksLTIuMjUsLTExLjAsLTEsMiwyLDJdLFswLDE2LDAuNDUsLTExLjAsLTEsMiwyLDJdLFs4LDE2LC0yLjI1LC05LjIsLTEsNCwxLDJdLFsyMCwxNiwtMS44LC04LjMsLTEsNCwxLDJdLFszMiwxNiwtMC45LC03LjQsLTEsMiwxLDJdXSwid2F2ZSI6WzYsMCw4LDAuOTUsMC4zXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMi41LDEsNF0sInJvdCI6WzAsMCwxMl0sImJveGVzIjpbWzQwLDE2LC0wLjUsLTYsLTAuNSwxLDYsMV0sWzQ0LDE2LC0yLjI1LC0xMS4wLC0xLDIsMiwyXSxbNTIsMTYsMC40NSwtMTEuMCwtMSwyLDIsMl0sWzAsMjMsLTIuMjUsLTkuMiwtMSw0LDEsMl0sWzEyLDIzLC0xLjgsLTguMywtMSw0LDEsMl0sWzI0LDIzLC0wLjksLTcuNCwtMSwyLDEsMl1dLCJ3YXZlIjpbNiwwLDgsMS4xLDAuNl19XX2GjDQsAAAIFklEQVR42u2Yy7MdVRXGf/vR3afPfSYRwUSBUBIegqVRERIEUZkESxj5D0g5dOajCnlUYWnpSOYOdOLA0gkWL6tESIgoBUEs6kKiCeHhJdwrcO85ffp079dycE5u7iXnioMgSVW+SXfvtXs/Vq9e3/q2Yh0Wfv6wrNYV052SNnjKvMPKoMdUUeJjoPWO3GbElOhkOZ/97h2KCfjTnh+KSwGATBsUo25aKXJtaaJn2naoY4tVhr1P3TdxnJM4eON94iXw5YM/Oq1ffdsvxafA3CN3nmZ7cu/d4lPka0//+DTb6r5fSNcU2PWNLnqu3LGT3OZ0yy7Be468eZxBU3PNxbtwwdHNS6w1/P344U0XbJTm8/OXMUyOXFk6JuPQyiv4FLl29mJybahCQ5sCx+tl3g+D2LKZhzJtAJn8XmiZsZ3J7ynDv11/owMyk3F48RVmyikGzZDGtxQ2J4nw/CsLdPMOtRsy1emSRDZdcJs8z64co9AWqw1WabTSZEpxuFqkTYGuyWmip9DZ+zogSSLTdtO5htFNtM1mJf3QTLT1Q8OsLbEvP/CorPz2Gco7PkOIge1bL2TQ1FwwtxURoVdXGK2JD77I7DevY9vsFvrDirmZGV564BEB6BYlR371GPNZlzYFrDJESSRJCKBQCIJG0URPaXJcCgyTo02eZ266X5roKHTGFw/co053gFBu4qgmeobRb2rbLAJcCiQRbNXW7J67lNeKkt6w4hOXXAHe4Qd9srLLcy8fYqacY1t5Aa83Q6wxXL3zasg7EDxNtcLC6//k1qd/oviAMJd1OZlTJm3EKD3RdtLRk6CV4q12BRtiJCH0m3qUrIYVdT2gkxfjvBBoXIsgKAXvDnq44QDdDIkpApDb7Ixt9sm9d4tLkSARoxQ+RYbR4SRw4MZ7pYmOrilokiPXGUZp+mHIw9d/T2ZMh0FsmbElTfIIQq4tj17/fZmyHVwKdHSGT4F+aChNjm1cQxUaVus+ubH0qx4+BoauoZMXa/dVaKiaIVYb8iyncQ2drGC59w4uhjPmgJsP3v+BRdIkWKUUy65PbucZNDVVM8CajBADMUVa1yIiXCBCf1ghCK1riSmxWveZ6UyxOuhzrsJmxvJqvcx02oELnoU3jmK0xseI1YZuUTJ0DS9Viyi5HKsNBw8fwmqLNYZe3Udrfc46QAG8vrgkrXN88tKPr4Xfkx+7SfopEEhs0Tk3v7l/Q2j+8aIbpZJAoQwZmq+eOLDB/thFeyVTmiZFAoICcqUJInS14ZY3N/Z/6MI9kiuNIBg0ffFkaLraEES49cRTp83vEAqlqVLgG289vWY/9tqiuLblyst3rrXt33vPWnE2m5Vct/9uBaDfXh2IzUZfc6Vq1sjdS2JKGwplqCVMKHbUWr9W4umhhaZOkQQUSpONM/W0tjSSJv2LRAQno2Rr0XSUIQnUE8ZvJZGh6KfA/DqKPP7GCbHGsH3HDpbf7cv6gmnGlkzbDj0/PBUBR46+KnPz8zjnKIqC49fcjiB4kdEVQQSMgill8WNu94yuczpD5NSzk0QveQLCVp0jCENJ5CgSEBBExuMizChLfxxJOYpKIgZFpsb9x/N1lcEohZNEPv7qudIUylClwKy2CHD1wkO0bUvbtri2pbrz1xTa0g8NhbYUOqMfhhQmGxVqZbdkeWkJYwzOOf7hK7raoFH0kmdOZ9QSydG8jSMff0kvQktkKbYYFAmhUIbb14Xih4EXFv8leV5QFAVT01Mca1cRIEika3K00qz6GqM0Go06cuw1AXCuJcXEpz91heIcxsLho+JcOyqg5ubZefH2/7ofLSnRNENCCDRNw7mOfr8HKFrnOPHWifenwaqq0FrT662e03R2EkWnQ6/XQ2tNkef/Gw0CPL7nLgkSSSLMZV1uOHDvhtD5ww0/kFxZMm3HtbfgJVFoS0iRPe/R9Pv33iNt8szZLk4CAuTK0A8NRmlu+fNGbf/4nrvWaGrGlhvOCI4cfVVa13LtVbvW2p7YvU9mzSj7O0lc/+zvN4z3t+vukDYlFNCmyJcOPTTxV7CnaMgQJJJpQzNBXVllSOPM7SUyCC3TtqCObqJSa5NHgGFydE1OFKEXhuMFTy6dc23JtUXW6fte7cS1LUprFpfeke0f3bq2ESdpxB4TxFASGWuJhJ9Au2sR8OItPxWfIrm2VKEh15aOyen5mtLkrPia9ZGx4gejYkUZOjoj15ZBaChMRhKhTZ4giS3ZFFEizVj7hxQJksi0YRBa4vg+yGjuQmeEsYQeSWkhSGTXb76DUhrXtszPz/P2bd+ilUipDYU29IPHS2JbVhBEqGNg1mYs+4ZZk1NFT641pR5R+FV/+d2GSLBHB0trm9iST+F9pEl+jSZu++vPPlRWWBh+W/KioNvtsrS8xIpvWAmOKWMZxECmNQpYbGumjKWOAa0UVmlWg6NJiVIbrFJrR3MTc8DZiudeeFG2bfsIJ6lt12WXnNE1n/Vpv20aqqrP8vIyrnVnfPyz3gFJhF6vR6co8N5/MGoQ4KnPfV0UUGqDGyehNiWUAo3ipvfQyBO794kCttiCONYNSikG0eNS4ivPP3IaLSkUbYoo4AvPPnhW/H721DGxoqMtXiKFNlTBY5XCKMW0yTalmV50BBEQKPRIvXW0mdh/mAJGKcxZlHrUE7v3yYzJxgVDIjLS604SbYp0tCUfZ9o6BrrGsr7AmLEZLiWcRGZNPpaqkUEMaBRancq9bvzejB3PJ4kb3lPAnMd5nMd5nMd5/P/wH4wRizDZGpBYAAAAAElFTkSuQmCC'),
  ('walentynki_back_list', 'List miłosny', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABWHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSwyLDIuMjUsNyw1LDJdLFsxOCwwLC0xLjUsMy41LDQuMjUsMSwxLDFdLFsyMiwwLDAuMywzLjUsNC4yNSwxLDEsMV0sWzI2LDAsLTEuNSw0LjcsNC4yNSwzLDEsMV0sWzM0LDAsLTEuMiw1LjMsNC4yNSwyLDEsMV0sWzQwLDAsLTAuNiw1LjksNC4yNSwxLDEsMV0sWzQ0LDAsMi4wLC0wLjMsLTIuNCwxLDEsNV0sWzU2LDAsMi4wLDAuNSwtMi40NSwxLDYsMF0sWzAsNywtMy4wLC0wLjMsLTIuNCwxLDEsNV0sWzEyLDcsLTMuMCwwLjUsLTIuNDUsMSw2LDBdXX1dfVieCQAAAAMMSURBVHja7dbNa11FGMfx7zNnzsvNzb1pm+K9URARXLnookJM1IIKtr7+CSIu/XOqK4X+D13Ugrqo2iqK2ICIL7vWYtImod7Xc86cmfO4MAmB3tyl0XA+q4FhnsPzY2bOCHt++fEndc6RJAnee6bTKUvdLgpUzlGUJapKlmWo1oRQY63l3PPnZb/Gtd66CvDG/W8E4GpvTTvG8srm1wJwY+UlFYRSAyAIEFAubd0SgC/6L+pYPYkYUgyvbt08qCPAO/e/PfjWYZ+cfUsrDXywe/2R+S/772omltXNKzPX2v1BXddEUQSA9x5FGYyGeO9ZaC1QeU+WplhrmU6ndDodyqI4KHS1t6YtiXDUfNZ/QWMxVKpM68BXKxd0VHumdcBR77UOHbEElGu9dfUoBsEgtCSi0sN1aipVPu2t6364hzkNeK1n9UfbJMxjf9v4WZe6S2zvbNPtdqmcgzSl3+sTQiCOLds7Ozy2uMi4Dkx8RWv5NNPKk1Pz/Q+3NYTA2upzwjFJJDpyblAX6LwA8jzHlSWRtTz5zNNggABEQB7Y2LiNiJDECafilKfOPcvuwxHLpzvc+/MB/XaHO3fvcpwK9bQlnjlnMJTqj1xr4jgmiiIGgwGUgTAs0NxB8c+WamUtQgiMxiPGkzF3/tik5WuYVJyKYu4NHjIaj441gEVJ5oZTzAnATiYT0jQFgbIoiK1lMBxgTERZFmw92MKIIc1Stv8as/r4E5SuRIyQ5zkrS0v8Pv71X2v28pmL2jYJBmFUl4AwVkdbYj5afl1jDEaEoIoAuVZkYo+sJzc/v6FihLIoaS20KIoC5xyL7UWstQyHQzqdDsPRkCzLEARrLc45xAhpklI6x4XXXhZOistnLuqHy5dm3h3frbyvt1be05PSq5l5LsRQ6+weo73f0skOAEPXpDMX7IYcK+ZkBxCJ2XutPUrRubfq/83M69FrjTuiyVw9lpOzA+yVs2/rVCsSIkTk4OxHYvh4+U3dP/OpRORakUhEOufl1Wg0Go1Go9FoNBqNRqPRaDT+0/4GDp9p6SpNS1IAAAAASUVORK5CYII='),
  ('wielkanoc_pet_kurczak', 'Kurczaczek', 'pet', 1500, 'data:image/png;base64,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'),
  ('wielkanoc_pet_zajac', 'Zajączek', 'pet', 1500, 'data:image/png;base64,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'),
  ('wielkanoc_pet_baranek', 'Baranek', 'pet', 1500, 'data:image/png;base64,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'),
  ('wielkanoc_tail_pompon', 'Zajęczy pompon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAhXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMS41LDAsMywzLDMsMC4zXV0sIndhdmUiOls2LDEyLDAsMS4yLDBdfV19PmdHRAAAAPpJREFUeNrt08FKw0AUheF/WuuY2CRVwYVoVza40I19B0t9YSmI4EILgogbH8GAolUmndob0nFbH8Fwv93ZHs4xrLm+uQ17OwmlF0rniKMOcy9cji8MDdVaD9Za+v0j2qYmSTOGw3PSJKLJ/hTQjTvcTx8JYUVdeZ6eX7B2s9EFmLvpQ+ilEW5esVh4Dg/2cXMhhBWhXmLaFhGhG3fAWM5OTxp1h5aIkOc5vpwhImRZSrV0FK8Fg8ExvpzhnCPPcz4/iuYtYDK5Cj/LFWmyBcDXt6dlarIs4+19RhxtEAKUXtjtbTMajQ1KKaWUUkoppZRSSimllFJK/Tu/qNJbin+VkaUAAAAASUVORK5CYII='),
  ('wielkanoc_tail_wstazki', 'Ogon ze wstążek', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAECHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMSwwLDMsMiwxXV19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0xLjUsMTAuNSwzXSwicm90IjpbLTIwLC0yOCwwXSwiYm94ZXMiOltbOCwwLC0wLjUsMC4wLDAsMSwyLDBdLFsxMCwwLC0wLjUsMS42LDAsMSwyLDBdLFsxMiwwLC0wLjUsMy4yLDAsMSwyLDBdLFsxNCwwLC0wLjUsNC44LDAsMSwyLDBdXSwid2F2ZSI6WzE0LDEyLDAsMS4wLDAuMF19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0wLjc1LDEwLjUsM10sInJvdCI6Wy0xNiwtMTQsMF0sImJveGVzIjpbWzE2LDAsLTAuNSwwLjAsMCwxLDIsMF0sWzE4LDAsLTAuNSwxLjYsMCwxLDIsMF0sWzIwLDAsLTAuNSwzLjIsMCwxLDIsMF0sWzIyLDAsLTAuNSw0LjgsMCwxLDIsMF1dLCJ3YXZlIjpbMTQsMTIsMCwxLjEsMC4yXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMC4wLDEwLjUsM10sInJvdCI6Wy0xMiwwLDBdLCJib3hlcyI6W1syNCwwLC0wLjUsMC4wLDAsMSwyLDBdLFsyNiwwLC0wLjUsMS42LDAsMSwyLDBdLFsyOCwwLC0wLjUsMy4yLDAsMSwyLDBdLFszMCwwLC0wLjUsNC44LDAsMSwyLDBdXSwid2F2ZSI6WzE0LDEyLDAsMS4yLDAuNF19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAuNzUsMTAuNSwzXSwicm90IjpbLTgsMTQsMF0sImJveGVzIjpbWzMyLDAsLTAuNSwwLjAsMCwxLDIsMF0sWzM0LDAsLTAuNSwxLjYsMCwxLDIsMF0sWzM2LDAsLTAuNSwzLjIsMCwxLDIsMF0sWzM4LDAsLTAuNSw0LjgsMCwxLDIsMF1dLCJ3YXZlIjpbMTQsMTIsMCwxLjMsMC42XX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMS41LDEwLjUsM10sInJvdCI6Wy00LDI4LDBdLCJib3hlcyI6W1s0MCwwLC0wLjUsMC4wLDAsMSwyLDBdLFs0MiwwLC0wLjUsMS42LDAsMSwyLDBdLFs0NCwwLC0wLjUsMy4yLDAsMSwyLDBdLFs0NiwwLC0wLjUsNC44LDAsMSwyLDBdXSwid2F2ZSI6WzE0LDEyLDAsMS40LDAuOF19XX24bfI5AAABU0lEQVR42u3QP2obQRTH8e+zZqTZXe/KxBdI5ROkCknlImBygHQ5g29j8BFMDCncuTEB98YkEEgIIQIT/AdpJbQ7M7uaFKsbuAq8T/ODxw/e4wnAzaer1LYtfdpgjcUHjxs7Xn04lHQxS3QREHAZrOohAbrI2dFLnIExsGY77oasDLzrTqBuhsGL3W2hBwEWDT9+HhO3/RhBBJyD5QqyCdSvf9Ex7HdkLDc12c6wv6PjjRwIz2Buz7+kaVnRFz0A1lhCDLTe8+3zdZo/3BH64cLYRUSEfOxYrFfkE8fjnwkjYwEIzZqsmhKa4RVza5k3DzRNYFo61n9rSGDtCJEhv36fUeQVJDDGklJisXwEoMgr4vye+mnBdH+P2dNvAPKyILSevCx4Lrk8PU87Ijjn8N7jY6AsdgkhYIzh7cf3glJKKaWUUkoppZRSSimllFJKqf/bPz2Bg2zR16SfAAAAAElFTkSuQmCC'),
  ('wielkanoc_tail_lisi', 'Pastelowy lisi ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAQUSURBVHja7dS7bxxVGMbh31zOjHe9N6/ttR3HxoljObbj4MgSEkECWoSQoEAUNBTwD1BTI+ipaRA1QkhQUKRJRBKToJg4iZw4TrzeXV/2OpedMzM7OxRIIRK7Rfp5uk96X51TnO8ovGTn1z9iu2WhKArZYh5puaiKysbH7yoM8NvP23EQ+Oi6QFVVwjBA1wW6LgjDgPc/2hjY+/rGn7GiqATSo5gaoSV9UtkcmhDQbvLlO28O7H13/ce4OJon8APitEZGSxFIn083PxiY/+Wnb+OlpTme7B1Smhzjjatf/C+nvjy06y1eX15D1zTclsWV9U26vscwwoBLa5vMzy3S7/cZSQkur19m/dIKQhhDe+2TY85vXmH17as4sUL98IDi7FmmFy8Q58eG9vpRxOzGInFaxXO7pGbyWKE7ND81VaTVspmbLaFp2sCM/vIQAw8re0jfRwjBrZ0tFJShBzi25N72bTRNI45jFMVk9/FjpPQwzZGhvdHCGOUHD1EUlclsBm1ljdODZ/iuSymfG9rLGaM82vqbypMDlpeXKe/uc1I+Gpo3DcGj3QPWLy1SeV4bmFH2r92L9Z6CqirYPY/Q9Slk84iMidVo4wcBmBo5PY0fBlREkXR6lE6nBcQoivriyWezeYLAJ4oidE1DCIOoH2EYJltTIW6njaYLUtksvuuiCUFB12j3IhRFQRMCz7ZJ5/P0owij65Ie2ccIFXQh6AQuBTODbgiaTpvx7Bh2u4MbSTJaCt0Q5J7dZ/H8LFKq7D97ysblJZ7uVykWcxhGluPjKtPTRS5c/EQBUK1Gm0I2T+30hFhGLC9coHxUoXFcZ+ncEh3bwmlZ5LM5pC8xDChNTqOqKlFfsrZ6kfW1RYJA0vWarK2eI+r38EObUukM83PzSOnx+PZNzl5cJQpD9u5ssbC+xNjMGarNJpVHDyhMz2A3GjQqZcZmpsmOT3Bi23Rtl/xCicOjCoEnKZwvUbeb9Ho91IKJ0/PwnC4Ty7PYYZdsJkWtVse2Gwhdp1I9xe1Kjo4aVKtlgjDk9LT93wp0HIsbD7YwYx3Hc2lJi7AX0rEtrm/fQtNULMfm7t59RlWTjtVlqtRHSo+u52HbIakRgRAG9dMmtZpDs1lHCIHtWAhdp944JjcxSSgl0nXIT5Zo1FoIw0SzLfKlKTzboh9FjOYK9Ht9hGliSg/fcfjr2i06jTavzc2zc/MeR8+rLMzPs3t3h2atzkShyPb1O9T2K3z2+VfDd3bQCvCKfvj+9ziVNtBUjV5PwTBViGPK5UPGi5MoWkTU60EsSKUF0pdUKlXkWyvEUfTiM9OEoNvpYKRShFKC8u9VUpkMURTRjyKCbpdvPnzvle+YSCQSiUQikUgkEolEIpFIJBKJRCKRGOAfu1vhR/4WLmcAAAAASUVORK5CYII='),
  ('wielkanoc_back_koszyk', 'Koszyczek z pisankami', 'back', 1000, 'data:image/png;base64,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'),
  ('wielkanoc_back_pisanka', 'Plecak-pisanka', 'back', 1000, 'data:image/png;base64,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'),
  ('wielkanoc_back_marchewki', 'Plecak z marchewkami', 'back', 1000, 'data:image/png;base64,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'),
  ('primaaprilis_pet_kaczka', 'Gumowa kaczuszka', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABSHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtMywwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTIsLTIsLTIuNSw0LDMsNV0sWzE4LDAsLTEuNSwtNSwtMywzLDMsM10sWzMwLDAsLTEsLTMuNSwtNCwyLDEsMV0sWzM2LDAsLTEsLTMsMi41LDIsMiwxXV0sIndhdmUiOls2LDAsOCwwLjcsMF0sInNpdCI6WzAsMCwwLDFdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTMsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDIsMCwtMS41LC00LC0zLjAyLDMsMSwwXV0sIndhdmUiOls2LDAsOCwwLjcsMF0sInN0YXRlIjoic2xlZXAifV19xOeVLgAAArJJREFUeNrt1c+LHEUUwPFvVfWPmeme2exuToaAgglZiWIIKLuLwYhe9qToQUH8kT8rh5BALp48eBFyEIxZNRjZ/EBRA4bFRBHd7EzvTP+o6noeJomoY0IQwx7qc3zwqvq9elWtmOHiR8tinWdxTzINKCh2HGmiGU9all/9QnEf6x8+L8YoBv2IthWsE7yHo2vrf8m78v6ilE4wCoyGI6e31N3900TTWE/eMyy99Jk6cyKVd0/V6uQ7qQw68ObJWp16L5UTp+v7fsuDzEze+HhFnlnqMyk9V78rSGPN0pMZ1gk/3Jj8o5C/u3ZuVR7f3+XmLzW/3W44fLDP5q2Sp1+5cC9v/e0FmUsUo0aYSxVNKxit4K1DzPVjrPOIgFYwqVoOv3zhPxX6b6JZwSTRAKSJIu8ZxpOWKFJ0MgMiD1y0tsK318f0uoYk1lz7vvhzmu5YObs1s6BP16yMJy3bI8cgjyh2HFnP8H+Z2YCy8tSNx3to75xMFGmINK6d3YDr549JJ9UMC0c31ZSVZ+98zJaGyMSkieLnr46LdZ5J6Tl0/PzMBhx746LiEdKzgiLC5s2KGz+VpIkmTTWfX9pm4+tt8mxmz3BO2Levi3PCs2sbPHUw58CLl6hrz/7HOhTjltsjy+J8Qlm17Bbq6rlV6WcRXoQknp7gII8wRjEsLFnX0FjBWk+eRVR1izGKqvKkqUZkOiW//t6QxIrRTks/N1grNHY6RUms0FphnadtodfVrL72pdoNDYiUUuxdiMkGMdJ4hoVj81bJyvIC80XEj5slk7Ll6JE9kCjqoePyNyOUUhx4IiPqGa5cHvLC67ujoIeegE8+eE6s9fTz6N79jWLFqHBorVAKBvn0d1ZWnjybPkjF2NFJDF4EpR793Q2CIAiCIAiCIAiCIAiCIAiCIHhYfwBj2ygADSKuuQAAAABJRU5ErkJggg=='),
  ('primaaprilis_pet_rybka', 'Rybka w powietrzu', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABIHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEsLTIsLTIuNSwyLDMsNV0sWzE0LDAsLTEsLTIsLTIuNTIsMiwzLDBdLFsyNCwwLDAsLTMuNSwtMSwwLDEsMl1dLCJ3YXZlIjpbMCwxNSwwLDAuNiwwXSwic2l0IjpbMCwwLDAsMV19LHsiYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwyLjVdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzE4LDAsMCwtMi41LDAsMCw0LDNdXSwid2F2ZSI6WzAsMzUsMCwxLjYsMF19XX0jVanRAAABmElEQVR42u3VP2sUQRjH8e8zOzu5uwTRK8TCzlrEwhdgK6KlpEkb8goEG1tbK/8UYhlstREFm7S+ASuRFAq504t3+2d2Zx+LxSK6guVFn0+zwzDL8Dyzvx1hwPtHOzoKnuNVzWQj58ruc/l1zXQ6VQBVxTnHbDYTTiE/NFkfvCSKkDvw+XBdn3Y8zkEmEHJBHsA/0wAFguufq6iDL34pElvBIUCx7P64gb67q3gHVcv3MnLm1kNZ+wZsZELIBO9gXg4Xd+npyU9eD+4pb57BzV0Q4NUTuL2HXL2/1tFwg5PSZztpP/4b7aomLjtYFFA1EBWKuP4RONzfUydC5oTUKd+WFaPgqZqWcfBMVPl4w2lVt2xNAqsysjnKubj9+ERryrpFklIsa8YxsVh0nD0u178B89cvuHy+T0LXKYefW2IGSeGoUa5dyPuct8qHeQLgSH//L1SxxXfQNP0aBOqf4zUmb++c05iUsRfqpGzmQqcQsv6AY1JCJtStUiXFCeROuL7/9VRee8YYY4wxxhhjjDHGGGOM+X/9AESxolz6qtEzAAAAAElFTkSuQmCC'),
  ('primaaprilis_pet_kotek_odwrocony', 'Kotek do góry nogami', 'pet', 1500, 'data:image/png;base64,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'),
  ('primaaprilis_tail_sprezyna', 'Tęczowa sprężyna', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACCHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMjAsMCwwXSwiYm94ZXMiOltbMCwwLDEuMCwtMC41LDAuMCwxLDEsMV0sWzQsMCwwLjQzMiwwLjY3NSwwLjcsMSwxLDFdLFs4LDAsLTAuODQxLDAuOTYxLDEuNCwxLDEsMV0sWzEyLDAsLTEuODU2LDAuMTQxLDIuMSwxLDEsMV0sWzE2LDAsLTEuODQ1LC0xLjE2NCwyLjgsMSwxLDFdLFsyMCwwLC0wLjgxNiwtMS45NjYsMy41LDEsMSwxXSxbMjQsMCwwLjQ1MiwtMS42NTksNC4yLDEsMSwxXSxbMjgsMCwxLjAsLTAuNDc1LDQuOSwxLDEsMV0sWzMyLDAsMC40MTMsMC42OTEsNS42LDEsMSwxXSxbMzYsMCwtMC44NjUsMC45NTUsNi4zLDEsMSwxXSxbNDAsMCwtMS44NjcsMC4xMTgsNy4wLDEsMSwxXSxbNDQsMCwtMS44MzQsLTEuMTg2LDcuNywxLDEsMV0sWzQ4LDAsLTAuNzkxLC0xLjk3MSw4LjQsMSwxLDFdLFs1MiwwLDAuNDcxLC0xLjY0Myw5LjEsMSwxLDFdXSwid2F2ZSI6WzEwLDE1LDAsMS4xLDBdfV19mUgtrwAAATpJREFUeNrtzr8uBGEUhvHnTEaWYDZLaEQvipVIZEwj0WwIjURFQ0HpFjQqCndAsYWQuAGVTQiJ9TdU3AKCyjc739HIsBJuwPl1b/PkBeAwjvVgZET5dL3QpTeL3fk+3ynpSbWU776tae3fm8l3ebmmwytX+V6vnOlGpZ7vn/2juVJT/26/Sy93v/entG97+tf+5sRNU/8kSbQWx0394/mv3l/kNEnUeU8ggvOeaOABlynFQoAIvI17og7BOXANZUbHEAFNPZp6ei5W0cyBCGFrxOztG20tEQ3vEAkYelyiMwxxqqSffRFIM4gKwuu4p9guPL54oo6AyedRgvYWNPUg0FtfQzOHz1zeFxEaPqUtjCg/LRGFYf6/OHjPe6a4DAKBuPokGGOMMcYYY4wxxhhjjDHGGGOM+ec+ANmHkpw7gosQAAAAAElFTkSuQmCC'),
  ('primaaprilis_tail_banan', 'Ogon-banan', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABEXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTEwLDAsMF0sImJveGVzIjpbWzAsMCwtMSwtMSwwLDIsMiwyXSxbOCwwLC0xLC0xLjMsMiwyLDIsMl0sWzE2LDAsLTEsLTIsNCwyLDIsMl0sWzI0LDAsLTEsLTMuMiw1LjYsMiwyLDJdLFszMiwwLC0xLC00LjgsNi44LDIsMiwyXSxbNDAsMCwtMC41LC01LjgsNy41LDEsMSwxXSxbNDQsMCwtMC41LC0wLjUsLTEsMSwxLDFdXSwid2F2ZSI6WzUsMTgsMCwwLjgsMF19XX2Vg2eKAAAB4ElEQVR42u3ST2oUQRTH8e+r6p7unhkmE+NGA9mIC12IRuMfcCeICxci4lU8gSC4EwLewSsIClGTA3iFSECSmUzS0z2p6n4ujCFhxIXZvs+qqF/xg3pVwrGN9UxnQRlevU0nddx4/FU45dO7TEUgX7nFoJ9w/dGXM/nm+0xbhaVrdxmNAw+ebZ3JN9Yz7aSQLK/SKqw93ZzrD1EZXFklzxw3n3w7ydcup+oFtraDALx401MR+PCqPNPxP9yfRWwAhSL3TKtm7mDioZ4piwsp+pciBdoWxvuBonBzeYjKtAZVaNv5Bu9ABIaDlKpuT/bvLacK0CrcuZTq89c9jTNFBF6+7el5ByDfPz7UpWHKaD/gHAz6CbvjQL+bEGJLv+sZTSLdwtNEJU0FcUJdNyRe8F44CoqqkmeOyWHk4oUOe6OAP84TL0yrhuFCiqoyOYjkmadVpcgcquC8sDcO9LueEJRWlTzzrNz/fO5X/pdkPAkclhHnhKpu2N6ZoQqjTqSqG7wX8szxY6cmSQQRoVt4Yvx96aOgNK1S5I5y2tDNPYdlg4hQzxqcE8ppw+JCwngSKauGInNMq999ReFB4aCM9ArPz90jVKHTEepTP8EYY4wxxhhjjDHGGGOMMcYYY87jFx2SzC6mW1xsAAAAAElFTkSuQmCC'),
  ('primaaprilis_tail_skarpeta', 'Ogon-skarpeta', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAlXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwwLDAsMyw2LDJdLFsxMCwwLC0xLjUsNSwtMiwzLDIsM11dLCJ3YXZlIjpbMTIsOCwwLDAuNywwXX1dfe/Y+3sAAAHBSURBVHja7dI/a1NRGMfx7/l3m4bQNg6ODgZCEEru0NJmiL6MLi6uvo/uglPFFyKupU0ilBJBamYDxUFIuEmbe3vOeVy0g10cjZzPfIbzfPkpfvm4vy/b1rIMgboxFN7TdI6983PFHz71eqKVYu49G1pzFyM1Y+gNBg/e/uvuPzyZTERrjYgQQiDGiDGGTqfz4KjhcCgHBwdcXV1RliV5njMej8nzfP0CfO335SZGrFKsQqBmDGWMOKWoG4MXAeDZ6en9cfnroURf4jYf4VdzzEYDv5rz+d2L9QswHo/FOYdSina7zWQyoVar4ZyjLEtarRbT6ZTvR0dkWuNFEBEa1lJ4z45zlCGQaU0lQqYUNyHQPTtbixj21fuAMpZQFWw90SyuPYolMZSAov74lsX1N94cHxNjRGtNlmV4a5nNZsRmk6qqsNayXC75HZN+fz0WMOr1ZBUjUYS97W0GsxkCWKXYspan9TpfioLno9HazfuvFrB5coIvCkSEuLtLdnlJlmVUVYVqNNjqdskuLuDwkP8ywMu3P1DaEu9uUfqCGCokLlDaop0ilB+wtR2SJEmSJEmSJEmSJEmSJEmSJEnW3U/nJLvVaQiKIgAAAABJRU5ErkJggg=='),
  ('primaaprilis_back_pudelko', 'Pudełko z niespodzianką', 'back', 1000, 'data:image/png;base64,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'),
  ('primaaprilis_back_tost', 'Plecak-tost', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABB3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSwxLjUsMi4yNSw3LDcsMl0sWzE4LDAsLTQsLTAuNSwyLjI1LDgsMiwyXSxbMzgsMCwtMiwzLjUsNC4yNSw0LDMsMF0sWzQ2LDAsMi4wLC0wLjMsLTIuNCwxLDEsNV0sWzU4LDAsMi4wLDAuNSwtMi40NSwxLDYsMF0sWzAsOSwtMy4wLC0wLjMsLTIuNCwxLDEsNV0sWzEyLDksLTMuMCwwLjUsLTIuNDUsMSw2LDBdXX1dfQ5yORwAAAOfSURBVHja7ZfPax1VFMc/586dmZf3WiUFoRZc6CKgYBAqihCkBXeSqovWjQt3iohQamtbMU38QRZVceHGf0FE0WqhItZixY0bRRTcWFwoWFNqXpI3P+69x8WdaOKbbEQtDfPZvJlz5553z/eec+6M0DA3m6ogAOQpWBPtRQ2ZBQG0ebaswavSs8LJ9yphAwsPZZo0ljSBOsS5aQIuQGrAa/RrJPouXXSuwPwH0Z9+fbcyvQjfnIDpefjhRZhahO+Pw+2LiDyw6X83xrBwphobe/epnjqvHHqr3DRm1i8SIyjKIAdVqH20u6D4EBdXOZANzycJY4QAiQERGNXgm/vSRb/DUqk95DYKsFYqIQDyl28ApudZuXgUpk4SvppDb3mOXz85zGj3EYovj9JGZgUXtHVsWCgi43b72qFMXRPswWPPsjqqyDNLnluc87xz+nWEuOAdOex/4hkGg4zEGEZFzcOHVc+9+QarZQx6Io2/2qyjcFGUGyeiiD0v1L7JihSMEVIDNoGg8OrBTCsPP545zp77X+CXC/P07zrG8LN58juP8NP5l9g9cwJ4bCyYolLaw48ZPSxa7ImAmrhLt05+Bzdb2LUv5vnOHkLMBh/ijt0xdQmuVITJGcxkH7064myA5UJxHnqNALWPO1I7JSiUTlCNPuqgWCOUTkkTGCk4D3kq1F6pHNx24FuBR5tlrgf7+N/uN6NAP5PWsTpEgccEWC5gIov1yU37IUvg8nnYOQOrFT409etj7Qa9B9klmJUvqMN9JEYYFrB4thauMT0reL91BoyqFntuY0OyBvCB4rcR1t5LWKtg6SJGYv1mSdzZoqjp78jhhhnS3MLShS3T7r/k+QdT7aWCC+C90s+EoLH05mZTtUawCRS1khihchB0fKV2tVTExMlXLg9jg7OGNDH09+yj8h/jAziJKdQf5LjaYxMDzjPUvVTuw/9dgFc++ncyzthEKGvFB2UwyKidx7nA6s+f8/vVEWulUntlpYzqVaWLfcEFVi99Si+35PaaZ/8/Rk7NZrp+dDgfz+XQHIOJgSwRCqd/XgeNTarXNKykqa3T5+rrV4W2+nr5kay1tN9+Mtf3n+7pdonVtHdMQbcI0QgsrWyb+NsFcKH9rQlgeRRflbe1AP1s6/M0bJ/N31oABVLbPsGH+E2wXbALBzL1QUmtkAgULn6cVEE5NZvp+tt1mgjWRAFCoKOjo6Ojo6Ojo6Ojo6Ojo6PjeuUP/xakqR3O9bgAAAAASUVORK5CYII='),
  ('primaaprilis_back_arbuz', 'Plecak-arbuz', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA63RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMuNSwyLDIuMjUsNyw2LDNdLFsyMCwwLC0zLjUsOCwyLjI1LDcsMSwzXSxbNDAsMCwyLjAsLTAuMywtMi40LDEsMSw1XSxbNTIsMCwyLjAsMC41LC0yLjQ1LDEsNiwwXSxbMCw5LC0zLjAsLTAuMywtMi40LDEsMSw1XSxbMTIsOSwtMy4wLDAuNSwtMi40NSwxLDYsMF1dfV19BD4qzQAAA11JREFUeNrtlrtvHUUUh78zu3sfNo6fcSIK3kaWIxnJdoObiEShSI3gT6BAKaFESHTpKBH8CSlSIiEKGgpLxIloUHgEASJBxLrXj3jv3pk5h2KuTaTcSxwpKWztV+3MjmbO/Oac34zwELNXz5uWAdfOMR/BCVI4zGsaoICQ+noRcofkwtaH3wpDmP5g1eRuCc+34V4Pm2siW31spgBI37MNXMejk/lhu/PFzaHzHc57acFA6Hx9+5Fxp99dNlPj/rUf/neOA/KHGxaU/IWJJEC01FdF9H6J+UixMP3f2P0AmRD+2hs9uxnFmeeIp3Iy79AzLSQ4fG6IE4q5MXS+Cb5E5ls4V+AlPD5qkXRAw5eEQexPLkA/Ev/YRZsZuh9w4zkWDMyQIsPf2cbKgLRzrAyHwYwkGv6fPSw0sO2ANYGtfWy2AY0Mv9XDNCDbfaxQ4r0e8uL4Y4M2NXAj1g2KFNnRBZj77ILhBopaygIAN9FAGg6CJsWriBQON93Cf/w93y0vU6kigF9ft1N5zo73vH2uJNuJ2NkWVnowkFaOdQPmI65wuGaWNqAGuWDzTdxWH51vYr8/YObKmnG3TOXw+eajO1VLIgxLjtyhVTi6AKZGNtMi/LkLajSWZtE9j+QOmklJ/1MHBPKXJgm/dPhqaYmX220yEc5ubHBndZXCOX4zo/vlTeEZY2q4EadsUVPsRy4Br8nkgkEmxG6FNDLIBPqpzsQJOMHKgBk4oOEcBtxeWSEblMGbt2499c1OXXzNUEulJpKK3AztB6YvvW6mCkaKLwz2kskTZEAVICrSzABDBimmnR5kLi22H5DCIZlAFalU+buqOLe5ya9rawDshsD1xUUubGw8VQG63/z8TDPKmVekmSe3L9PVpjt9ZKzAvCYTDApR0V7AgtINgWjGjysrdL2np8rijRs8iJHjhkx/sm4EPTQlC4Yby0FA93wa1EoCSTvHeoFPL18h+oABoerTnhinX1YE7/no8vvCcWfq4oJNvfXqUJude2fZTr/3hnFCyEf47GgnVT1wihMsgBqjjljyjJPE8GM+eKQM06YKmOoJF0BHl7jkDuvHk1MCk+dfMddIrm+D28CC4gqXHiGDh9Dhv6gjn6E1NTU1NTU1NTU1NTU1NTU1NceAfwF1BbrCamfzbgAAAABJRU5ErkJggg=='),
  ('urodzinymc_pet_creeper', 'Mini creeper', 'pet', 1500, 'data:image/png;base64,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'),
  ('urodzinymc_pet_slime', 'Mini slime', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABjnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwwLDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzAsMCwtMi41LC01LC0yLjUsNSw1LDVdLFsyMCwwLC0xLjUsLTQsLTEuNSwzLDMsM11dLCJ3YXZlIjpbNiwwLDYsMS4yLDBdLCJzaXQiOlswLDAsMCwxXX0seyJib25lIjoicGV0IiwicGl2b3QiOlswLDAsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMzIsMCwtMiwtNCwtMi41NSw0LDIsMF1dLCJ3YXZlIjpbNiwwLDYsMS4yLDBdLCJzdGF0ZSI6ImF3YWtlIn0seyJib25lIjoicGV0IiwicGl2b3QiOlswLDAsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDAsMCwtMiwtNCwtMi41NSw0LDEsMF1dLCJ3YXZlIjpbNiwwLDYsMS4yLDBdLCJzdGF0ZSI6InNsZWVwIn1dfQ16Fd8AAANUSURBVHja7dTLT5xVGMfx73kv884FChRhsBQTaBTToSBW8bJQN7rQmJrowqT+AbrRpTv/AZPuXbgwsVoTNWmaVBfeTUljpVxKa6shgIVSBhjmwsx7Pee4wDQhjmVBYiU5n9V7Tp7z5P09OTmCJt4ZP6Vt12Gi9gdPdBXQUiETie3aXFyZZSTTTyrrcerxtwV30fvhS9rKuWAJdJCgY4VIOyydPHvnXPfJUV08PSkAul5/RKM1a59NC4DuNx7Vyo9Z/+KKALjvtWGN1nfWnScKeuPs1bv+w26cZpsyltx/rJ/nwx4ulGYZjg4R+yGd/Xle6HmGn4szDMeHdm1uZRycfI6k2ADbIl3oIrh8e0dN8fSk6Hz5qMa2WDszJQAOvviwBih+fHlHuPXPZ3as9xr+XweQ6zxAEkR4rVme9UZZnprDa8kAAq00T3ccpbK8vmtzHUnim9Xt71ASTKxgtaT+Ubdx7tqOIKXz1/ccbE8D8CtbtPZ0EAchbtoj05YjrAc4noOMEyzbwvFSTRv2nXlFC9cGAWgQroXyE+z2NGorwmpJ0ffJie0aC/589cv/LGzTW9psUyWK4vWbrMzMc+7Hr1BSIYDl6XlKC6t8+9tFkjBu2lBVQ6w2D1UNkZUQpyeHqkfISog70I4sB+hEYedzKD/hXhPvLXyk/XKdKb3I8dQASiq0BjvlcKl6g1Gvn+zBVhobNdIHsowXZxlrGwQNCEgfyPLD3CWeyh8j9kM+nTyPqsdYGRctFSQKLfX2tNM2KpRYWRdVjxEpi1tvfn1Pb4B4d/YD3fFAF3bK5bulXynUurEcm96hIyRJxE+VKwzMZci05+h+qA+B4JuVXxiq5AlqDXpHBghrPhdq1yhU87w/8pZgH7H8yhbCtgiqDZ7rGcV2t5+Fyuo6USNkTBxBSUkcRDTKNYJ6g8foJ6wHCCFIwph0W44nM4OIfRX97wEIIdgqlnE8h6DaoLFZI6oHaKVIwgjQyFiipCIJYxqbNWzXwd+sIeMEJRWlxVVSWY8kSvbdAJyoHlK5VaK0UGTGn6dgH0anNcUbSzgpl4ny7xzvGCQo16mvVdBaM12eY+zwEFppbl9dJIlivp8ZZ7TjQQzDMAzDMAzDMAzDMAzDMAzj/+sv6S2GNYUjVWcAAAAASUVORK5CYII='),
  ('urodzinymc_pet_allay', 'Allay', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACWnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMiwtMSwzLDMsMl1dLCJ3YXZlIjpbMCwxMiw2LDAuOCwwXSwic2l0IjpbMCwwLDAsMV19LHsiYm9uZSI6InBldCIsInBpdm90IjpbMCwtNywwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1sxMCwwLC0yLC00LC0yLDQsNCw0XV0sIndhdmUiOlswLDEyLDYsMC44LDAuMV19LHsiYm9uZSI6InBldCIsInBpdm90IjpbMCwtNywwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1syNiwwLC0yLC0yLC0yLjAyLDQsMSwwXV0sIndhdmUiOlswLDEyLDYsMC44LDAuMV0sInN0YXRlIjoic2xlZXAifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzEsLTYuNSwxXSwicm90IjpbMCwwLDEwXSwiYm94ZXMiOltbMzQsMCwwLDAsLTEuNSw0LDAsM11dLCJ3YXZlIjpbMCwwLDMwLDMsMF0sInNpdCI6WzAsMCwyNSwwXX0seyJib25lIjoicGV0IiwicGl2b3QiOlstMSwtNi41LDFdLCJyb3QiOlswLDAsLTEwXSwiYm94ZXMiOltbNDgsMCwtNCwwLC0xLjUsNCwwLDNdXSwid2F2ZSI6WzAsMCwtMzAsMywwXSwic2l0IjpbMCwwLC0yNSwwXX1dfUA9SD8AAALpSURBVHja7dPNa1xVGMfx73nOuXfunUntixSrUmtqDNqkNGhAC10UBAW7EFwILqSCL7F2of4F/gEFm6I1oETElStXvmyKC8UWTTpOx06SWlMolLa2kjgvd+bOnXvv6WKqEDpKxYURzmd1Fuc5PM/vnKO4afbbBTtda2CzHlP3e3x41UdpzZkX9ygGGH/vGyuFkLwbo4wBQIISNu0BUH350Vvqhp5+wyJC6/OjCmDowJuWPKP11btr9p6Yq9nfV1cQEYIwpBt3ERHCYpFOp80z+x8b2NNnJ76zQVjEGEOapmRZRhiGxHEHz3g8tffWWcwfi6OV6wBMPVBg9voQSqW8ui3hMIMp0ZRGJsjThGhpHgmKhNtHUdrQrJ0aWNP68tiaBlpfTA8cpNlosG//PqIopVqew1rLxOTjWGs5v7TAX/E8n4d2jROEhp8qVUSEe+/bwZYtJX44NT+wxnxauWSPLFsObW3w/pWQj1a6vDVqeGexx+atdzHxSc2KV6D8/MiaZiUokScxyi+gi3dgsx5KBJRCGY9/I017VH88S7sd4fsFtNFU5r/H83ySpPu3tecWzqJEaDbqaK25eGGZWqWBEjX4InfPnLSIoMQQ3DPMoU2/MX2+ixKNzXoUh8d5Ianw+pOTa07YPXPS6tJGsDlZJ0IZDyWCtbb/BV56RPE/oMaOfW1fe7DIzGKdw2ObOb5YR7yAg9sSPr4EUyMhH1zM8O+8uz+oNv3b1t6fISEaMR55EqNLG8m7HaQQkicx5BnKDyg/N7wuA7ntpvbMlm2442F0KSD6ZRGspTS6i7TeIr68TB632TC2F5tnRD+XQYTSyATia5q101RfmVyXAZjb/pdRgzSqo/wCvZWrYOHM28dBNDufPYgyPlm7iQTFmy9FY/OM7rVr/yDmdRwAQPfyBaJzp9FDm1BKsf2JA+jiBnqrv/ZDaq2iUFhrsVlKa2mOLOqH4jiO4ziO4ziO4ziO4ziO4ziO81+7AdEjH3p3c8kAAAAAAElFTkSuQmCC'),
  ('urodzinymc_tail_trawa', 'Ogon z kostek trawy', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8HRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTEwLDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMCwzLDMsM10sWzEyLDAsLTEuNSwtMi4zLDMuMywzLDMsM10sWzI0LDAsLTEuMCwtMi42LDYuNiwyLDIsMl0sWzMyLDAsLTEuMCwtMy40LDguOSwyLDIsMl0sWzQwLDAsLTAuNSwtMy43LDExLjIsMSwxLDFdXSwid2F2ZSI6WzUsMTgsMCwwLjcsMF19XX1xOdBXAAACK0lEQVR42u3Uu2tUQRTH8e+Zmbs32U1ECx8Etbb1gYpoFP1LhIgIooUIgp2oCBqwsZKgja2NhYWgFhYaUbCxEYkPTEBByZrd3N07c45FBBM12ERIMZ9unvfObx7CIqMPTpr2IhaVvRfuUHrBCVycnBP+Yv+94ybBI8Gx59wtSi+oweXnf/Y/cP+ESfCMnr/NfDTGX3bk92+74NhxZgIvcPXFr/aDD0/Z7rMTS+pWiltSUmPdrq1I4WgWwsiQI9nyg32zwfC2jaCGAeubDu+W6WygvUhfl5lQjf7XLq1CKIMsCQ41nl05yr67Y7bSAYTFhdSLfJ18BwYCfPiecP/IvP16BnGO0gufu4r99otHnp6xVEW0nyiGGkxeGyMMlRzuR0tVRJwgwaH9xOCWtTwZP4ZWNUfWDJhWkUej11d81xeTQ49PWxhqEDt9XOFJVY0lwxULR9sPFGg/It5hSTE1tKqR4PHNAq0ibqAgtit8qwGqSPDUs/P4wYLtp2/ify4hGkQ1vAhRDREovZAUajX8z7STGqUXqmTceNX9vwGc3dmyLcOez12lSsZIy/Otp9TJ2NTyfJpLNLywrhRmukoQ2ND0TM8lBoKwthS+zCtBhM3DjvftROmFkZbn41zi0jLvx2oRqmRMtRMYeAdvZyODQTCDqXaiVqNW6NRGMiOKMN1ZuBrz0ZjtKQYEB2++JZIt1HdjpFayLMuyLMuyLMuyLMuyLMuyLMuybJX4Aa78ACzbSMWOAAAAAElFTkSuQmCC'),
  ('urodzinymc_tail_lis', 'Ogon lisa z Minecrafta', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAPvSURBVHja7dHLbhtVAIfx78zVl/iWxGlo0zZ2nFRNL3Fboi5QoQsQEmIJCxYUiSeBJ2DDHnaV+gSwqAQSQmqJiugll8aOc2njJrXdsZ2MZ+yZc1h0QRE2Uvfz2430/WfmzAje8PNHcZU0BettSTGl4YWKdl/xxa+eYIhfvrqkxiydl9sbGEKQmCnhBwr9ZRWl4OZP7tDdyq1x1c8VSHW2CaTC0AR+roBobGHosPRDa+ju3pfjSggQk0V6L6pkLIGXK3L9u5Wh/f3795QQYJoWAOXylf902psXaUtwNqmhC4hp8P4Jg75kJG+/woJb4eqETtIAf7/ClaDGUk4jpo/eBQqyR9ssTr6OBlJhtGpczBv0gtE7farI8kmTg50KuZl5zmR0atXNkf36+jq2bbO7u0sQDL/xvz6AF8JjJ6SU0jgKYKURMpPQRj7g0FOs6AVWHYkEmp7iiV3kXkPi/s9BlAI/V+SPwWnM6RK2LhD5OapmATVeGLmzX9V4dBCQO1VEHlZ40gi4eP7cyP7ChQsEQUg+n8fzekMbcf/ThAKo9xRnkxoKqHYli1kNFNSOJBO2QAEHPcX5xUW8QNLb2yA7ex6AVm2NmCEYTJUASDYqDE4svP7bzzcYMwWDbIzM6QWc3Q1sQ+DnimQ6NRDQGyjEVAmrWUUBYmoev/6UQIEuoB8qRH6OsfYWfgjW9Dx2q0I/VPjjJZJOFU2Akypifv0jnueRTqcBgef18H2fdDqN47SJx2P0eh7Xrr0rAPTPzhrflCd0Hr+SGEJQSmtUuhJLE5xKaDxoSXKWYCapsepILLfJvHiF01e4ToOZsEXGEtRdRazX4h3p8OxY4bWbXLUdMpZgva2YyJocO00sXSAEpAOHM5M6TxshfgiZwKHpSQZSobstijmdl66kPTbLcvaYu6sHxKfnuJzscnftBfpkkZLd5ffNA+LTJU7pHR7UDlk1z5FMJmm1Wjx8+BAhBLXaNr7vEYYha2sbBMGA27dvfwsg7tyMq7QJnQGkTNCFIFSKQEJfgqlBICGmgxuCGyjeK1/keWWVra7kw+XLaPurbHYkmx3JJ9cv89ejR+wcKT6/UUZ79pgHTUk8H6O4sMie4+HWq1wrXyKQ8PTQ5ahe5cbyEr9ttUl1d7haXiKQipW9Lr0XWwykwp4qYLd38ALFIHuGWHsXSxcwUcA7+Kf54Ps/BW/hrWKAu7cuqc6zCgkDvPEC6rCGoYFUED85x6BexZMg8rNojW0SusDpKzJTNvVjyWxaZyDh0JXkExr9UJGyBPtHkrQlMDTY60gWxnXcQPHxHeet3zESiUQikUgkEolEIpFIJBKJRCKRSCQyxN+qZcz5tCRgogAAAABJRU5ErkJggg=='),
  ('urodzinymc_tail_diamenty', 'Ogon z diamentów', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8HRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTEwLDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMCwzLDMsM10sWzEyLDAsLTEuNSwtMi4zLDMuMywzLDMsM10sWzI0LDAsLTEuMCwtMi42LDYuNiwyLDIsMl0sWzMyLDAsLTEuMCwtMy40LDguOSwyLDIsMl0sWzQwLDAsLTAuNSwtMy43LDExLjIsMSwxLDFdXSwid2F2ZSI6WzUsMTgsMCwwLjcsMF19XX1xOdBXAAACWElEQVR42u3T3UtUQRzG8e+clz1nX9LshSixIhEjCnqhEoroorsoEiWim276p/oHuokuIqgLI0JMVo0iyJJMLNbVCtPMXfecnTPn18WGuKhXKQTN525mnhk4z5lRrNH7ZEgc38fL5Xg5u4BojQpCZvouKjZwa3hcdHUZ5bgUl+pIrQp+hvLNy+vyvU+HJGhtY6g8jwpCStfPN2X6BorihlmG5ytgDDP9l1bX+5+/kpGKWbdnKzhrB142y86ubhBQQUh49gKi4003p4mm9UgXJooa+VM9m2aV6yKpQZIE0XqDda9xjushSbI6335/QIo/qqTLS7Q/eCFbXYDX1IbvszjxHi+XQ3Sd6HUR5XqbF6A1S9NTBLt2k5a+EX8cB11vynQ8KorKZhkzBscEuHv3gQiHBidFaiuoMCStVhhNfNJaFbe1DZXJ0PF4VEAoXdv6v95U/MFn74REk8YRbtseRNdRKHBdzM8FnMIOJKqBckCBkysg0QppFKFcF0RQYQgipLUayvPAdVGZAKlWMIvzSBzj5AugFGllGZXLo3wfWWk8GeV5pEuLqGy+cTsUKM9H6jFzd29sawGe+f6V8HQP8fgbktI0wYkz1KcmEK3JdB0jKX9BtMY70IGe/EC6/Iug+zj1z58QrfEPd5LMlZFohfDkOWojgziFFvzOo8Rvx5i9c3VbP+Cvb8D+ew9FZXNIVMPJF0irFZx8AUkNJAk4DmIMynGRRIMxOIUWEEFMgsQRKpNpZPwMEkeA/MlA+faVf7oAy7Isy7Isy7Isy7Isy7Isy7Is63/xGzLlD9QlHCeXAAAAAElFTkSuQmCC'),
  ('urodzinymc_back_tnt', 'Plecak TNT', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA53RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMsMiwyLjI1LDYsNyw1XSxbMjIsMCwtMSwwLjUsNCwxLDIsMV0sWzI2LDAsMi4wLC0wLjMsLTIuNCwxLDEsNV0sWzM4LDAsMi4wLDAuNSwtMi40NSwxLDYsMF0sWzQwLDAsLTMuMCwtMC4zLC0yLjQsMSwxLDVdLFs1MiwwLC0zLjAsMC41LC0yLjQ1LDEsNiwwXV19XX3TBTyzAAADkElEQVR42u2WS28cRRSFv6ru6cdkiBTFCiGKE8dCoAABlrBFCESE8gcQKzZI/DsWLEDiEY+wIyGFvJWA8vZDCdieV0/XVHcdFjYhwjPCwCaR+lv2ubdu9e1Tt8swhe9+6EoSCsJXnnbepj/ok3/xOeMQqCTa1uIlauDcvXtm2jpnP3xP3ld88+35qfpLp84IxPqdq3v0k6ffkTGGu9eX92jHFt9UCDUbd6/t0RZee1c2irh9pTu15t+JZwknTpwEoNVqkSQpN65fpQyBt7KMQQh4idQYHno/Nf/jj95XqANpknDu7Af68quv92xIqjHGTs031qJQ82+RAqHWvuOnVq+rmrm5OaSAJEKoKUuHkyglDtidtLa1VDMWHg5HlM5ROkevP5gRZVAIM95kp/YMEWZp0uw19+sAG1lCCOR5myRJ8N4Tt2KstUx27Q9Qananv19a/kcLGgzY6Q4IIWBnaLvJM1ojjIn+XwNGwyErK8t0Oi9grWVcjMjSjC2Jde+56RyJMUwkDkYR/xUh0PSvZYyZ6QAFzT46xhJCte89mO7iom4VBcezjPtlyUKWcTCKuDwa8Xq7zY2i4I0DB7hVFBxNUx47x4tZxsOyZDHPCRIPypLDacpaWbKQ59wZj/lsY8NMG1zGmL/svzsDjLGIXetKYCDJOijUVN6hELBRRHhK/7MBkjDW7j43RHELayz3b/60vyFogDNpyvEsoxMCmxK+rjmdJMy3WrhWi1NJwsXhEGMMx+OYV9OUuKoY7561o3HM23nOxapiodXiYVnuKbR2+7LhWaTbXZIU5NxYUq1ud0lXrlySJPV6W9rc/E1FMdTKyrIuXFhWr7elHYKuXbuqpaXzqmsv753KslC/39PKyo/iOcF6P2F7e4sQAs45qqpic3OTsiyQxKFDh+j3+5Rl+STm0aMNtre3GI8LkqTFcDjc+f2EmjiOnrL5s08cRRHWWoqiYDKZIIksy6iqijiOWV1d5ciRI3jvabfznaE4HtPpdJDEYDBgOBw+yU2ShMnEPz8NWP/kU0YSh9OUTefYNoZK4n4InMhzHpcl83nOpV6Pl/OctbrmlXab5dGIVhxTAT/XNSfbbR6Mx8ylKRcHg+fIAcZwvSyZN4a1yYT5LMNJrFcV3jl+956RtQhwEredY2AMq95zKopIjOFX75k4xy/OcWznmtLQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ8EzyByI5HEJv6a9wAAAAAElFTkSuQmCC'),
  ('urodzinymc_back_stol', 'Stół rzemieślniczy', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA0XRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMsMiwyLjI1LDYsNiw1XSxbMjIsMCwyLjAsLTAuMywtMi40LDEsMSw1XSxbMzQsMCwyLjAsMC41LC0yLjQ1LDEsNiwwXSxbMzYsMCwtMy4wLC0wLjMsLTIuNCwxLDEsNV0sWzQ4LDAsLTMuMCwwLjUsLTIuNDUsMSw2LDBdXX1dfWyLapUAAALNSURBVHja7ZbBa9xFFMc/781v21SCod020IABvQgePNiLeOpFEG89tFK96T/lVSmIWj168qI3sZ5KpSCKSIo1aRtTTJrf7sz7epjdWMxuXSOIwfncdmZ+M/O+833vrTGDqy8/o5QMqf4uIdzAzRAQIZIboxIY8OFXG8YCvPTs0zIzvvlh59D6V188q1EOvvj2waG5C8+tyA2+/v7wdxdfOKMuGZ/fvL/QHf5MN2uwSLz2/CZrvzk/nQrOPHQ+2TxHKeLK+XvkgNNLsJ/h/Y3hwodNxZt5ZohBmh2DJKrUh0nJKMGR8ZmburH8wNlaCdZ2nf2zQUQVBuBUByWgL3XtwgIIujnrcxFztMHMkDR3zzJn7sgCSLA7DIa/Oj8vByvbjlsdt8lLFsHJVF9uUYz5lzWDUY4numcWoxwksyMLMDMFQuKzW6skN/pxIblRIhgk49qdavmlzunz3/Oe5ik+EX2em0LC5wSZ3J4o3F8+yluvrKtzY1xqoTsxcHIRqObX1HruRj+uBw1SPTS5YZOLSdXCkjAzbt/dqa55LI/djDwpqCXqq3duFImlznE3dvuCm9VaMZkP/ZEe6bE9MHjqRMLd+HJG8VzIAV0yLq9u0jmMClzfXAXgnfUt+iIGbuyOxce/rFJCvL1+j4Eb4xDvbZwDiTfPbx0Eujww3v1xOLPS/xfxR30hWQ2+85pTEVXxzo2dXjXXVVtfn2GnV/0mByXE3UsfsDQpjN+9fo1jEflBETTIqgIkg1yCcRHb+2JvLHLA9n6t0pLYy0LAwxF0ySZ5a9x/JJKDuzP6J33pX6abFiABexlyiBwFATmqK6Z9ui9RO8RYnEw1T0cRLH/0BlDHT1+/SvLhsRHALl1YU5ccSYxK/TMyLYjJ7aDt5SIGyRmXwCZzbkaJ6ghJkzZXU+fTG3eOUyY0Go1Go9FoNBqNRqPRaDQajcb/g98BYWx2anZMbaoAAAAASUVORK5CYII='),
  ('urodzinymc_back_shulker', 'Plecak-shulker', 'back', 1000, 'data:image/png;base64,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'),
  ('dziendziecka_pet_piesek', 'Piesek z balonika', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABcXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEsLTEsLTMsMiwyLDZdLFsxNiwwLC0xLjUsMSwtMi41LDEsMywxXSxbMjAsMCwwLjUsMSwtMi41LDEsMywxXSxbMjQsMCwtMS41LDEsMS41LDEsMywxXSxbMjgsMCwwLjUsMSwxLjUsMSwzLDFdLFszMiwwLC0xLC0zLC00LjUsMiwzLDJdLFs0MCwwLC0xLC0yLC02LDIsMSwyXSxbNDgsMCwtMiwtNCwtNCwxLDIsMV0sWzUyLDAsMSwtNCwtNCwxLDIsMV0sWzU2LDAsLTAuNSwtMywzLDEsMSwyXSxbNjIsMCwtMC41LDEsLTAuNSwxLDYsMF1dLCJ3YXZlIjpbNCwxMCw2LDAuNywwXSwic2l0IjpbMCwwLDAsMV19XX3y71zQAAADHElEQVR42u3Tz4tWVRzH8fe595x7nnuf+cFEyza1CYIaoiKNoTZBLVoEhYG2qSQD6QdC9TdkBIpMFpiTOETZqsgaW4SO41RYqROK0lCmTSrTND7zPM+d+/N8WxSTkk8bEwnOa3s/nM85X75X0cPM6F4RoJ12qI+c44H3XlK9ske2fSx5WbBq0+MKYObNT2Wp22bk5ScUwOTm9yXShlWbHlMA0298KJE23P3io+rSvk6WktgY9e15hsfWX9Z34q0JqZ3QybpEMwvc9e6Gle8H1m6RKDSs3r1RARx6cptEoeGeXc+tZCbXbZX+KObOsWcVgIhIBehej8rKnKZN4OgFEmN7xZh95wuxOuJit83M6F4ZaPbT6ra5cWCIH3fuFxEhK3Osjjiz66CICK1um4Gkj2Ojn8jwxkcUwHKR0zCWxUM/0NDmHz3t5RSAxveLtIr07/4N4+JEiELNsad3yKBt0sq7OHGcWD8mt+14SgE0dERa5pedqf9tAM4JZV1RuIpENXoOYOngLIUrScucQdvk17rEiWOhrkiMJa9KBm2TTBxFXVHUJYlpMPdXbm73tGRTP5HHTfjmHAMPDpNNn+b49gnJv/6Z7PYbUEcvEAYB+eGzxKtvQaZOMfX6B9J3os3s4hxFXTHU6KOoK853fic2lrKucOI4sHaLxNpSu5qGjphct1VibamAhYUWPdf6+PYJycuC1pezmFAzMv7CFbP71myWSwsLV9EfJSxXOWVd0RfFOPlzmLGxFHVF6Sqcc/TbhEHb5GLWITENOkVKqAKaUUyoAtIy477x53ve8WrML7YlSZLeGyAIRmsS08CGpudBD+155aouOLHmNSnqinaRooOQWFvaxTIijm6Zca2kabryG1x5tdMO1kTY0CBcOw/veVVxHTjnqOsadfLtz8V8N0+gFEopFpaXUMDQ/bdSfXWW4N6byKZPU4tDByEmCBEgHrmZxf2nuGPnM9flAf8VPT95kqzK0YHGiSOvS5RS/LbvMKWr4LNfcDgUCieCCTUmCEk/OsOATfA8z/M8z/M8z/M8z/M8z/M8z/u/+AOTlYbsGnqS1QAAAABJRU5ErkJggg=='),
  ('dziendziecka_pet_mis', 'Miś-pluszak', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACi3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtMiwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTIsLTQsLTEuNSw0LDUsM10sWzE0LDAsLTEuNSwtNC41LC0xLjYsMywxLDBdXSwid2F2ZSI6WzAsMCw1LDAuNywwXSwic2l0IjpbLTIwLDAsMCwxXX0seyJib25lIjoicGV0IiwicGl2b3QiOlswLC02LDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzIwLDAsLTIsLTMsLTEuNSw0LDMsM10sWzM0LDAsLTIuNSwtNCwtMC41LDEsMSwxXSxbMzgsMCwxLjUsLTQsLTAuNSwxLDEsMV1dLCJ3YXZlIjpbMCwwLDYsMC43LDAuMl0sInNpdCI6Wy0xMCwwLDAsMV19LHsiYm9uZSI6InBldCIsInBpdm90IjpbMCwtNiwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s0MiwwLC0yLC0yLC0xLjUyLDQsMSwwXV0sIndhdmUiOlswLDAsNiwwLjcsMC4yXSwic3RhdGUiOiJzbGVlcCJ9LHsiYm9uZSI6InBldCIsInBpdm90IjpbLTEuMCwtMSwwLjBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzUwLDAsLTAuNSwwLC0wLjUsMSwxLDFdXSwic3RlcCI6MzB9LHsiYm9uZSI6InBldCIsInBpdm90IjpbMS4wLC0xLDAuMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNTQsMCwtMC41LDAsLTAuNSwxLDEsMV1dLCJzdGVwIjotMzB9XX0JXKmWAAACnklEQVR42u3VS4sdRRjG8f9b1edMZvoMwoRoEkRBRYgLF0l0FkFxIbh17cYsXLqRaAhCBkTNBUUEQfwQ+Q6KICGTGCVGBVHB8QIquU5P55zuqnpcVGYyA5Og4yIK9dt0VXdd3qrut9pY5/D+Ws4gJhh6IwmihDOjMnhrsbHVtgfeaLR0/jfuf3w7Vg1ZOvsjD84/ymdHp9faHNpba2ZgCPJYSQycMY7CG5w8t2Lr539tX63KGcfP5nmO7K/lnfH2YmPPPDanT765bABP7ZlT5YyPv75kAE/vmdOn3162I0/UqszW4nz9yZHGQbx3fuM862148Oq+Wo/cUxEkfm8TbS92jzzTFfy8nNYC+7sW5keaHRrejD/aCMDO2gPwSxN59/NbgR2dH0mCG1FUBiGBdyDB+k25ndXNGgfhXb435XP9Tv2rDRVn/LQcESAJZ3BpnOhiLv9TTS+SwCwHkYBfm8hgk8HePNNsYYZbTpxb2VJ/O3ZgViu9mPLQJ5iu8jghCW85DcZRGCDAGwTBscXNA16YH+U0EgxcvjqDynLzNoht3uiSiAlGQyMksXD6323AVrkuil21o+lFSPDCoZd4/uUXmUS41iV21fl7Gji4b8bxwKxn6G4/YBvEvTOOmOCdi8bs0Ngx7Th50WiD2L7NcWWSmESxs3ZMeaPpxd3irnfiRhBT3nAG7aTHu1z2lt+UgJUghjeDvVPAIcF3VyJNLw4+HNn97HN89FXHwYciVyeJ768GjHzQ/nAtsrQc0d1bP1VSPvHHIREE4y7gnaMNwgHLndYC7KOYRG2aw6ve/2JjLn7w5SkALvzJf5K9srdWH3Uzv42hhy4f2ETlxTrLv4sETELejQ8vtEZRFEVRFEVRFEVRFEVRFEVRFMX/yF9gOTlwuDNlhwAAAABJRU5ErkJggg=='),
  ('dziendziecka_pet_dinozaur', 'Dinozaurek', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAEFXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtMywwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMywtMiwzLDQsNF0sWzE0LDAsLTAuNSwtNCwtMS4wLDEsMSwxXSxbMTgsMCwtMC41LC00LDAuNSwxLDEsMV0sWzIyLDAsLTAuNSwtNCwyLjAsMSwxLDFdXSwid2F2ZSI6WzAsMCw0LDAuOCwwXSwic2l0IjpbLTIwLDAsMCwxXX0seyJib25lIjoicGV0IiwicGl2b3QiOlswLC02LC0xXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1syNiwwLC0xLjUsLTIuNSwtNCwzLDMsNF1dLCJ3YXZlIjpbOCwwLDAsMC44LDBdLCJzaXQiOlstMTAsMCwwLDFdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTYsLTFdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzQwLDAsLTEuNSwtMi41LC00LjAyLDMsMSwwXV0sIndhdmUiOls4LDAsMCwwLjgsMF0sInN0YXRlIjoic2xlZXAifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzEuNSwtNC41LC0xLjVdLCJyb3QiOlszMCwwLDBdLCJib3hlcyI6W1s0NiwwLC0wLjUsMCwtMC41LDEsMiwxXV0sIndhdmUiOlsyMCwwLDAsMS41LDAuNV19LHsiYm9uZSI6InBldCIsInBpdm90IjpbLTEuNSwtNC41LC0xLjVdLCJyb3QiOlszMCwwLDBdLCJib3hlcyI6W1s1MCwwLC0wLjUsMCwtMC41LDEsMiwxXV0sIndhdmUiOlsyMCwwLDAsMS41LDBdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6Wy0xLjAsLTIsMC41XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s1NCwwLC0wLjUsMCwtMC41LDEsMiwxXV0sInN0ZXAiOjMwfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzEuMCwtMiwwLjVdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzU4LDAsLTAuNSwwLC0wLjUsMSwyLDFdXSwic3RlcCI6LTMwfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTMsMl0sInJvdCI6Wy0yNSwwLDBdLCJib3hlcyI6W1swLDgsLTEsLTEsMCwyLDIsM10sWzEwLDgsLTAuNSwtMC41LDMsMSwxLDNdLFsxOCw4LC0wLjUsLTEuNSwxLDEsMSwxXV0sIndhdmUiOls0LDI1LDAsMC44LDBdLCJzaXQiOlstMzAsMCwwLDBdfV19V0RISwAAA+ZJREFUeNrtlluIVVUYx39rrb33OePMnBnHW9mDUQRFwWiThJiGGZExUBThUyRCGEgvlkkXKYLIRAiC7jd8E6IXISxKKG1GMbz0YlA4RvkQ4znjnDmX2Ze11tfDscEzM4WSPkzsH2w26/r913/ttdenmMbar7eKiOATS1gq4iYzAA4/9J6a3vf0ywNSjR2r9pxSAEPP9ktkNCt3n1QAp3cOSJJ5Vuw6OWPs6v1bxBQDlNH41CHO4xPL8GMft/VdvHeDjD55QC3ZNygSO0Y3HVCLPn1Qzm/+SvW9tloINGMvHlYAfa+vERUoKjsOtcq71rbKz30/1S7WceGV4akYM4Td8+XT0nP79dRHyoCidOsSKkfPMvxou7DjO1aICESBIjKaxHkioxCBauwoFQ0TsSUyGi9MmXKpAV03LaT26yhRbwfF60rUz5T5YfD9GZpmY8Fb60QFGt/MUIFGrG+9M48KNXiBUIMHFV6sDxS+adHdEeWt3yqAYPrEphDgrcc1M5S+qEXN1DTw5snLEvpPmEKALhjCUhHbSDGdESrQlz3eVxMQwHooGCR1EBnEekRaWyupQ3UE4AHnESeoyOBq6dQ8Mwyw9ZTG2QqmI8Q2UsZPnUOp/7TWWdGRoTFSxk1a0IrGmXJr1y6TC68OXxVRav2x7WJrMaYY4uKMTYvux3tPaX4P7/6+Hx0FZOOTBF0RKjBTZ/W7dW9fkYD1x7aLayStoIHmxOBnrDy4hR/Xf8Bd3zyFa2boQoAONFl1EhEIS0UO3r3n6rt/6UbYWkzXzQspLu3BZw7vPbf030a1Mk42kdB5Yx+9y28gHWviminRgk7QV64pLdeZt6yPecv6SM7XuWPvRgqLu1n+xRNMnhsnWtBJ1NtBPFpHBDqW9pCUG1xrtK3FZBNx65iLUBurMl4ZI40TfGrJqjHxaA3bTEnO13HNFB/bKw6UVBqUh0aoHP0NgOfVBirDI7zkB0Gg9vOfXDj+B+IcyWiN2i+jSGavuQFq1eebxScWFQboyLBx/hpMYBDv2Td+GDuRIF7QkcGnjrBUxGeOI49/ovgfoKbnAD61mM4CthYz9PCHsy7y3oPPiK3FDD3yUVv70LZ+iQLFyt2n5ow5bfeOCjRBVwHXTGe9+v5GnEcFpq3upxfulL7OgNBoTu8ckLliQNs1mFUnCbqLINJ6/u3TMe0G9b9xYk4eCXXf0DbRkSGrJYTdBcQLtp6gowBlFOIE8R5bT9Fh69/gJjN0ZMALPnMEXQUOPfDOnDQgqI+0EpCwtwNbj7H1tJUNZg6fOZRSmI5wRo6ek5OTk5OTk5OTk5OTk5OTk5OTMyf5C/Z62Au7DyFbAAAAAElFTkSuQmCC'),
  ('dziendziecka_tail_teczowy', 'Tęczowy ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAPRSURBVHja7dTLb1tFFMfx78x9+NqOnToP4jppEtKmFbS8ilSkCsSqYsEfQFcs2PUfQWLNumLNjr8AJIREoYuqpG2axq7zIGmI8/Lr2vcxc1ikEpVwKnV/P7uRzu+emaO5o3jFLzduiKc1ibX4WmNE0Erx6b17ihHufz0hdnIJ23pOaoWyr+iWF/GON8i7ivd/OByZe/BjRYLSMv2BIU8TpcD6F7ECJqzz0VfHI3Ozd78UAJ13sf0EXfZBYPv2TyPrP7zzu2ivgIg57fv99f/V6VcXUqtR8Tz+jiKcuTk8rdkcDDjLfmj5oDbG9RmXnKNoti2fzJe5cd4jNnJmzlogqvPxlW06odAfCHmeMzfexPfUmTkU5K5OvTx8DneqgAzTM8tFLCAoFDbujaxxX10Ee3u0RLhUKODu7mKBuSA4s8GFksOjlb9gaom4YpmyTVYfr9ArL+JOKuBoZK4QKKzAHw8SAh+iGOJU2DsUolheMwBFtNICARmmJNsdlO+cWT4/ncMkXfz8Oawp8nDUJ+/fvCkiQtF1MXLaPP/y+veMIe849NLTKU94Hv2lR0wvvsNwdw2tQKaX0a11EisUPMVB8W2k1cB3FIXZy3S3n1EJFO1blqC0TM7XDDtrWH+ZOLG4aYPUALmLOFrhmjo6WAYFblrns+7nqJyDDRNU4IIRxFgkNuicC64CpZAwQRc9pn/9FrGn+3X8IibqImIQa3DzFSSN0F6eP79bUAB6WK2ileJxr8fR9DQAv52cENZqBI7Dg06HtFbDAPfbbdaPDbWpPEaEtaOUmZLPTFFjBR7up1yrjuEoxfqxYaEScO28SzsS+qHQOVpn/8VThjEk/XXend3ACsSJ4NsGEtVpdwU3rVMde87egUVSi1MJkNhguzFutXg6hEGKtziOxAYJE5y3iqQHA6KTTeLuHml4SNh6Sjo4JjrZIm7vMGitEXV2CPdX//sF9ptNtFKUHIfu1hZtESY9jxf1OkopZnM5+ltbeEox6fuUxjTHzx7SH1/i3KABe6t0Jy4zdCKqSYNk5zHJxBIL0oAXT+hPXuGg0yWvNlisaRrbhtQIVy+6dEOhdWQxFuZmHDZ2DXECxYIiSoTUgA0jhitDQJDYEg3T09vgasJ7O+i8i8QW045QvsPK3VuveURGPitv5ufbFdlsGy5POAjw5MAwX9b807csV1yabUO1qEmtcDgULpQ0q4eG9765xMlBA89VxHqesrdNFAu+DxELOOkmjgOpXiQJNxgfU7R7whd3Tt54j5lMJpPJZDKZTCaTyWQymUwmk8lkMpkR/gX64OYsAWsX7QAAAABJRU5ErkJggg=='),
  ('dziendziecka_tail_dinozaur', 'Ogon dinozaura', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABAHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTEwLDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMCwzLDMsM10sWzEyLDAsLTEsLTEsMywyLDIsM10sWzIyLDAsLTAuNSwtMC41LDYsMSwxLDNdLFszMCwwLC0wLjUsLTIuNSwwLjUsMSwxLDFdLFszNCwwLC0wLjUsLTIsMy41LDEsMSwxXSxbMzgsMCwtMC41LC0xLjUsNi41LDEsMSwxXV0sIndhdmUiOls2LDE4LDAsMC44LDBdfV19pVK++gAAAddJREFUeNrt0j1rU1EYwPH/ecnNTdPEIviCk4OIKGKtY0EHFyfFfohO4lQVdFXBL+BQ/RDdBRdpVCSx4uTk0IogSELaJum995zHIVaMJIpgocLz2877eV4MP5lfWRSJEV9LkTxgU0/e6dNYeGoY4+KzG2KcQfKIiPDiyuOx+y49vynF1oDVq8sj6y+XZiVxhguP3hqAN7dnJfGWcw9bZne9njrO3G+Ovfdf8CODekr99FE6axvYxFE5NoMUcfJpEcAS8wC/+aLkAX655v29OYkCZWd5fWsYaHcQ6GWR5p3zkoVI4gxRhHd352Q3KXuaAAmRdnMdYyDvDogfvxJ38omHi+0MP5UgYdg1k8SswFVKI3NnH7T2rKp/w1x+tSQSI6GXIQIuLYEINnEUvQybeEIvA2MoHUgx1hL6GWCGlRfBlj2hn5PMVMg3B/hqmcHnLiKCryZIETElByLDdyI0Fp7siwT4rL3N9IlD9Dc65O0etZOHabfW8dNlqscPsvnhC7ZkqZ06QmftE8XWDu57wBIivp4Ss0DMCvJOf1jtqYTG9f0R4B87YH5lUUB+tLSxBuMtMY/YxBGzgC05jDMYZ1m9tvxfBKaUUkoppZRSSimllFJKKaXUqG8mdNOhcQRfEAAAAABJRU5ErkJggg=='),
  ('dziendziecka_tail_jednorozec', 'Ogon jednorożca', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAARNSURBVHja7dO7b1t1GMbx7/E9tnNPHCe+NXGcOm2atClNi0JLVUHVCiQkhBA7CHXrCAMD/AFsbCyIoSDEglqJ0gpaCr2QSmnqxPEl5OY4sVu7dn0959jH5zCwFBEP3c9n+0nPo/cd3p/ACxZ/uKWBhmPGg7Kapy6LaGNdzM3NCezjl2tRTRJFvGMC935fY2TYT2/vAL1DNRb/2uPDS2/t2/tyKaahwd5aAncwhFyrYnU4yaW26Bse4dNTx/btXf3qihYY9rLzZA9JlggMe8k9L3Dx0vv75hPR77RKpYamgaqqnJz/+H8504uPbP4JZ+ZPE19Nsr21zTsX3yaSiNKOyaQxdXgWg0Eg4AeLVWBsNITZDEMurW3vbKtO/sgsAz4/qZUIFxwmtr1e+r0+Crvptj3XiSBhsx/FqGEPD+EpdWDL77bNl2pB7LYEgnkWs7C8b8bwnwF9A8SbGVSxScg/RlJ9il2wth2gtoxUGhEeLT3gaW4Ps8lBvRUjGovxrJBr27tWkghsJMjvpBAMBm7IMF16Qm5rE7FSbtszblb58eZVTC2BeiTD9bu/IVXqbfMd5jjlioqJCHVx3yNBSN14rJWqZWxH3IjLGQZ6+mkGnUiRDFaLFdPhQZorOTRNxXncR/RRCbvdiWe0RWK5hsViY/yQhTu//vsFVFXF5ZUp5bqpVsv4xw3cvb1O+bUJ0KCYzTAYOEBDFMmur+GZCGMwmRArZQq7aXqHPXQNDJJOrOI5OEn41gLuARdbuymaSpMTU7NEklFUTWN6fJLE9jqSLBEeDbGT3eXgG6ChIbdmkKr3cDo7aDYUNDQc3a/Tku5Tq0uEJj8QAIwnp49/fu78BTLxDdJ7e0yGw+Q2dklurHN0ZobkUpRYMs78/Dyxh48RuvoIjflYixcRjAp+X5BG3YGiKLRUkXBogkQsi9yoMHNkCrPQjywrvDpipjHk4XmlwptCA+tEmL5QiGImy5lGmcHZaUoNjbNqHYN/FPehINvLq7wSchNyjiCh0DXlIWh3oxg1+mdHOeD0kilkGDoxTsA2SEGqkJFsVEpbPM1GqUpBMnsxBPNRdtMrFPMxitVRys83+Obbn78AMPncHm7E7mDPKQjAn9kVDOkqnXYHD/JxxHwRj2uYh4UkzZpERs4ydWyAQjFHS21x6nSDeEQinniMzzvGoK8Fy1AslnH5YG1FYXMryYNON5f7+1mq1biqdvCJWePrdB6lIXNTMPJRocC9WpVrNZHLSpWf8masdgelxRRXUrcZ6hukp9zF9+mHBEa81FI7/JG9zpg3QPZ+ksVcFne/i/PvvifwEl4qDLCwsKBtrlVQmgJDXhW52k2tJmPrMOIaEcjutNA0E46eEorYS+FZCWuHib97WpQaTcxWKw4BZIsVVBUEA05USk2FhiTSbbFQabUwGIzYOjv57PTcS++o0+l0Op1Op9PpdDqdTqfT6XQ6nU6n28c/Rdv4CCZZvFQAAAAASUVORK5CYII='),
  ('dziendziecka_back_balony', 'Plecak z balonami', 'back', 1000, 'data:image/png;base64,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'),
  ('dziendziecka_back_dinozaur', 'Plecak-dinozaur', 'back', 1000, 'data:image/png;base64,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'),
  ('dziendziecka_back_wiatraczek', 'Plecak z wiatraczkiem', 'back', 1000, 'data:image/png;base64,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'),
  ('wakacje_pet_krab', 'Krabik', 'pet', 1500, 'data:image/png;base64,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'),
  ('wakacje_pet_papuga', 'Papużka', 'pet', 1500, 'data:image/png;base64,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'),
  ('wakacje_pet_delfin', 'Delfinek', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABz3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMiwtMywzLDMsNl0sWzE4LDAsLTEsLTEsLTUsMiwyLDJdLFsyNiwwLC0xLDAsLTYuNSwyLDEsMl0sWzM0LDAsLTAuNSwtNCwtMC41LDEsMiwyXV0sIndhdmUiOlsxMCwwLDAsMC42LDBdLCJzaXQiOlswLDAsMCwxXX0seyJib25lIjoicGV0IiwicGl2b3QiOlswLC00LjUsM10sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDAsMCwtMC41LC0wLjUsMCwxLDEsM10sWzQ4LDAsLTIuNSwtMC41LDIuNSw1LDAsMl1dLCJ3YXZlIjpbMjUsMCwwLDEuMiwwXX0seyJib25lIjoicGV0IiwicGl2b3QiOlswLC01LDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzAsOSwtMS4wMiwtMC41LC00LjUsMiwxLDFdXSwid2F2ZSI6WzEwLDAsMCwwLjYsMF0sInN0YXRlIjoic2xlZXAifV196F+Q6QAAAs9JREFUeNrt1s9rHkUcx/H3zOyv53nypEkJBdtLUHtQ0rQRtCJUPXvon9CCCmKt4FWkB09ePUj10KiXIv0bvBXxVEJNn0Jra0XJJa2k5Onz7LO7szNfDytCyLMpKB5i5gV72d358f3MDLuKFie+/FFUnKLjlM+XE6ytmOQ5Z998RbGHU9+ui4gHwI2HDC6+vuP9k6trgtb4qgDvufX+azue64+uCcUI/9U7u8Y5ubomvrbceu/0rmf60+uCNqAjUAqchdpC1gMU2ALiFP/xyzvHa61Ea/ovvoSvCib5mMXnjqPUnrU3RZcTfFWCCDrtTOnXIN5jsh6mNzt1XLSZ2revLUq3TDlKIJ0BE4EtQTx0Z2EyasLwDibD3c3aCjFZD1dYxFmsdWRZQpKmrYWvXL0j3lZE/Xl8MebBhdM8//WAle/uiVQlLh+iogRlDHiHLyforMvS5R9ERwmDBw9BpLk6utkJnT7+s7f+Tt10ZnDj4fRwPnn16aszLbf2lczxxQhxDu8V1jqcq1s7so8fAVA93EAZw9FL1yg27jcrYSJuf/jGnhPU714WUM0KKgUoZHuT5dU1UboJzeVPQDzLV26IL3Ki2cPcPLf0jwp/agB4Tzw3j8m6dLoRzjlEpPX1wcUz/2oi/sqFqe3Xv+E/1RqATjuM791GXM0kL/n1/s9EUcz/jVq5eld0p4cbDxFbgjZE/cO4J1uoOEUZg8tHmJlDgCC2+ut+hLgapTX1cIuf3l5R+zEA7asJycIxus++QO/4KbJnFik3fwMgnlvAjYe4YkTUnyeeO0J0aIHs6CL1cIvq0Qbx/JHmbO5Tkd3aZPvx9+isC84BIOKx239Qbv7e7IjeLPkv60ht0UnG+O4IqS3KRIzu3NjfRwBg6YvropOs2dpac/P8CcUBoZq/qwpEUHGC2ObbP/jgzIEJIQiCIAiCIAiCIAiCIAiC4MD4E06pNlokUwBgAAAAAElFTkSuQmCC'),
  ('wakacje_tail_syreni', 'Syreni ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA4XRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0xLjUsLTEuNSwwLDMsMywzXSxbMTIsMCwtMSwtMSwzLDIsMiwzXSxbMjIsMCwtMC41LC0wLjUsNiwxLDEsMl0sWzI4LDAsLTMsLTAuNSw3LjUsMywwLDNdLFs0MCwwLDAsLTAuNSw3LjUsMywwLDNdXSwid2F2ZSI6WzgsMjAsMCwwLjksMF19XX0eGoBCAAACV0lEQVR42u3Sy0vUURTA8e/9PWbGHEeTpp8/E1pEUZEr04hMHHzhKxURRUgLW0T9Pa2iMMXCjNEExxykTKVFiQSRQbSUGUeL8jGa/nRuu9Aco9AWwf3sLucczrmHI9jG29YssxsrifSFECke7JoAkWCYlQePBEl4r7XK7KZKosERrPJCPjXf3JXnbWuRwu1i+W7Xrlj7lxmJhM3VNYShk9hw0FM8dFu5Sfu1f56RmmmScByc+CoALp+XzsOnk+b/CW37I6s6wPzrd9iNFVjlhcTGp7DrSvcstmsDRHqHsOtKmRseT5qT3VSFXV+WNJbYcDAOeRCGjqbraKbJ1urabwfeWFxiM76KJzMD05uK0HX2Y8cCYuFJ/HlniQ4+Z+7pKP6CXOZCY3sWRwdGyaoJEHnyDKvsEr9e06nBThkdHCUaDHOi5470Xm+V23N0t4v1r0u40n0Y3lTcGT4009yznxOPIxMJELD+bQnN0Nla+76vBRi+2x3yWEsts939oGkIw0B43CAEeroP4XaRdqtD5jRXM9sVBMPAri1hLjSGdByMjHS09DRM6whpN65KDIOc1it8KGoQH7t6fzZavte9q3ln5pm/Ot2Hx/MFB0ycHLgv5yen8eefQ0vxEHv1FutyHluLSyxMvccqOo9cW2dhegZ/QS5yc4vY0Av8RfmgCRZevsFffIH58ARWVTEIwfzIBCs9fQc+7L8gUpsbpN1QQbR/BDQNu76c6EAYhCCrupjY8DgIwdGSi8RCY8QfD/wXH1MURVEURVEURVEURVEURVEURVGUnX4AyiDA7c9XNWkAAAAASUVORK5CYII='),
  ('wakacje_tail_rekin', 'Ogon rekina', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA13RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMS41LDAsMywzLDNdLFsxMiwwLC0xLC0xLDMsMiwyLDNdLFsyMiwwLC0wLjUsLTAuNSw2LDEsMSwyXSxbMjgsMCwwLC00LDEsMCwzLDJdLFszMiwwLDAsLTMsNywwLDUsMl1dLCJ3YXZlIjpbNCwyMiwwLDAuOSwwXX1dfcuqkwcAAAHuSURBVHja7dQ7a1VBEMDx/z7OOdH4yFVjFG1Sq42djV9BBLUQUdQmggRSiDaptIlYiJJCEAVBC8VC/Cg2PgoFRYUQjNzce8/Zs7NjIUgCN5VwI7i/bmBmlp19GNY4demaWusIzYArF8/Q1DUTnQ7Hjx01DHHi3Kw653HeY4zh+cMFMyzHFyUvH98Z2mOz2bVBaGp2T+7HGEvT1Bw6fISVlR8bFntfAJBSQpMOzSnKihga/lV+beCc59uXj6gmxse38f7dW8qy2rBYJFKUFRIjYtYP4OT5OTXGENtAtWUrpy9f1zbUTB2YpiwrRCLGGIqyot/rYozFe8/irasjvSnm7My8ikSscyRJ+MITQ0ABTQnV3xuzzuKLEoDYBlCwzqGqOOdRFBRSEpIILx7dHrqRmRt3NcaWJIIC3vs/fZMIDxbmRjoAP+ivsu/gNEvfP5NEGN++l173J0VRsaOzh+7KMgATu6ZYXvqKxBYUYgyICMYYjLEUZYmmhIigmjZcsN/vgkIbGkDZ2Zlk0OtiraOoxkb/BJJEPn14Q1GO0YaGGFvapiY0NYP+KqoJYy2DfheM4fWzxb86oSf35tfVX5i9qSJCWXnaph79AF49vb+pv7MxFhBiDIRNGECWZVmWZVmWZVmWZVmWZVmWZdl/4xezutevQuu0bgAAAABJRU5ErkJggg=='),
  ('wakacje_tail_malpka', 'Ogon małpki', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABz3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuNzg2LDEuNDExLDEsMSwyXSxbMTIsMCwtMC41LC0xLjM0NywyLjczOCwxLDEsMl0sWzE4LDAsLTAuNSwtMi4xNiwzLjkyNiwxLDEsMl0sWzI0LDAsLTAuNSwtMy4xOTMsNC45MjksMSwxLDJdLFszMCwwLC0wLjUsLTQuNDA1LDUuNzA3LDEsMSwyXSxbMzYsMCwtMC41LC01LjUsOS4wLDEsMSwxXSxbNDAsMCwtMC41LC00LjE5OSw4LjI0NiwxLDEsMV0sWzQ0LDAsLTAuNSwtNC4yMDUsNi43NDMsMSwxLDFdLFs0OCwwLC0wLjUsLTUuNTEzLDYuMCwxLDEsMV0sWzUyLDAsLTAuNSwtNi44MDcsNi43NjUsMSwxLDFdLFs1NiwwLC0wLjUsLTYuNzg4LDguMjY4LDEsMSwxXV0sIndhdmUiOls2LDE4LDAsMC44LDBdfV1955G5nwAAAR5JREFUeNrt0VtSwjAUxvF/2oLMpKuhBfbFTRB1BY47091wkySfD9EBbN98Pb+n5pycS6bwYzet9dh68cduWmvVdOObSX980XjNx934y6zWdlJ34svGd+ZuJve7rNv7nqvG63l67bUYe+1uzk/T+1mb1mvZsytA9ftxDML1XDhHURXduAMGZbdiVDpOoTvrcBHO9fdxN4lF45UkYoLXWS0BIcGwgu0knyVxjGLdekkQBYXL+ZDyOxI5HxOUhSNGMR97vX/u77Zw69bLAZcEpYOH0nEIwg8cMeXGQXCJYlTlWgExCQEF8JVgVDkKB+eQ711r82MEDEsHgigRElRFnheU+5yiePvY9/0HY4wxxhhjjDHGGGOMMcYYY4wx//ENFz+NHUKdLFQAAAAASUVORK5CYII='),
  ('wakacje_back_deska', 'Deska surfingowa', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABInRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDE1XSwiYm94ZXMiOltbMCwwLC0yLC02LDIuNSw0LDE0LDFdLFsxMCwwLC0xLC03LDIuNSwyLDEsMV1dfSx7ImJvbmUiOiJib2R5IiwicGl2b3QiOlswLDAsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMTYsMCwyLjAsLTAuMywtMi40LDEsMSw1XSxbMjgsMCwyLjAsMC41LC0yLjQ1LDEsNiwwXSxbMzAsMCwtMy4wLC0wLjMsLTIuNCwxLDEsNV0sWzQyLDAsLTMuMCwwLjUsLTIuNDUsMSw2LDBdXX1dfRhvn8AAAALaSURBVHja7ZZLix1FFIC/U9Wv+5gZB7J3YcKEzEohkUwigisxGHHhLC5CcOfSv+FG3LoRFB8IhghRXLgyDgYRBCFxmEREQYSBzDjJ3Ed31+O4aFEht8VosvDS37IOdarqO6e7SgC2Rqv69KOX0brky+83EYSN9cvo5IAvfniRx97aF4Brn53RNDWUVaSqI6eevSrMof/ESBHD9Mo7d8WH515RgPEnr98V658dKSjTrffnzpM05/CjV+eu+W8xw9e+0mEmUAyQwQpHeoYzp67w7Y3zSG+JJx//nB9fPqJff3xajRFqF1FVrBW++XRD52bVv1lRAxgzP+RrNIaWnVq0mnC/SYie4sI6ZvdhpBiwd2IN3S5JXlrH7p5E8pzZ8eOcfGrrn5vXACHODUmSoa6eP08EtMWer8FmD0BA8M3axQCMJQSFeoZzCt6hriYdmntKqgqonx+LEVqqLEkKMbZLVXPfBRiMZVYGcBUEjwiQ9fAhgk3AmGbsXogBpKXNXQlJ1m7OJi3nD+1y/msHFLlBb42R4UP0CguqTGdNpdRVHNx2rQn6Z0eKMairkL9sXmOgt7GpIgaNHhAkyUBBqwm9jU0FQUT+iCMGgqd3+gWVNIfg0eARa3/vgAchoBgwKyPSX0Zv7xFXmk9gOLDowRTEsDRMWhNMt94T/scYHf9KcXEHNCJLq5RvfwfGcvjmdfAOfM3uG9dYVAw2Yf/cUeKdPbQcMzl/DC3H6OYaGAsxsHzhxAILAFaXU8RYqCtWV1JwVXMb2ASMxQddWAEJqhxOfPNnTrLm4Ko4p+j0DpJmBL/IAkIgz5orS8f73KKGYthUPTgoBgvdAYboKasIvkbyPkVuAf3zQeYdRW4WV4DWJXx4A4xBJwfUH+w0D6JLNyFGtJowe3d7cQWIGOrnjuK3rxJ+uo4+fww00hutEX+5Sfx5h8kzj9DR0dHR0dHR0dHR0dHR0dHRsSD8BgICV9YqQj7PAAAAAElFTkSuQmCC'),
  ('wakacje_back_kolo', 'Koło ratunkowe', 'back', 1000, 'data:image/png;base64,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'),
  ('wakacje_back_ananas', 'Plecak-ananas', 'back', 1000, 'data:image/png;base64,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'),
  ('urodzinymib_pet_gwiazdka', 'Gwiazdka MiB', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAB6XRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMS41LC0xLDMsMywyXSxbMTAsMCwtMC41LC0zLjUsLTEsMSwyLDJdLFsxNiwwLC0wLjUsMS41LC0xLDEsMiwyXSxbMjIsMCwtMy41LC0wLjUsLTEsMiwxLDJdLFszMCwwLDEuNSwtMC41LC0xLDIsMSwyXV0sInNwaW4iOjQwLCJ3YXZlIjpbNiwwLDAsMC42LDBdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTUsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMzgsMCwtMS41LC0xLjUsLTEuMDUsMywyLDBdXSwic3BpbiI6NDAsIndhdmUiOls2LDAsMCwwLjYsMF0sInN0YXRlIjoiYXdha2UifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTUsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDQsMCwtMS41LC0xLjUsLTEuMDUsMywxLDBdXSwid2F2ZSI6WzYsMCwwLDAuNiwwXSwic3RhdGUiOiJzbGVlcCJ9XX2FPHCXAAACCklEQVR42u3Ry0tVURTH8e/a+3jv9Z7UbJAS9BhHVOgkicRBg2pQ0LT/oEbRC4kSnIhSQTQILKJ/oAYNgnCWWGDQA3tANLKCyC6m957HPfecsxqY0kUHZRAE+zNae+0H/NYWfrp96ZU20jqebSGq13g9AaCMv+wXfnFzcFrzPOPUaF9Tf/zicw3iRU5fHWjqXz/7WK31yPOcum7g3JW9Tfs3zk+piODZFoK0lTNjuwRAVVVERFUVYLnu3z7E5Oyw7N86qLlmPP00Jge2XdbJ2eGmd3+Xt1wkaUzSiMnylDcTBiseImbVBWMsc9X6qn5YrxKmxTXPqypx7hPXq6v2i4UyYbRAoh2g+UpfRKT67qCKiAB8fjawUgNMfRxZqdcbHkDuDM3ozEOPnqOWFw8URek95vHk/jx7DhvePiqR5hF9xzv48j1kS2cbtWiBOPMpexF+azuVIKdkaogYGmyk7IUE0QJhWqJoAubDjM3trXxdjOjq8KnUGmzyLXPVGL+lQZgW6WovUwkySjYgzspcuNa77lB/NICTPdOa5nUaWUi3v5tK/IFcU0ARLJ2lHXyL3tO9L8WIxRiLiMEYixFLliUkjYhiwcfzCiRJRJLGjNw68k8C/PUATuy8pwWvbWmlOUkWYM3SrxuxCAZritydOfRfBHIcx3Ecx3Ecx3Ecx3Ecx3Ecx3EcZ00/AIBr2XWoavM0AAAAAElFTkSuQmCC'),
  ('urodzinymib_pet_tort', 'Tort-stworek', 'pet', 1500, 'data:image/png;base64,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'),
  ('urodzinymib_pet_krysztal', 'Ametystowy kryształek', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACRXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNiwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMiwtMS41LDMsNCwzXSxbMTIsMCwtMSwtNCwtMSwyLDIsMl0sWzIwLDAsLTAuNSwtNSwtMC41LDEsMSwxXSxbMjQsMCwtMSwyLC0xLDIsMSwyXV0sInNwaW4iOjYwLCJ3YXZlIjpbMCwwLDgsMC41LDBdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6Wy0zLC04LDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzMyLDAsLTAuNSwtMC41LC0wLjUsMSwxLDFdXSwid2F2ZSI6WzAsMTgwLDAsMC40LDAuMF0sInN0YXRlIjoiYXdha2UifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzIuNSwtNiwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1szNiwwLC0wLjUsLTAuNSwtMC41LDEsMSwxXV0sIndhdmUiOlswLDE4MCwwLDAuNiwwLjNdLCJzdGF0ZSI6ImF3YWtlIn0seyJib25lIjoicGV0IiwicGl2b3QiOlstMiwtNCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s0MCwwLC0wLjUsLTAuNSwtMC41LDEsMSwxXV0sIndhdmUiOlswLDE4MCwwLDAuOCwwLjZdLCJzdGF0ZSI6ImF3YWtlIn1dfRgP8dwAAAJJSURBVHja7dHPS1RRFMDx7/sxb8YZR8dECpPSRASpFrVv1aJFBeGmIGjVH9Bf0DpoFQRF2ygKSoLIBKWwRUiUUNmkk78nZ5wfvjFnfPPjvXfa1OCPICIhjPvZXM6593DvPUdjg+yiyIOrIAK9/XFG7ng4VZsbgyc0thh+9lnGR8ocOxnm/UuXK9f66mce3X8tAcvibP/xeu5C1xPxxcXQLADuzZ6p78U/zYnnehw+2q0BJKaSErSCHOhs0wCSC3nRdYP2jti2d/wtfWPg+dC9FzQNqrUKexo7CQWafllYc2uUqyVAKDmFev7pwLhEo82EGyIMPByTn3lfXEy9ARAEr34+MZkUK2ARi8VYStoyO52WSDhCoWAzGZ+X+MScFAo2xdIa04kl2ekGmBuDSgXmc1DzfKxAkGT+LabRsKlgZHBKPo4KoaBBayxKKGTQGmtgdHhW3gwVOX3uyKYpXTz0XEQ8dC0AQFUcdM3kfOeAGHqQnt6OHZ/qHzVg7FVKHl/PEjSjJL5MMpf10DUDEZ/m8H5qnsOLoYQM3xZMPUgyGWet1EQqVSazorOwCF8zVdqyjeRXV7ddcHfm1D/94G8bUCoVaYkcJF2YIBDYR3tLFwu5d9RcndZoH+nCBE7ZIRbuIWV/4NLlLR+6+WO9xa5kOk4J33fRdRPbzmEXLdYrNuvrIdYrK7heBQ0LX1wqbpH/jZlfybCQT2PoAZyyQebbFJ5fRdfDLK/G0dBYzuSYWU5imREURVEURVEURVEURVEURVEURVGUXeo794z/Pz9v8zkAAAAASUVORK5CYII='),
  ('urodzinymib_tail_konfetti', 'Ogon z konfetti', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABO3RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTUzLDEuMzY3LDEsMSwyXSxbMTIsMCwtMC41LC0xLjgxMywyLjUyMiwxLDEsMl0sWzE4LDAsLTAuNSwtMi45OTMsMy4zNDgsMSwxLDJdLFsyNCwwLC0wLjUsLTQuMzcyLDMuNzYxLDEsMSwyXSxbMzAsMCwtMC41LC01LjgxMiwzLjcxOSwxLDEsMl0sWzM2LDAsLTAuNSwtNy4xNjUsMy4yMjYsMSwxLDJdXSwid2F2ZSI6WzYsMTgsMCwwLjgsMF19XX2A2AIFAAABBUlEQVR42u3PS04CQRCA4b+q2wYWxHgQYPQA3gUfoF7JkxBNjM9Ed15EExIUJtNdbmTjzMrorr5V50/1C77Nq0e7OHgxfpiOFnY0vmr14/G1zaq7Vj/ff7az6qnznJPJTaufTm5tVt23+rx66HzPX4vbRVPWZKvbA9onaGr1FIaIaKurBDZl1epBewjd80FS570fzdt//x+ZjhYmoqhEBGVHBxQyudQYBZVIkMQmL+nHXXKpEQkogc/mne3eXhiSraHOS4IksjVETTSlRkQJREQUA6IkDCPbBiESNVGsYZ2XYMYg7lGXFcUyKooQuXw9FJxzzjnnnHPOOeecc84555xzzv3OF/tmYNTdNX0hAAAAAElFTkSuQmCC'),
  ('urodzinymib_tail_ametyst', 'Ametystowy ogon', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAyHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMjAsMCwwXSwiYm94ZXMiOltbMCwwLC0xLC0xLDAsMiwyLDJdLFs4LDAsLTEsLTEuNSwyLjUsMiwzLDJdLFsxNiwwLC0wLjUsLTIuNSw0LjUsMSwzLDJdLFsyMiwwLC0wLjUsLTQsNiwxLDIsMV1dLCJ3YXZlIjpbNiwxOCwwLDAuOCwwXX1dfRpIPXcAAAGSSURBVHja7dI9axVBFMbx/87u7G5uDJpIxG9gZaMWWggKt9BCC2OhjbWFrVqJ30As8jkEIWiSQkNATBVfQBFfQC66kovufd/Z3ezO2KjkolhvcX7VYc4pzjwcj19uXnjhPM/HlD18FXL/0SmPPVYebLuXGzlHT2vePfe4fe/EVP/xw9dOhxHt80f+vD9Zfe/6/ZRLV05OzTaJ+l2UdQY4fBXiq+Cfw9bVxHELa+1fvSDQ7P3lxvpH55xjcfEwz552XFMDCG5dfOXCYBbrdvFVhPZjyirj7uXPrqoLzt2IeLupmZ+vmWvFLCwcZCb2WV954z5stTjW1qwtW6wdAXBn6ZNrX/dIvnXQOkQpxXg8orEBZEXK0CRofwalNFmRAjAwCVGwjzw/RDf9wk43oLYtviYditKjqjTjrMdOtyIrI4piFx1GDE1Knh/g6rUzjT37qQCW187+d9HjS6vO8+awdU1vkGBMzGCU8f1HwMQorJ2lN+lgzH6Gwz5VrTBmghBCCCGEEEIIIYQQQgghhBCiUX4Clcmg0RXQBCsAAAAASUVORK5CYII='),
  ('urodzinymib_tail_balony', 'Ogon z balonów MiB', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAB33RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTYwLDAsMF0sImJveGVzIjpbWzAsMCwtMC41LC0wLjUsMCwxLDEsNl1dLCJ3YXZlIjpbOCwxNCwwLDAuNywwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbLTEuNSwxMC41LDIuMjVdLCJyb3QiOlstNjAsLTIwLDBdLCJib3hlcyI6W1sxNCwwLC0xLjUsLTEuNSw2LDMsMywzXV0sIndhdmUiOlsxMCwxMCwwLDAuOCwwLjBdfSx7ImJvbmUiOiJib2R5IiwicGl2b3QiOlsxLDEwLjUsMi4yNV0sInJvdCI6Wy01MiwwLDBdLCJib3hlcyI6W1syNiwwLC0xLjUsLTEuNSw3LDMsMywzXV0sIndhdmUiOlsxMCwxMCwwLDEuMCwwLjNdfSx7ImJvbmUiOiJib2R5IiwicGl2b3QiOlswLDEwLjUsMi4yNV0sInJvdCI6Wy00NCwyMCwwXSwiYm94ZXMiOltbMzgsMCwtMS41LC0xLjUsOCwzLDMsM11dLCJ3YXZlIjpbMTAsMTAsMCwxLjIsMC42XX1dfbFgkLoAAALgSURBVHja7dTNb1VFGMfx78ycc8/tPff2jWIaiqndFEMXJqghJGrwLTHx5Q8w/hG61IS1GxfsMMYFKxUSJRpBJEGIgoV6qza9CF1gAVF6S6hyX845d86ZGTcue1JCujGZz3Z+z7w8eTKCEie/OeMqlQovv3hQsIUj7y44ISRKKow1NE/2kELx0a/Pblr7xdGW66ddhqIaSdbjj2sCIRXvHd6/af7iB8fdSNwgyVKMtailuyRFxsFP3tnybluRZQvWGAaDwQNtkhcDZnbNUdiCn0+l7Kw9jhJRad46w97ZfSgVsL7aYGpyL8YUpfnhWp256T1kuUYv3ubJyVkCqdgOpQ0YG99BHMcPtEkYRNxqr6CkAhzt/jLWlT8ozzVXrjUpTEGadbizvoJSQWm+k/S4dHWRQCkalRrNtRUKa7alAaWnOmtJkqS08LP3b7rzx/9CohipT7BwIkMIxVOvCZZOxSgR8vGhJdf8OkGJkJfeHqJ9fYRu/x7DjZjVlqAnFE/sr/L7skVIxeljN9yNK4p++g9v7FnHLfyJFBI5vpPk4ipSSIZfmKP9XYvRqM7No9+7fP4WSkhmPnxTbOsE9JM+1Wq1tPDcsdsMV3aRmQ4XPr/HaHWanm4z/+U6Y9UZuvoOl77aYCx6jIHp0vppg4nRKQqj+WW+zY7RR+ln9/ltscvE+DTWGpYubxBFMYXJWTvXYnfjETbSLnfPX2WqPoE2OWtnl9k3OUtHJ1z/tsn08CTt/t8PPQGlXbvw42VnreW5Zw5smnlr7oQLVUxhM0JZY1B0qKg6DvPf+AucMygZYZxm9wFFtVJHFxlRWCMvMqJKjM5TlFQUJsfagqHqCFJInl77gVAFOAe5LRiYnDiMSHJNHFYZGM1QEHF/0KdRqfH8pw/3IYrTZ846HAgpiKIIpRRCCLTWSCkxhSEIA9I0JVAKYy1aa15/9RWB53me53me53me53me53me53me9//xLzlWO6Bj3c5pAAAAAElFTkSuQmCC'),
  ('urodzinymib_back_prezent', 'Prezent z kokardą', 'back', 1000, 'data:image/png;base64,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'),
  ('urodzinymib_back_tort', 'Plecak-tort', 'back', 1000, 'data:image/png;base64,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'),
  ('urodzinymib_back_rocznica', 'Plecak „1 rok MiB”', 'back', 1000, 'data:image/png;base64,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'),
  ('halloween_pet_nietoperz', 'Nietoperz', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACJXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNiwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTEuNSwtMiwtMS41LDMsMywzXSxbMTIsMCwtMS41LC0zLC0xLDEsMSwxXSxbMTYsMCwwLjUsLTMsLTEsMSwxLDFdXSwid2F2ZSI6WzAsMTAsOCwwLjksMF0sInNpdCI6WzAsMCwwLDFdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTYsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMjAsMCwtMS41LC0xLC0xLjU1LDMsMSwwXV0sIndhdmUiOlswLDEwLDgsMC45LDBdLCJzdGF0ZSI6ImF3YWtlIn0seyJib25lIjoicGV0IiwicGl2b3QiOlsxLjUsLTYsMF0sInJvdCI6WzAsMCwtMTVdLCJib3hlcyI6W1syNiwwLDAsMCwtMS41LDUsMCwzXV0sIndhdmUiOlswLDAsNDUsNCwwXSwic2l0IjpbMCwwLDI1LDBdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6Wy0xLjUsLTYsMF0sInJvdCI6WzAsMCwxNV0sImJveGVzIjpbWzQyLDAsLTUsMCwtMS41LDUsMCwzXV0sIndhdmUiOlswLDAsLTQ1LDQsMF0sInNpdCI6WzAsMCwtMjUsMF19XX20C9I4AAABdUlEQVR42u3SzW7TQBDA8f/sJk0ot8ZJQLLTNG/SSn3/RwDRHvioOIBI/LUzHGwHkoKSAwdA85Plldfemd3xwE8W2ZUts5kt57ODkSPLefdueH41n9kiuzKAL/f3BvDh7s4eb28N4Gs/N9hcrwzgZlUYwLrIbZhbF3k35vmzvIPjbzbXKxvmhjibPvYpclyAi/GYtm0BIcZA07Z8fPosPw6bmZoiCIb1QYTuEt5/epJTSddFbi+mUwBUjaZtSCnx8vISkS7it+2Wtw+Pv4x1sypsOpl0uUXY7naAMJ1cEEIgqVLXNW/ePZzcy+iwGkLTtAAYCul5Ec854DnKqkIQ1AwRiDFSVhVmXc4Qwu//mgi7skQQJAhmEAJUdX3W+oNYrxdZv8b2i+zw1m2yb5Y/VYC/RVAzxuMRZpCSEkJAVUmaiDEy9ECMYd/y/5ORJmWXKkLofmxdN/suKKu6bzmoVRERnHPOOeecc84555xzzjnnnPs3fQfz+6SqooRWsAAAAABJRU5ErkJggg=='),
  ('halloween_pet_dyniek', 'Dyniek', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACdHRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtMS41LDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzAsMCwtMi41LC00LC0yLjUsNSw0LDVdLFsyMCwwLC0wLjUsLTUsLTAuNSwxLDEsMV0sWzI0LDAsMC41LC01LjUsLTAuNSwyLDEsMF1dLCJ3YXZlIjpbMCwwLDUsMC44LDBdLCJzaXQiOlstMjAsMCwwLDFdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTEuNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1syOCwwLC0yLC0zLC0yLjU1LDQsMywwXV0sIndhdmUiOlswLDAsNSwwLjgsMF0sInN0YXRlIjoiYXdha2UifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTEuNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1szNiwwLC0yLC0zLC0yLjU1LDQsMSwwXV0sIndhdmUiOlswLDAsNSwwLjgsMF0sInN0YXRlIjoic2xlZXAifSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6Wy0xLjAsLTEsMC41XSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1s0NCwwLC0wLjUsMCwtMC41LDEsMSwxXV0sInN0ZXAiOjMwfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzEuMCwtMSwwLjVdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzQ4LDAsLTAuNSwwLC0wLjUsMSwxLDFdXSwic3RlcCI6LTMwfV19rCWqdQAAAnJJREFUeNrt1c1vDVEYx/Hvc2buy7TVlrakLEhEUVVJWwssaK1ERNhJ2PqvbCSWSEhsSBsLNFFVRMVrNFIpSm9f3Hs7c+Y8FoNEXK3Qhcr57M45eWae88uZOUINw2fWaRSCUzCAiJA6xWo25xRyBvrOf5Ja9XtPNikCdy/OytkLa9RZsLFiAuHcqX4kuiIAOn1USRXZcC0bTx7Rge5Bhj4uCsDh1oIKcGM6Gw+0FnRwelF6jjUqAqNX5gSg93ijihFGLs/W7GcpNQvunF6nXa0BCqQOxj9amouGzraQOFHygXB7MubAhZmf6r81Z4Js6U+aWkrfiSZVByb42r2CTZRcXrCJfg/ld4U1Jw0UQ8Ep5COhYV4oVR1xolRTpZwoTms/cPTq8g1M3DmobS156jquC8DbkX7N54TWPYPL1q50oL8MQATyRkgT5XOsNBcM1kFDTjCBsLZo/vilm/fd/GETG/uGVnRTfx3AooXRKYsjO2KQBfLog6UQQCEUqlb5H8il/fW6bXuRsfEK+7ojxh5XKVulpyvi+dMqvd0Rt+6XSRUO9dRxe6zMzh0RD8crhAb6dtcx/KBMV2eR188WOX7rs6ymAEwlVbY0GTobA7a2hJSt4oBd60Oac0J7vSFVqKbQ3mDYFBm62kMCyW6D9npDx5qA7vU5ZpLVdyrCRLMf3ruqY67iWLBK3gjvFxyhZJ9DOYUogIU4uwptrMQOrMJ8rJQSxTmlkq7CAEqxMjgR82LBoZMJClSd8rKUcm8mpfI2JnVKWWFkyvJq3mHfJJSSLIzR9wlPZlMKkwmVFM/zPM/zPM/zPM/zPM/zPM/z/l1fAEoEHfyCTdBnAAAAAElFTkSuQmCC'),
  ('halloween_pet_duszek', 'Duszek', 'pet', 1500, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACSnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6InBldCIsInBpdm90IjpbMCwtNSwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTIsLTMsLTIsNCw1LDRdXSwid2F2ZSI6WzAsMTAsNiwwLjYsMF0sInNpdCI6WzAsMCwwLDFdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6WzAsLTUsMF0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbMTYsMCwtMS41LC0yLC0yLjA1LDMsMiwwXV0sIndhdmUiOlswLDEwLDYsMC42LDBdLCJzdGF0ZSI6ImF3YWtlIn0seyJib25lIjoicGV0IiwicGl2b3QiOlswLC01LDBdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzIyLDAsLTEuNSwtMiwtMi4wNSwzLDEsMF1dLCJ3YXZlIjpbMCwxMCw2LDAuNiwwXSwic3RhdGUiOiJzbGVlcCJ9LHsiYm9uZSI6InBldCIsInBpdm90IjpbMiwtNiwwXSwicm90IjpbMCwwLC00MF0sImJveGVzIjpbWzI4LDAsMCwtMC41LC0wLjUsMiwxLDFdXSwid2F2ZSI6WzAsMCwxNSwxLDBdfSx7ImJvbmUiOiJwZXQiLCJwaXZvdCI6Wy0yLC02LDBdLCJyb3QiOlswLDAsNDBdLCJib3hlcyI6W1szNCwwLC0yLC0wLjUsLTAuNSwyLDEsMV1dLCJ3YXZlIjpbMCwwLC0xNSwxLDBdfV19o2UDfwAAAlZJREFUeNrt01tPE0EYxvH/DLs90ZZ22yABQkRDDHKSY0ANAWLitTd+RRPjFzAaNQQFgUBKE26NhlKBbltaoNvd7Y43xhAg3hguauZ3NZnMIe/zzgiu2NreUa2gRf3CJ5vuREqJ4zRxPMim44wMPxCX12cyGWXbtshkMkopRblcFpZlqftTz9l6/0pMLr5QQnaw8+mNmFl5qbY/vBbrG5vK9Vwi4QjhSJhH42MCYDeXVwIQUtJsOszNTAtu2bUL1r6sq8GhUXqzcXZzeQzDIJG+Q7cVJ5/fY35u9tqeVCqlqtWquDq+yW5uT0kpcV0Pp9EgbVmgFJVqhXTaIggCzs7OkFISMk2mJiduNQTj6oRdPWc2FQPg4vwcV3UwNjJM02sRBMGNh1wu+G/FA0xOjN96V/8pgExXJ/v7+4RCJmYohAlsbu8Qi0aJRqP8b8SPg4KqVKpU6w2yqThBEJBIJikeV4hHDaQUmKZJ7cInETWQUgJwUDxhcKCXuwP9op0DkKenNZJWD4sL0wC4nksq28f89Cie5xEOR+jpv8f4wyHq9Tqe65LK9rL0ZBbPc9v+BcjDI5tUPESj6dFwGhweVWg1a1RO6787XaJDudRqNSKRCIWjMulEiAAoFottH4DRFY8Qi8VwHIcgUPT1WJimie/7lMs2hmHgui6e53FyfIwIWpRKNr7v//kObf0Cvn0vEDY7xOrnr8zNTInCT5tkPCbevvvIs5VlYVfOSXclxOraBstLi6JUrtPTnRWb2zmePl4QaJqmaZqmaZqmaZqmaZqmaZrWLn4BpSzzwvp4bb8AAAAASUVORK5CYII='),
  ('halloween_tail_kosci', 'Ogon z kości', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABYXRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsMC4wLDAsMSwxLDJdLFs2LDAsLTEsLTAuNSwxLjUsMiwyLDFdLFsxMiwwLC0wLjUsLTAuOCwyLDEsMSwyXSxbMTgsMCwtMSwtMS4zLDMuNSwyLDIsMV0sWzI0LDAsLTAuNSwtMS42LDQsMSwxLDJdLFszMCwwLC0xLC0yLjEsNS41LDIsMiwxXSxbMzYsMCwtMC41LC0yLjQsNiwxLDEsMl0sWzQyLDAsLTEsLTIuOSw3LjUsMiwyLDFdLFs0OCwwLC0wLjUsLTMuMiw4LDEsMSwyXSxbNTQsMCwtMSwtMy43LDkuNSwyLDIsMV1dLCJ3YXZlIjpbNiwxOCwwLDAuOCwwXX1dfaDBzN0AAAH7SURBVHja7dJPTxNBGAbwZ2e2O92d0lLaGvWoNnrDQPSACd/AKAqxGr+f8U9MDNRqRdboQSIhcBaE+AWwFJttfGf39QJD0IN38/5Ok/d5ZvJmswGObW9v8XB4hPn5+eBk9vzpE7bWIssyhGGIOwv3fba+/pmjKMLMzKyfdZdfsVYKDMAR4fbdez5L05SNiTA3d8vPXr54xlppMDOcc1h80PHZxsYXjqII09PXz+wTl2P8HI1goggLi0v/3GecjZHYBIeHh+g8euyzE8oflEKSxD5IV/tcn6wjdw6tZhONqSm86a7wSR4EAUajke/3VpY51CG0DlE2BnEc49OHNT59P0Acn77/MX3P51otVGtVGGMwMVHBu7c939c6RJZlvt/vveb6ZB1aa1y8cB6tVhNrq33fZ2YMh0dn9uGCUa1VoZVCs9FAr7vMf36AIE1TTpIYzuXQWsEYA2bG1uYmKhWLIi+QFzmIHIoix+yNm1BKYTAYIM9z3/++vwdHDi534IJhKxZ5XuByuw0igrUWSikopTEY/MDe7g6IHKy1CACQIxARLl1po1arIcvGUEqB6BesrWBv5yvIEUIdIhtnIHJIkhjtq9dQLpdRFAUODg6O72bY/7YLRw5hKYQxBkSEUljCUufhX3+BEEIIIYQQQgghhBBCCCGEEEL8934DdbPcTK81snsAAAAASUVORK5CYII='),
  ('halloween_tail_wilkolak', 'Ogon wilkołaka', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA8nRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbLTI1LDAsMF0sImJveGVzIjpbWzAsMCwtMS41LC0xLjUsMC4wLDMsMywzXSxbMTIsMCwtMi4wLC0yLjksMi42LDQsNCwzXSxbMjYsMCwtMi4wLC0zLjgsNS4yLDQsNCwzXSxbNDAsMCwtMS41LC00LjIsNy44LDMsMywzXSxbNTIsMCwtMS4wLC00LjYsMTAuNCwyLDIsM11dLCJ3YXZlIjpbNCwyMCwwLDAuNywwXX1dfXknQWQAAAPrSURBVHja7dM/j+NEGMfxr8d2Nvs3iRMnu7fZ5O72OK6jpKJAHBwStBRQ0CBEAxIIIYE4CgreAQ0VICSQeAVIIF3Bu0Dibm/jTeyNnTjJxk5izwzFgjiJLNL1/nQjPb+ZZ+x5DJ5w98UXdPf6dfqeh1SKTqfLyckjfnvwu8EaH3z0uQ5HYw72W/T7Pk23jn8+xK3XGE8u+PG7r9fm3nn7Ta2VRkqJZVmYpslytcIUAtu2+ebbH9bmXrv3ko6nU7a3tlBKkeU5m+Uyv/z6YG39V19+oQHsv8/4+NP7/6kTTy5KpRL+oI8QAiEE3lkPYazdG4BoFLO7VyVJM1otl2AYUqs1wCzTcKpX5tCw32qy32qitWa1WtFpH7LfarJYLK6MZXlO96iNEJdtu3UHIa7u7+DgAKU0lWqNLMvX1lhPLhynTuAPsGyLw8M2Xu8U438OMISgZGqGUYhl2RiGoFwSDIIBSqkrc26rRRiGDMMIwzA4vnWMH5wznc3Ic3ll7trhIV6vR5ZldLpdAt9nsbz6gwV+gGWapEmCaYr1d3j91bu6fdShd/oY0zJptQ7w/T7oy0ajcAhAo9FkMDjjuefv4Z31OWg1sW2bR49P6XbaeGcD3IbDOJ5R3du+fCHjKU3XYRiOsJcBm5tltNZkWc7GRok0TbFtG6U0pimQ+eVI5DLHNE0MQ3ByekqSpuzt7pLLnIuLOVtbW9iWxXQ2Y2d7G2EK4nhCtVLhlbsvI5Vi4A+43u0yn8/Z3dlBKoUfBFQrVTY3y7z3/ocGgFhlGf2zHlJKkiSl3/eQuSSXEs/rkSQpi8WSIBiglebPhw9puPv0/YBT74y62yKezi/nPxiyubWNHwzp++dUaw6ZFFT3drBtG6dWQ0qF1prNcpm64yClIssyKnt7SKW4SBKaboNGvY6UEqkkbqPOPEnIspym27jsNU3Zb7rkUpKtMtqH15gnCcliQRzHzGYXROOYxWLJPF0QRSOm0xm5lPR63r8jUKs5RFGIlJL20RFez0MpxWG7TeAPEELwT41SCiUlLdfh5NEfbJTKOJUdRvGMnneG1ppO+xrR0CfLc6p7O5yHIybxiOZOmcl0yjCMOL51jFwtiSdT4smUducIKSVhNOLOnWeZJylRNGI8mdBwm3i9Huliwc2bxwT+gIv5nBvXbxBGIZPplNvP3MbzPLJsxSef3b96ZteNAE/pjbfe1UprstUSwzAAA8MwUEphWiaWZbNcpJRKG2AY5Hl2+cdlTHO/xSiKUEpRdRxmkwlKKYQQ1BsN4tEIgN1KhXg8RhiC73/6+al7LBQKhUKhUCgUCoVCoVAoFAqFQqFQKKzxF+K2+mei2JD+AAAAAElFTkSuQmCC'),
  ('halloween_tail_mumia', 'Ogon mumii', 'tail', 800, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAABgnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMTAuNSwyLjI1XSwicm90IjpbMTAsMCwwXSwiYm94ZXMiOltbMCwwLC0wLjUsLTAuNSwwLDEsMSwyXSxbNiwwLC0wLjUsLTAuOTUzLDEuMzY3LDEsMSwyXSxbMTIsMCwtMC41LC0xLjgxMywyLjUyMiwxLDEsMl0sWzE4LDAsLTAuNSwtMi45OTMsMy4zNDgsMSwxLDJdLFsyNCwwLC0wLjUsLTQuMzcyLDMuNzYxLDEsMSwyXSxbMzAsMCwtMC41LC01LjgxMiwzLjcxOSwxLDEsMl1dLCJ3YXZlIjpbNiwxOCwwLDAuOCwwXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMCwxMC41LDZdLCJyb3QiOls2MCwwLDBdLCJib3hlcyI6W1szNiwwLDAsMCwwLDAsNCwxXV0sIndhdmUiOlsyNSwwLDEwLDEuMiwwXX1dfTooKkIAAAFGSURBVHja7dNLSwJRGMbxZ+RsZjF+hCAiSCxLLMMuGEbfqvJ+KYv6LIpUEF5GxxwZE1z0IaJFzYCLGfFtY4s6LkOC3t/q8OfwLA4cYCafOqOLfJrwQ7mQoatiTurXpTzlkqdSL2VTVEifz9nJ0s1lUeq35dLcnUURX4fDowRc15MuRKJ78DxX6hvhCDxX7luRHWh+P5DMfOuB9U1omibv78ZmOzkAwPvbK9mOg6XlFWUhD1AuZCkU3sag34OiKKhVKzQaDqCqKlYDQXTbTQgh0NF1MtoNTLwJ4scnMFoN+HwKHu7v6GU0hOdNEI3twzK7EEKgVq3Q0OpDVVWsBUN4tkz4FAUdvUWG3gQR4SCegN54hBACzXqdLNPAh23DcRz8W+aTQYN+jxb+Bf6K6XQKezwGY4wxxhhjjDHGGGOMMcYYY+xXfQIz8IgI0JcMWQAAAABJRU5ErkJggg=='),
  ('halloween_back_dynia', 'Plecak-dynia', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA6XRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMsMywyLjI1LDYsNiw1XSxbMjIsMCwtMC41LDIsNC41LDEsMSwxXSxbMjYsMCwyLjAsLTAuMywtMi40LDEsMSw1XSxbMzgsMCwyLjAsMC41LC0yLjQ1LDEsNiwwXSxbNDAsMCwtMy4wLC0wLjMsLTIuNCwxLDEsNV0sWzUyLDAsLTMuMCwwLjUsLTIuNDUsMSw2LDBdXX1dfZjAN1MAAAMcSURBVHja7Za9bxxFGMZ/78zel21iJw5CCEEDKKBY2IoRRHQREh0FEi09HQ3/AFKqhJ4/gJpQUJEqUhDE+GKMEBYohoIPKTjGZ9/5bu9mZ+al2CORuD1jSBNL8yvn3Xd25plnnl2hgrV3zmhUqBkICpkBF6BpIbOCKgRVhh6MwKsf70nVPK+8Pa+qsP7JQXV9oa4AX++7ifrrZxtqBa7fG03ULp6uqwJrncm+Nx5vqACfV/RVkVUNtjLh+dMWKEXwEb7Z8XiF5UWLWKE/UhoW7nRC5cQX3jyl3inGCi+/Na/tTydFCKpkUr1OI2CmLDooqGp1H4KfUju2AD0XAYuPSjMThgGaGWTmwWJn64IPSs9Vv2zjs+6/noBIKcI0iiklKxCRKT2KkWPvv1rkphWCwlzdAMJsDYoAqtAZKSjs55HMCg3L/0YVZIoDXDy67yjhfOThHDAMyi/dgCr0C6WISs0IAmztejIjhLE7Bl55GKxMHz9qajtFOK+Q/QcHyLXXZvWl802++jbn0uoMNzYGRIXVpRbfbeUsn2/x4w9DVpZafLE54NLqDLc2c1aWWny/lXPuhSa5V862SjMVsQzNpz/alX8GVxGVzJQhGlWxUt7X0rKCjscCynxmCAqHPiICCqDcrxvKA/lbh6AgwIwVgio399zxQrDrlWefrPHHTyOeWrA0jYDAi4uWwZzl3BmLmzV0nWIFnpgxPDdneOaU4aZTcq8sX7lIcaVNrWng3RW2P1ifeNGtjhMeQTIDHBwEGkY4zCN7RblRyYQiKsNQXokFWyrsAvT8g6AxIsSrbUYeak45/HCDrlNOClk/KHUr/OkiRRwnrML+IOK1DJyDQql7ZRhh4JVMuP+sCJj3LlB0ClisM2fAvb92YgQwNRH6RRlyjfFPjlctE98pLpQbzwtlFJRWJtwbKZ1hJCjsDiLdq7exRgijyM7lNrk/QQ4IqtzpBLZ7gfxXR88rTQvrdwt+yyPtuwXbh5HaSHERvvy94Od+5LG9QHf8hdjc8ejl29TNOIUNiUQikUgkEolEIpFIJBKJRCKReBT5C8HUkzM4PJ/UAAAAAElFTkSuQmCC'),
  ('halloween_back_trumna', 'Trumna', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAA63RFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTIuNSwwLDIuMjUsNSwxMCwyXSxbMTQsMCwtMywyLDIuMjUsNiwzLDJdLFszMCwwLDIuMCwtMC4zLC0yLjQsMSwxLDVdLFs0MiwwLDIuMCwwLjUsLTIuNDUsMSw2LDBdLFs0NCwwLC0zLjAsLTAuMywtMi40LDEsMSw1XSxbNTYsMCwtMy4wLDAuNSwtMi40NSwxLDYsMF1dfV1978E5PwAAAt5JREFUeNrtlt9qXFUUxn9r7X0m0UQvrFgV8RWUKinthQ9iKIiC6L3ok6jXJfgoSqWl4CuItKbSJKZJO8mctT4vzslx2kwmWgRtPT8YGGbtP2ut/e1vttFzZeOSMhJ3RwgJMpOmaQCRkUQmN2//ZMyxcekdCai1AmBmRNsioJRC27YANLWSEjdu3n5s/jwXX70gDLZ/u39qzFtvXJSb8fOdX0/FXrvwigDu3d85FXv7zdeVEr/c3V64rw/fBCkRmX8GvSsmU6RE09RTC5g7ZoYykbqPe7eslNRahsZIYhlmXR6LY9YPWBQ8b9GzqR9cvSxJRASrqysoRWTQ1Epk0u1rZBgIrl5+XyDcTooUkiilEBn92GRlMiEyKKUwaRpmbcvKZMKVjUtyd76/cetUZqI7hEWc2zy3M+fZkibU49kMs06uay++gASlOHt7+2CGm9O2Levra0hiMmnY3f2dtE4pKfHyS+tEBO4rmBkPDg45Oj7ukzYmqyuUUiilUGvh4PDhwmQyc2myOafOxwWwfM7SBgDUUhAQkYP0TyZFBvQq2Nr6jmvXNnF3Hk2PAOHu7OzuDcl5fyVOtpxOp0ynU0opwyk+TSHLFJASfo7Uz1TOxnvvqpZCKllfW6MUJyI5OHyIW98Ig+vXt8gMmmbC5uaH/PDjrafb8QnjmpeuUl2zsd6Iu6smuivmZsx6UwVwMyQQGuaYdVdVEubWHa7gzva9hflWSczallormUlxx92JCKwUMhMBn3/2KV9/8y2ffPwROuME/w6LHPvfwE8c1oDiThsxSHToKNC2Le6djOMfaMB/BS+l+5s6ns2YRTxx57riMwLM2NnZ+UuO/CxRIwJJ1FoHCzpxzsFBzYgIvvryCzJFcX9+FMDci0198W3bYmbdb1L/QNHwrpg3omdeAZlJZuJm7O8/GF5xmTk8bwEeTY8GP/DnSAEjIyMjIyMjIyMjIyMjIyMjIyMj/y/+ALQ1hI6PUp7BAAAAAElFTkSuQmCC'),
  ('halloween_back_kociol', 'Kocioł czarownicy', 'back', 1000, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAACRnRFWHRtaWItbW9kZWwAeyJwYXJ0cyI6W3siYm9uZSI6ImJvZHkiLCJwaXZvdCI6WzAsMCwwXSwicm90IjpbMCwwLDBdLCJib3hlcyI6W1swLDAsLTMsMywyLjI1LDYsNSw1XSxbMjIsMCwtMi41LDIuNSwyLjc1LDUsMSw0XSxbNTIsMCwyLjAsLTAuMywtMi40LDEsMSw1XSxbMCwxMCwyLjAsMC41LC0yLjQ1LDEsNiwwXSxbMiwxMCwtMy4wLC0wLjMsLTIuNCwxLDEsNV0sWzE0LDEwLC0zLjAsMC41LC0yLjQ1LDEsNiwwXV19LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0xLjUsMi41LDMuNV0sInJvdCI6WzAsMCwwXSwiYm94ZXMiOltbNDAsMCwtMC41LC0xLjUsLTAuNSwxLDEsMV1dLCJ3YXZlIjpbMCwxODAsMCwwLjYsMC4wXX0seyJib25lIjoiYm9keSIsInBpdm90IjpbMC41LDIuNSw0LjVdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzQ0LDAsLTAuNSwtMS41LC0wLjUsMSwxLDFdXSwid2F2ZSI6WzAsMTgwLDAsMC45LDAuM119LHsiYm9uZSI6ImJvZHkiLCJwaXZvdCI6Wy0wLjUsMi41LDVdLCJyb3QiOlswLDAsMF0sImJveGVzIjpbWzQ4LDAsLTAuNSwtMS41LC0wLjUsMSwxLDFdXSwid2F2ZSI6WzAsMTgwLDAsMS4yLDAuNl19XX18r7l+AAADIElEQVR42u2X0YocVRCGv6qe6c3GKBiMMZBdTSAKufAmoJB3EPFGxRjBa8H38AnEW2MQgyB5BkFQFIIEdU0mMevNRtEguhun+5z6vejuSZaZnexqxIz0d3Wgz2lO/VX1V7cxg9PPnZIQOQcGmBsAEaIoCqQgQgCYwedfXjLuwTuXD6sYAoJ6DA89aqx9WhFZlMuGmXH79+C9N29NvevC2msals5Lxz4wgIs3zsoL44Wj7xvAuUsva1gWvHryw5n3OLayIgyur/849Xww68Do2g8Mh80jqQk05yAULJXlZF9EkHJmtzxxYsAjVpAQo28ryv3GkWeGbN0KBvuMn0aaOnNx/az++K0ip+DjK2dUjzO3txJl6Xxy/XXV48xwqcDdOP/1Kzrz7EdTQQrh5jPvNFMAsyYjkto1pKRJ0GY22dcJdC8ig5uxSVBi+ACqLTHeFBIMS6MeT597cfWc8Q+RmnvvWoAu0C5IMEQjhrsTIbxtC8N2fYuNUSLXov5T7DvQZOTm1YQP4OYoTd55/xHscM+ZAoQCZWEYocDNJ1kfVxUAbk4odhTg7QsHlcaQk1g6YGxczXiRGW8Kc/ACci3K/QYByw83grx1/qDKZSPVIo3h3Td+vS+quM9uATv9/Cm5eau+UadEUTiR2wpwo3BHbVUUXpAjEyEGRTERzM1JKeGFoxCfffHVv5XOuRx/clWSiAjcHUlt1bbJssbXJu195PHHVLSBAKTUmFpngmZGRFDXCYxtJjiuKtyMoigmFQJQ1zUbP//ynwiwVwadiXVKSUJsV1BS00J3mYnUtYgYtCJBY5iwELE3raF2vjejLiMEuuPwEUFn9GL7JOj2dnvMmnUoFkaAgULUUWMYuss1x1W1rawjhBlUdd2uu2xDnRJ3KglscQqAweFDh8gRfPP9FZtlKADXbqxPPTv59Am5O5e/W1ugcGcI0PX67NGtHT90uvZYdFxASmnP87MxQf4HAszJ8vwPu7937oEcg/PKfN7H5UK53TwPEPDUylHt9INzfHVV3Whzc0QjWt7Dn2BPT09PT09PT09PT09PT0/Pg8JfMmXCj4XNTBAAAAAASUVORK5CYII=')
-- [/pety]
on conflict (id) do update set texture = excluded.texture
  where not exists (select 1 from private.migrations where id = 'pety-0.34')
    -- nowe modele Plecaka-misia i Domku z piernika (0.35.0): podmienione raz także w bazie z 0.34.0
    or (excluded.id in ('back_mis', 'zima_back_piernik') and not exists (select 1 from private.migrations where id = 'tekstury-0.35'));
-- po 3 pety, ogony i plecaki w kolekcji każdego święta (do kupienia tylko w czasie święta); dopisane raz, bez powtórzeń,
-- więc zmiany kolekcji z panelu admina zostają
update public.themes t set items = t.items || array(select x from unnest(v.ids) x where not (x = any (t.items)))
  from (values
    ('niepodleglosc', array['niepodleglosc_pet_orzel', 'niepodleglosc_pet_zubr', 'niepodleglosc_pet_bocian', 'niepodleglosc_tail_bialoczerwony', 'niepodleglosc_tail_orli', 'niepodleglosc_tail_kotylion', 'niepodleglosc_back_orzel', 'niepodleglosc_back_flaga', 'niepodleglosc_back_harcerski']),
    ('boze', array['zima_pet_pingwin', 'zima_pet_renifer', 'zima_pet_balwanek', 'zima_tail_laska', 'zima_tail_lampki', 'zima_tail_lis_polarny', 'zima_back_worek', 'zima_back_choinka', 'zima_back_piernik']),
    ('sylwester', array['sylwester_pet_sowka', 'sylwester_pet_kotek', 'sylwester_pet_iskierka', 'sylwester_tail_zloty', 'sylwester_tail_serpentyny', 'sylwester_tail_zimne_ognie', 'sylwester_back_race', 'sylwester_back_zegar', 'sylwester_back_konfetti']),
    ('walentynki', array['walentynki_pet_serduszko', 'walentynki_pet_mis', 'walentynki_pet_golab', 'walentynki_tail_serce', 'walentynki_tail_rozowy', 'walentynki_tail_roze', 'walentynki_back_serce', 'walentynki_back_balony', 'walentynki_back_list']),
    ('wielkanoc', array['wielkanoc_pet_kurczak', 'wielkanoc_pet_zajac', 'wielkanoc_pet_baranek', 'wielkanoc_tail_pompon', 'wielkanoc_tail_wstazki', 'wielkanoc_tail_lisi', 'wielkanoc_back_koszyk', 'wielkanoc_back_pisanka', 'wielkanoc_back_marchewki']),
    ('primaaprilis', array['primaaprilis_pet_kaczka', 'primaaprilis_pet_rybka', 'primaaprilis_pet_kotek_odwrocony', 'primaaprilis_tail_sprezyna', 'primaaprilis_tail_banan', 'primaaprilis_tail_skarpeta', 'primaaprilis_back_pudelko', 'primaaprilis_back_tost', 'primaaprilis_back_arbuz']),
    ('urodzinymc', array['urodzinymc_pet_creeper', 'urodzinymc_pet_slime', 'urodzinymc_pet_allay', 'urodzinymc_tail_trawa', 'urodzinymc_tail_lis', 'urodzinymc_tail_diamenty', 'urodzinymc_back_tnt', 'urodzinymc_back_stol', 'urodzinymc_back_shulker']),
    ('dziendziecka', array['dziendziecka_pet_piesek', 'dziendziecka_pet_mis', 'dziendziecka_pet_dinozaur', 'dziendziecka_tail_teczowy', 'dziendziecka_tail_dinozaur', 'dziendziecka_tail_jednorozec', 'dziendziecka_back_balony', 'dziendziecka_back_dinozaur', 'dziendziecka_back_wiatraczek']),
    ('wakacje', array['wakacje_pet_krab', 'wakacje_pet_papuga', 'wakacje_pet_delfin', 'wakacje_tail_syreni', 'wakacje_tail_rekin', 'wakacje_tail_malpka', 'wakacje_back_deska', 'wakacje_back_kolo', 'wakacje_back_ananas']),
    ('urodzinymib', array['urodzinymib_pet_gwiazdka', 'urodzinymib_pet_tort', 'urodzinymib_pet_krysztal', 'urodzinymib_tail_konfetti', 'urodzinymib_tail_ametyst', 'urodzinymib_tail_balony', 'urodzinymib_back_prezent', 'urodzinymib_back_tort', 'urodzinymib_back_rocznica']),
    ('halloween', array['halloween_pet_nietoperz', 'halloween_pet_dyniek', 'halloween_pet_duszek', 'halloween_tail_kosci', 'halloween_tail_wilkolak', 'halloween_tail_mumia', 'halloween_back_dynia', 'halloween_back_trumna', 'halloween_back_kociol'])) as v (id, ids)
  where t.id = v.id and not exists (select 1 from private.migrations where id = 'pety-0.34');
insert into private.migrations (id) values ('pety-0.34') on conflict do nothing;
insert into private.migrations (id) values ('tekstury-0.35') on conflict do nothing;
-- peleryna i plecak razem (0.38.0): raz zdejmujemy pelerynę tym, którzy mają założone oba (plecak zostaje)
update public.profiles set equipped = equipped - 'cape'
  where equipped ? 'cape' and equipped ? 'back' and not exists (select 1 from private.migrations where id = 'peleryna-plecak-0.38');
insert into private.migrations (id) values ('peleryna-plecak-0.38') on conflict do nothing;
-- Peleryna 1000 graczy (0.38.0): raz dla profili, które już są (do MIB-001000); dopiero gdy cape_1k jest w bazie
insert into public.owned_cosmetics (user_id, cosmetic_id, source)
  select p.id, 'cape_1k', 'founder' from public.profiles p
  where p.num <= 1000 and exists (select 1 from public.cosmetics where id = 'cape_1k')
    and not exists (select 1 from private.migrations where id = 'peleryna-1k-0.38')
on conflict do nothing;
insert into private.migrations (id) select 'peleryna-1k-0.38' where exists (select 1 from public.cosmetics where id = 'cape_1k')
on conflict do nothing;

-- nowe rodzaje zmian coinsów: nagroda świąteczna i kalendarz adwentowy
alter table private.coin_log drop constraint if exists coin_log_kind_check;
alter table private.coin_log add constraint coin_log_kind_check check (kind in ('admin', 'buy', 'gift', 'offer', 'daily', 'theme', 'advent', 'code'));

-- Nagroda świąteczna: raz na każde święto w roku (coinsy i/lub kosmetyk z panelu admina)
create table if not exists private.theme_claims (
  user_id uuid not null references public.profiles (id) on delete cascade,
  theme_id text not null references public.themes (id) on delete cascade,
  season integer not null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, theme_id, season)
);
-- Nagrody trwających świąt, których gracz jeszcze nie odebrał
create or replace function public.my_theme_gifts()
returns table (id text, name text, coins integer, cosmetic_id text, cosmetic_name text, type text, texture text, until date)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.gift_coins, c.id, c.name, c.type, coalesce(c.texture, c.image_url), private.theme_until(t, private.today())
  from public.themes t left join public.cosmetics c on c.id = t.gift_cosmetic
  where (select auth.uid()) is not null and not private.is_banned((select auth.uid()))
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()))
    and (t.gift_coins > 0 or t.gift_cosmetic is not null)
    and private.theme_season(t, private.today()) is not null
    and not exists (select 1 from private.theme_claims k where k.user_id = (select auth.uid()) and k.theme_id = t.id
      and k.season = private.theme_season(t, private.today()))
  order by t.sort;
$$;
create or replace function public.claim_theme_gift(p_theme text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  t public.themes;
  c public.cosmetics;
  v_season integer;
  v integer;
  v_new boolean := false;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  perform 1 from public.profiles where id = v_me for update;
  if not found then raise exception 'no_profile'; end if;
  select * into t from public.themes where id = p_theme;
  if not found then raise exception 'theme_missing'; end if;
  v_season := private.theme_season(t, private.today());
  if v_season is null or (t.gift_coins = 0 and t.gift_cosmetic is null) then raise exception 'theme_gift_missing'; end if;
  insert into private.theme_claims (user_id, theme_id, season) values (v_me, t.id, v_season) on conflict do nothing;
  if not found then raise exception 'theme_gift_claimed'; end if;
  if t.gift_coins > 0 then
    update public.profiles set coins = coins + t.gift_coins where id = v_me returning coins into v;
    insert into private.coin_log (user_id, delta, balance, reason, kind, item) values (v_me, t.gift_coins, v, t.name, 'theme', t.id);
  end if;
  if t.gift_cosmetic is not null then
    insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_me, t.gift_cosmetic, 'theme') on conflict do nothing;
    v_new := found;
    select * into c from public.cosmetics where id = t.gift_cosmetic;
  end if;
  return json_build_object('coins', coalesce(v, (select coins from public.profiles where id = v_me)), 'amount', t.gift_coins,
    'cosmetic', case when c.id is null then null else json_build_object('id', c.id, 'name', c.name, 'type', c.type, 'texture', coalesce(c.texture, c.image_url), 'new', v_new) end);
end $$;

-- Kalendarz adwentowy: 24 dni (coinsy i/lub kosmetyk, zmienia admin), otwierany od 1 do 26 grudnia, gdy motyw
-- Bożego Narodzenia jest włączony; zaległe okienka do 26 grudnia. Nagrody widać dopiero po otwarciu.
create table if not exists private.advent_days (
  day integer primary key check (day between 1 and 24),
  coins integer not null default 0 check (coins between 0 and 100000),
  cosmetic_id text references public.cosmetics (id) on delete set null
);
insert into private.advent_days (day, coins, cosmetic_id)
  select d, case when d >= 20 then 0 when d = 6 then 100 when d = 13 then 50 when d < 6 then 20 when d < 13 then 25 else 30 end,
    case d when 20 then 'adwent_hat_pompon' when 21 then 'adwent_mask_broda' when 22 then 'adwent_aura_gwiazdki_snow' when 23 then 'adwent_cape_gwiazda'
      when 24 then 'adwent_wings_aniol' end
  from generate_series(1, 24) d
on conflict (day) do nothing;
-- 0.34.0: bożonarodzeniowe pety, ogon i plecak tylko z kalendarza (okienka 8, 12, 16, 18) — raz i tylko w dniach bez kosmetyku
update private.advent_days a set cosmetic_id = v.c, coins = 0
  from (values (8, 'adwent_pet_pierniczek'), (12, 'adwent_tail_sople'), (16, 'adwent_back_prezenty'), (18, 'adwent_pet_sowa')) as v (d, c)
  where a.day = v.d and a.cosmetic_id is null and not exists (select 1 from private.migrations where id = 'pety-0.34-adwent');
insert into private.migrations (id) values ('pety-0.34-adwent') on conflict do nothing;
create table if not exists private.advent_claims (
  user_id uuid not null references public.profiles (id) on delete cascade,
  year integer not null,
  day integer not null check (day between 1 and 24),
  claimed_at timestamptz not null default now(),
  primary key (user_id, year, day)
);
-- Dzień kalendarza, który można dziś otworzyć jako ostatni (0 = kalendarz zamknięty)
create or replace function private.advent_today(p_day date) returns integer
language sql stable security definer set search_path = '' as $$
  select case when extract(month from p_day) = 12 and extract(day from p_day) <= 26 and exists (select 1 from public.themes where id = 'boze' and enabled)
    then least(24, extract(day from p_day)::integer) else 0 end;
$$;
create or replace function public.advent() returns json
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id, private.today() as day, extract(year from private.today())::integer as y)
  select json_build_object('open', private.advent_today(me.day) > 0, 'today', private.advent_today(me.day), 'year', me.y,
    'days', (select json_agg(json_build_object('day', a.day, 'kind', case when a.cosmetic_id is not null then 'cosmetic' else 'coins' end, 'opened', k.day is not null,
        'coins', case when k.day is not null then a.coins end,
        'cosmetic', case when k.day is not null and c.id is not null then json_build_object('id', c.id, 'name', c.name, 'type', c.type, 'texture', coalesce(c.texture, c.image_url)) end)
      order by a.day)
      from private.advent_days a left join public.cosmetics c on c.id = a.cosmetic_id
        left join private.advent_claims k on k.user_id = me.id and k.year = me.y and k.day = a.day))
  from me;
$$;
create or replace function public.claim_advent(p_day integer) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_today date := private.today();
  a private.advent_days;
  c public.cosmetics;
  v integer;
  v_new boolean := false;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  perform 1 from public.profiles where id = v_me for update;
  if not found then raise exception 'no_profile'; end if;
  if private.advent_today(v_today) = 0 then raise exception 'advent_closed'; end if;
  if p_day is null or p_day < 1 or p_day > private.advent_today(v_today) then raise exception 'advent_locked'; end if;
  insert into private.advent_claims (user_id, year, day) values (v_me, extract(year from v_today)::integer, p_day) on conflict do nothing;
  if not found then raise exception 'advent_opened'; end if;
  select * into a from private.advent_days where day = p_day;
  if a.coins > 0 then
    update public.profiles set coins = coins + a.coins where id = v_me returning coins into v;
    insert into private.coin_log (user_id, delta, balance, reason, kind, item) values (v_me, a.coins, v, 'Kalendarz adwentowy', 'advent', p_day::text);
  end if;
  if a.cosmetic_id is not null then
    insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_me, a.cosmetic_id, 'advent') on conflict do nothing;
    v_new := found;
    select * into c from public.cosmetics where id = a.cosmetic_id;
  end if;
  return json_build_object('day', p_day, 'coins', coalesce(v, (select coins from public.profiles where id = v_me)), 'amount', coalesce(a.coins, 0),
    'cosmetic', case when c.id is null then null else json_build_object('id', c.id, 'name', c.name, 'type', c.type, 'texture', coalesce(c.texture, c.image_url), 'new', v_new) end);
end $$;

-- ===== Panel admina: motywy i kalendarz =====
create or replace function public.admin_list_themes()
returns table (id text, name text, starts text, ends text, enabled boolean, forced boolean, gift_coins integer, gift_cosmetic text, gift_name text,
  daily_bonus integer, items text[], active boolean, d_from date, d_to date, claims bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select t.id, t.name, t.starts, t.ends, t.enabled, t.forced, t.gift_coins, t.gift_cosmetic, c.name, t.daily_bonus, t.items,
      private.theme_season(t, private.today()) is not null, sp.d_from, sp.d_to,
      (select count(*) from private.theme_claims k where k.theme_id = t.id and k.season = sp.season)
    from public.themes t left join public.cosmetics c on c.id = t.gift_cosmetic, lateral private.theme_span(t, private.today()) sp
    order by t.sort;
end $$;
-- Zmiana motywu; p_forced = „Włącz teraz” (tylko jeden naraz, włącza też motyw)
create or replace function public.admin_save_theme(p_id text, p_starts text, p_ends text, p_enabled boolean, p_forced boolean, p_gift_coins integer,
  p_gift_cosmetic text, p_daily_bonus integer, p_items text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_items text[] := (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_items, '{}')) as x where x is not null);
begin
  perform private.need_admin();
  if not exists (select 1 from public.themes where id = p_id) then raise exception 'theme_missing'; end if;
  begin
    if p_starts !~ '^([0-9]{2}-[0-9]{2}|E[+-][0-9]{1,2})$' or p_ends !~ '^([0-9]{2}-[0-9]{2}|E[+-][0-9]{1,2})$' then raise exception 'x'; end if;
    perform private.theme_date(p_starts, 2028), private.theme_date(p_ends, 2028), private.theme_date(p_starts, 2027);
  exception when others then raise exception 'theme_date_invalid';
  end;
  if coalesce(p_gift_coins, 0) not between 0 and 100000 then raise exception 'coins_amount'; end if;
  if coalesce(p_daily_bonus, 0) not between 0 and 1000 then raise exception 'theme_bonus_invalid'; end if;
  if p_gift_cosmetic is not null and not exists (select 1 from public.cosmetics where id = p_gift_cosmetic) then raise exception 'cosmetic_missing'; end if;
  if (select count(*) from public.cosmetics where id = any (v_items)) <> cardinality(v_items) then raise exception 'theme_items_invalid'; end if;
  if coalesce(p_forced, false) then update public.themes set forced = false where id <> p_id; end if;
  update public.themes set starts = p_starts, ends = p_ends, enabled = coalesce(p_enabled, true) or coalesce(p_forced, false), forced = coalesce(p_forced, false),
    gift_coins = coalesce(p_gift_coins, 0), gift_cosmetic = p_gift_cosmetic, daily_bonus = coalesce(p_daily_bonus, 0), items = v_items
    where id = p_id;
end $$;
create or replace function public.admin_advent()
returns table (day integer, coins integer, cosmetic_id text, cosmetic_name text, cosmetic_type text, opened bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select a.day, a.coins, a.cosmetic_id, c.name, c.type,
      (select count(*) from private.advent_claims k where k.day = a.day and k.year = extract(year from private.today())::integer)
    from private.advent_days a left join public.cosmetics c on c.id = a.cosmetic_id order by a.day;
end $$;
create or replace function public.admin_set_advent_day(p_day integer, p_coins integer, p_cosmetic text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_day is null or p_day not between 1 and 24 then raise exception 'advent_day_invalid'; end if;
  if coalesce(p_coins, 0) not between 0 and 100000 then raise exception 'coins_amount'; end if;
  if p_cosmetic is not null and not exists (select 1 from public.cosmetics where id = p_cosmetic) then raise exception 'cosmetic_missing'; end if;
  if coalesce(p_coins, 0) = 0 and p_cosmetic is null then raise exception 'advent_empty'; end if;
  update private.advent_days set coins = coalesce(p_coins, 0), cosmetic_id = p_cosmetic where day = p_day;
end $$;

-- ===== Wersja na telefon usunięta (0.45.0) =====
-- Właściciel usunął wersję MiB Client na Androida (0.43.0–0.44.0) razem z nagrodą za grę na telefonie: znikają funkcje,
-- wyzwalacz i lista kont z telefonu, a peleryna „Zasięg” (mobile_cape) i pet „Telefonik” (mobile_pet) — także
-- założone, posiadane i czekające w prezentach. Bezpieczne przy każdym uruchomieniu.
drop trigger if exists profiles_mobile on public.profiles;
drop function if exists private.mobile_from_mc();
drop function if exists public.mobile_hello(text, text);
drop function if exists private.mobile_reward(uuid);
drop table if exists private.mobile_players;
update public.profiles set equipped = equipped - 'cape' where equipped ->> 'cape' = 'mobile_cape';
update public.profiles set equipped = equipped - 'pet' where equipped ->> 'pet' = 'mobile_pet';
delete from private.gifts where cosmetic_id in ('mobile_cape', 'mobile_pet');
delete from private.gift_codes where cosmetic_id in ('mobile_cape', 'mobile_pet');
delete from public.owned_cosmetics where cosmetic_id in ('mobile_cape', 'mobile_pet');
delete from public.cosmetics where id in ('mobile_cape', 'mobile_pet');

-- ===== Uprawnienia do funkcji =====
revoke all on function public.nick_available(text) from public, anon, authenticated;
revoke all on function public.redeem_code(text) from public, anon, authenticated;
revoke all on function public.set_recovery_code(text) from public, anon, authenticated;
revoke all on function public.reset_password_with_code(text, text, text) from public, anon, authenticated;
revoke all on function public.add_play_session(text, integer) from public, anon, authenticated;
revoke all on function public.delete_my_profile() from public, anon, authenticated;
revoke all on function public.create_my_profile(text) from public, anon, authenticated;
revoke all on function public.submit_idea(text, text) from public, anon, authenticated;
revoke all on function public.equip_cosmetic(text, text) from public, anon, authenticated;
revoke all on function public.set_pet(text, text, text) from public, anon, authenticated;
revoke all on function public.mib_hello(text, text) from public, anon, authenticated;
revoke all on function private.mojang_verify(text, text) from public, anon, authenticated;
revoke all on function private.mc_make_profile(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.mc_account(uuid, text) from public, anon, authenticated;
revoke all on function public.link_minecraft(text, text) from public, anon, authenticated;
revoke all on function public.mib_ping(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.mib_who(uuid[], text[]) from public, anon, authenticated;
revoke all on function private.friend_target(text) from public, anon, authenticated;
revoke all on function public.friend_request(text) from public, anon, authenticated;
revoke all on function public.friend_answer(uuid, boolean) from public, anon, authenticated;
revoke all on function public.friend_remove(uuid) from public, anon, authenticated;
revoke all on function public.friends_list() from public, anon, authenticated;
revoke all on function public.presence_ping(boolean, text, text, boolean) from public, anon, authenticated;
revoke all on function public.presence_leave() from public, anon, authenticated;
revoke all on function private.make_profile(uuid, text) from public, anon, authenticated;
revoke all on function private.norm_code(text) from public, anon, authenticated;
grant execute on function public.nick_available(text) to anon, authenticated;
grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;
grant execute on function public.redeem_code(text) to authenticated;
grant execute on function public.set_recovery_code(text) to authenticated;
grant execute on function public.add_play_session(text, integer) to authenticated;
grant execute on function public.delete_my_profile() to authenticated;
grant execute on function public.create_my_profile(text) to authenticated;
grant execute on function public.submit_idea(text, text) to authenticated;
grant execute on function public.equip_cosmetic(text, text) to authenticated;
grant execute on function public.set_pet(text, text, text) to authenticated;
grant execute on function public.mib_hello(text, text) to anon, authenticated;
grant execute on function public.link_minecraft(text, text) to authenticated;
-- mc_account wywołuje tylko funkcja mc-login kluczem serwisowym
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.mc_account(uuid, text) to service_role; end if;
end $$;
grant execute on function public.mib_ping(uuid, text, boolean) to anon, authenticated;
grant execute on function public.mib_who(uuid[], text[]) to anon, authenticated;
grant execute on function public.friend_request(text) to authenticated;
grant execute on function public.friend_answer(uuid, boolean) to authenticated;
grant execute on function public.friend_remove(uuid) to authenticated;
grant execute on function public.friends_list() to authenticated;
grant execute on function public.presence_ping(boolean, text, text, boolean) to authenticated;
grant execute on function public.presence_leave() to authenticated;
revoke all on function public.game_invite(uuid) from public, anon;
revoke all on function public.game_invites_list() from public, anon;
revoke all on function public.game_invite_dismiss(uuid) from public, anon;
grant execute on function public.game_invite(uuid) to authenticated;
grant execute on function public.game_invites_list() to authenticated;
grant execute on function public.game_invite_dismiss(uuid) to authenticated;
revoke all on function private.are_friends(uuid, uuid) from public, anon, authenticated;
revoke all on function public.my_gifts() from public, anon;
revoke all on function public.claim_gift(bigint) from public, anon;
revoke all on function public.ideas_updates() from public, anon;
revoke all on function public.ideas_seen() from public, anon;
grant execute on function public.my_gifts() to authenticated;
grant execute on function public.claim_gift(bigint) to authenticated;
grant execute on function public.ideas_updates() to authenticated;
grant execute on function public.ideas_seen() to authenticated;
revoke all on function public.message_send(uuid, text) from public, anon;
revoke all on function public.messages_with(uuid, bigint) from public, anon;
revoke all on function public.messages_read(uuid) from public, anon;
revoke all on function public.messages_unread() from public, anon;
grant execute on function public.message_send(uuid, text) to authenticated;
grant execute on function public.messages_with(uuid, bigint) to authenticated;
grant execute on function public.messages_read(uuid) to authenticated;
grant execute on function public.messages_unread() to authenticated;
revoke all on function private.my_party(uuid) from public, anon, authenticated;
revoke all on function private.party_drop(uuid) from public, anon, authenticated;
revoke all on function public.party_invite(uuid) from public, anon;
revoke all on function public.party_invites() from public, anon;
revoke all on function public.party_answer(bigint, boolean) from public, anon;
revoke all on function public.party_leave() from public, anon;
revoke all on function public.party_kick(uuid) from public, anon;
revoke all on function public.party_state() from public, anon;
revoke all on function public.party_send(text) from public, anon;
revoke all on function public.party_messages(bigint) from public, anon;
grant execute on function public.party_invite(uuid) to authenticated;
grant execute on function public.party_invites() to authenticated;
grant execute on function public.party_answer(bigint, boolean) to authenticated;
grant execute on function public.party_leave() to authenticated;
grant execute on function public.party_kick(uuid) to authenticated;
grant execute on function public.party_state() to authenticated;
grant execute on function public.party_send(text) to authenticated;
grant execute on function public.party_messages(bigint) to authenticated;
revoke all on function private.is_banned(uuid) from public, anon, authenticated;
revoke all on function private.is_blocked(uuid, uuid) from public, anon, authenticated;
revoke all on function private.today() from public, anon, authenticated;
revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
revoke all on function public.blocked_list() from public, anon;
revoke all on function public.report_user(uuid, bigint, text, text) from public, anon;
revoke all on function public.my_warnings() from public, anon;
revoke all on function public.warnings_seen() from public, anon;
revoke all on function public.profile_card(uuid) from public, anon;
revoke all on function public.submit_crash(text, text) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.blocked_list() to authenticated;
grant execute on function public.report_user(uuid, bigint, text, text) to authenticated;
grant execute on function public.my_warnings() to authenticated;
grant execute on function public.warnings_seen() to authenticated;
grant execute on function public.profile_card(uuid) to authenticated;
grant execute on function public.submit_crash(text, text) to authenticated;
revoke all on function private.idea_public(bigint) from public, anon, authenticated;
revoke all on function public.ideas_public(text) from public, anon;
revoke all on function public.idea_vote(bigint, boolean) from public, anon;
grant execute on function public.ideas_public(text) to authenticated;
grant execute on function public.idea_vote(bigint, boolean) to authenticated;
revoke all on function private.has_cosmetic(uuid, text) from public, anon, authenticated;
revoke all on function private.offer_price(bigint, uuid) from public, anon, authenticated;
revoke all on function public.shop() from public, anon;
revoke all on function public.buy_cosmetic(text, uuid, text) from public, anon;
revoke all on function public.buy_offer(bigint) from public, anon;
revoke all on function public.my_coin_log(bigint) from public, anon;
revoke all on function public.claim_daily() from public, anon;
grant execute on function public.shop() to authenticated;
grant execute on function public.buy_cosmetic(text, uuid, text) to authenticated;
grant execute on function public.buy_offer(bigint) to authenticated;
grant execute on function public.my_coin_log(bigint) to authenticated;
grant execute on function public.claim_daily() to authenticated;
revoke all on function private.easter(integer) from public, anon, authenticated;
revoke all on function private.theme_date(text, integer) from public, anon, authenticated;
revoke all on function private.theme_span(public.themes, date) from public, anon, authenticated;
revoke all on function private.theme_season(public.themes, date) from public, anon, authenticated;
revoke all on function private.theme_until(public.themes, date) from public, anon, authenticated;
revoke all on function private.on_sale(text, date) from public, anon, authenticated;
revoke all on function private.advent_today(date) from public, anon, authenticated;
revoke all on function public.my_theme_gifts() from public, anon;
revoke all on function public.claim_theme_gift(text) from public, anon;
revoke all on function public.advent() from public, anon;
revoke all on function public.claim_advent(integer) from public, anon;
grant execute on function public.my_theme_gifts() to authenticated;
grant execute on function public.claim_theme_gift(text) to authenticated;
grant execute on function public.advent() to authenticated;
grant execute on function public.claim_advent(integer) to authenticated;

-- Wylogowanie wszystkich sesji profilu admina, raz (0.35.0): sesja mogła zostać na cudzym komputerze. Launcher właściciela
-- zaloguje się od nowa sam, kontem Minecraft.
do $$ begin
  if not exists (select 1 from private.migrations where id = 'sesje-admina-0.35') then
    if to_regclass('auth.refresh_tokens') is not null then
      execute 'delete from auth.refresh_tokens where user_id in (select user_id::text from private.admins)';
    end if;
    delete from auth.sessions where user_id in (select user_id from private.admins);
    delete from private.admin_unlocks;
    insert into private.migrations (id) values ('sesje-admina-0.35');
  end if;
exception when insufficient_privilege then
  raise notice 'Nie udało się wylogować sesji admina: zrób to ręcznie (supabase/README.md).';
end $$;

-- ===== Kosmetyki i sklep (od 1.2.0) =====
-- Rzadkość przedmiotu (ramka na kafelku w launcherze); ustawia admin
alter table public.cosmetics add column if not exists rarity text check (rarity is null or rarity in ('common', 'rare', 'epic', 'legendary'));
create or replace function public.admin_set_rarity(p_id text, p_rarity text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_rarity is not null and p_rarity not in ('common', 'rare', 'epic', 'legendary') then raise exception 'rarity_invalid'; end if;
  update public.cosmetics set rarity = p_rarity where id = p_id;
  if not found then raise exception 'cosmetic_missing'; end if;
end $$;

-- Kolory kosmetyku: warianty tekstury (do 8) w cenie przedmiotu; gracz wybiera kolor posiadanego przedmiotu
-- (profiles.colors {id kosmetyku: numer}), inni gracze MiB widzą go w grze (mib_who zwraca „<id>__c<numer>”, id skrócone do
-- 28 znaków — mod przyjmuje najwyżej 32; teksturę daje color_textures). Tekstury robi panel admina (przesunięcie barwy z zachowaniem modelu 3D w PNG).
create table if not exists public.cosmetic_colors (
  cosmetic_id text not null references public.cosmetics (id) on delete cascade,
  idx smallint not null check (idx between 1 and 8),
  name text not null check (length(name) between 1 and 24),
  texture text not null check (texture like 'data:image/png;base64,%' and length(texture) < 200000),
  primary key (cosmetic_id, idx)
);
alter table public.cosmetic_colors enable row level security;
revoke all on public.cosmetic_colors from public, anon, authenticated;
grant select on public.cosmetic_colors to anon, authenticated;
drop policy if exists cosmetic_colors_read on public.cosmetic_colors;
create policy cosmetic_colors_read on public.cosmetic_colors for select to anon, authenticated using (true);
alter table public.profiles add column if not exists colors jsonb not null default '{}'::jsonb;

create or replace function public.set_cosmetic_color(p_cosmetic text, p_idx integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not private.has_cosmetic(v_me, p_cosmetic) then raise exception 'not_owned'; end if;
  if coalesce(p_idx, 0) = 0 then
    update public.profiles set colors = colors - p_cosmetic where id = v_me;
    return;
  end if;
  if not exists (select 1 from public.cosmetic_colors where cosmetic_id = p_cosmetic and idx = p_idx) then raise exception 'color_missing'; end if;
  update public.profiles set colors = colors || jsonb_build_object(p_cosmetic, p_idx) where id = v_me;
end $$;

-- p_colors: [{name, texture}, …] (najwyżej 8) — zastępuje wszystkie kolory kosmetyku; pusta tablica usuwa
create or replace function public.admin_save_colors(p_id text, p_colors json) returns integer
language plpgsql security definer set search_path = '' as $$
declare x json; i integer := 0;
begin
  perform private.need_admin();
  if not exists (select 1 from public.cosmetics where id = p_id) then raise exception 'cosmetic_missing'; end if;
  if json_typeof(p_colors) <> 'array' or json_array_length(p_colors) > 8 then raise exception 'colors_invalid'; end if;
  delete from public.cosmetic_colors where cosmetic_id = p_id;
  for x in select * from json_array_elements(p_colors) loop
    i := i + 1;
    insert into public.cosmetic_colors (cosmetic_id, idx, name, texture) values (p_id, i, left(btrim(x ->> 'name'), 24), x ->> 'texture');
  end loop;
  -- wybrany kolor, którego już nie ma, wraca do oryginału
  update public.profiles set colors = colors - p_id where colors ? p_id and (colors ->> p_id)::int > i;
  return i;
end $$;

-- Założony kosmetyk gracza z kolorem (dla gry): id albo id__c<numer>
create or replace function private.worn(p_user uuid, p_equipped jsonb, p_colors jsonb, p_slot text) returns text
language sql stable security definer set search_path = '' as $$
  select case when c.idx is not null then left(o.cosmetic_id, 28) || '__c' || c.idx else o.cosmetic_id end
  from public.owned_cosmetics o
    left join public.cosmetic_colors c on c.cosmetic_id = o.cosmetic_id and c.idx = (p_colors ->> o.cosmetic_id)::int
  where o.user_id = p_user and o.cosmetic_id = (p_equipped ->> p_slot);
$$;
revoke all on function private.worn(uuid, jsonb, jsonb, text) from public, anon, authenticated;
-- Tekstury kolorów dla gry (jak tekstury kosmetyków: czytać może każdy)
create or replace function public.color_textures(p_ids text[]) returns table (id text, texture text)
language sql stable security definer set search_path = '' as $$
  select left(c.cosmetic_id, 28) || '__c' || c.idx, c.texture from public.cosmetic_colors c
  where left(c.cosmetic_id, 28) || '__c' || c.idx = any ((coalesce(p_ids, '{}'::text[]))[1:100]);
$$;

create or replace function public.mib_who(p_ids uuid[], p_names text[])
returns table (uuid uuid, name text, cape text, hat text, wings text, aura text, mask text, pet text, tail text, back text, pet_mode text, pet_side text, pet_name text)
language sql stable security definer set search_path = '' as $$
  select m.uuid, m.name,
    private.worn(m.user_id, p.equipped, p.colors, 'cape'), private.worn(m.user_id, p.equipped, p.colors, 'hat'),
    private.worn(m.user_id, p.equipped, p.colors, 'wings'), private.worn(m.user_id, p.equipped, p.colors, 'aura'),
    private.worn(m.user_id, p.equipped, p.colors, 'mask'), private.worn(m.user_id, p.equipped, p.colors, 'pet'),
    private.worn(m.user_id, p.equipped, p.colors, 'tail'), private.worn(m.user_id, p.equipped, p.colors, 'back'),
    p.pet ->> 'mode', p.pet ->> 'side', nullif(p.pet ->> 'name', '')
  from private.mib_players m left join public.profiles p on p.id = m.user_id
  where m.seen_at > now() - interval '10 minutes' and p.banned_at is null
    and (m.uuid = any ((coalesce(p_ids, '{}'::uuid[]))[1:200])
      or lower(m.name) = any (select lower(x) from unnest((coalesce(p_names, '{}'::text[]))[1:200]) x));
$$;

-- Rabat na rodzaj przedmiotów (od 1.2.0, panel admina): np. −30% na wszystkie pety do niedzieli; z okazją dnia liczy się niższa cena
create table if not exists private.discounts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('all', 'cape', 'hat', 'mask', 'wings', 'aura', 'pet', 'tail', 'back')),
  percent integer not null check (percent between 5 and 90),
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);
create or replace function private.sale_percent(p_type text) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(max(percent), 0) from private.discounts where ends_at > now() and (kind = 'all' or kind = p_type);
$$;
revoke all on function private.sale_percent(text) from public, anon, authenticated;
-- Okazje dnia: 4 przedmioty ze sklepu 25% taniej, wybierane na każdy dzień tak samo dla wszystkich (skrót id i daty)
create or replace function private.deal_ids(p_day date) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from (
    select c.id from public.cosmetics c
    where c.price is not null and c.price >= 20 and private.on_sale(c.id, p_day)
      and not exists (select 1 from public.themes t where c.id = any (t.items))
    order by md5(c.id || p_day::text) limit 4) x;
$$;
create or replace function private.deal_price(p_cosmetic text, p_day date) returns integer
language sql stable security definer set search_path = '' as $$
  select least(case when p_cosmetic = any (private.deal_ids(p_day)) then greatest(1, round(c.price * 0.75)::int) else c.price end,
    greatest(1, round(c.price * (100 - private.sale_percent(c.type)) / 100.0)::int))
  from public.cosmetics c where c.id = p_cosmetic;
$$;
revoke all on function private.deal_ids(date), private.deal_price(text, date) from public, anon, authenticated;

-- Lista życzeń: przedmioty ze sklepu, które gracz chciałby dostać (najwyżej 50); widzą ją znajomi
create table if not exists private.wishlist (
  user_id uuid not null references public.profiles (id) on delete cascade,
  cosmetic_id text not null references public.cosmetics (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, cosmetic_id)
);
create or replace function public.wish_toggle(p_cosmetic text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  delete from private.wishlist where user_id = v_me and cosmetic_id = p_cosmetic;
  if found then return false; end if;
  if not exists (select 1 from public.cosmetics where id = p_cosmetic and price is not null) then raise exception 'not_for_sale'; end if;
  if (select count(*) from private.wishlist where user_id = v_me) >= 50 then raise exception 'wishlist_full'; end if;
  insert into private.wishlist (user_id, cosmetic_id) values (v_me, p_cosmetic);
  return true;
end $$;
create or replace function public.my_wishlist() returns setof text
language sql stable security definer set search_path = '' as $$
  select cosmetic_id from private.wishlist where user_id = (select auth.uid()) order by created_at desc;
$$;
-- Lista życzeń znajomego: tylko przedmioty na sprzedaż dziś, których jeszcze nie ma
create or replace function public.friend_wishlist(p_user uuid)
returns table (id text, name text, type text, texture text, price integer, rarity text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.type, coalesce(c.texture, c.image_url), private.deal_price(c.id, private.today()), c.rarity
  from private.wishlist w join public.cosmetics c on c.id = w.cosmetic_id
  where w.user_id = p_user and private.are_friends((select auth.uid()), p_user) and not private.is_banned(p_user)
    and c.price is not null and private.on_sale(c.id, private.today()) and not private.has_cosmetic(p_user, c.id)
  order by w.created_at desc limit 50;
$$;

create or replace function public.shop() returns json
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id, private.today() as day),
  offers as (select * from private.shop_offers where ends_at is null or ends_at > now())
  select json_build_object(
    'coins', (select p.coins from public.profiles p, me where p.id = me.id),
    'items', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'type', c.type, 'texture', coalesce(c.texture, c.image_url), 'rarity', c.rarity,
        'price', case when private.on_sale(c.id, me.day) then private.deal_price(c.id, me.day) end,
        'full', case when private.on_sale(c.id, me.day) then c.price end,
        'deal', c.price is not null and c.id = any (private.deal_ids(me.day)),
        'sale', private.sale_percent(c.type),
        'colors', (select count(*) from public.cosmetic_colors k where k.cosmetic_id = c.id),
        'wish', exists (select 1 from private.wishlist w where w.user_id = me.id and w.cosmetic_id = c.id),
        'owned', private.has_cosmetic(me.id, c.id)) order by c.price nulls last, c.name)
      from public.cosmetics c, me where (c.price is not null and private.on_sale(c.id, me.day)) or exists (select 1 from offers o where c.id = any(o.items))), '[]'::json),
    'deals_until', ((private.today() + 1)::timestamp at time zone 'Europe/Warsaw'),
    'themes', coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name, 'until', private.theme_until(t, me.day), 'items', t.items) order by t.sort)
      from public.themes t, me where cardinality(t.items) > 0 and private.theme_season(t, me.day) is not null), '[]'::json),
    'offers', coalesce((select json_agg(json_build_object('id', o.id, 'name', o.name, 'items', o.items, 'price', o.price,
        'full', (select coalesce(sum(c.price), 0) from public.cosmetics c where c.id = any(o.items)),
        'mine', private.offer_price(o.id, me.id), 'ends_at', o.ends_at) order by o.ends_at nulls last, o.id)
      from offers o, me), '[]'::json));
$$;

-- Prezent z datą dostarczenia (np. na urodziny znajomego): widać go i można odebrać dopiero od tej chwili
alter table private.gifts add column if not exists deliver_at timestamptz;
create or replace function public.my_gifts()
returns table (id bigint, cosmetic_id text, name text, type text, texture text, message text, bug boolean, created_at timestamptz, from_nick text)
language sql stable security definer set search_path = '' as $$
  select g.id, c.id, c.name, c.type, c.texture, g.message,
    exists (select 1 from public.ideas i where i.id = g.idea_id and i.category = 'bug'), g.created_at, f.nick
  from private.gifts g join public.cosmetics c on c.id = g.cosmetic_id
    left join public.profiles f on f.id = g.from_user
  where g.user_id = (select auth.uid()) and g.claimed_at is null and (g.deliver_at is null or g.deliver_at <= now())
  order by g.id;
$$;
create or replace function public.claim_gift(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_cos text;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  update private.gifts set claimed_at = now() where id = p_id and user_id = v_me and claimed_at is null and (deliver_at is null or deliver_at <= now()) returning cosmetic_id into v_cos;
  if v_cos is null then raise exception 'gift_missing'; end if;
  insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_me, v_cos, 'gift') on conflict do nothing;
  return v_cos;
end $$;

-- Zakup z okazją dnia i prezentem na wybrany dzień (p_deliver: data, najwyżej rok naprzód; prezent dochodzi o 8:00 czasu polskiego)
drop function if exists public.buy_cosmetic(text, uuid, text);
create or replace function public.buy_cosmetic(p_cosmetic text, p_for uuid default null, p_message text default null, p_deliver date default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_to uuid := coalesce(p_for, auth.uid());
  v_msg text := nullif(btrim(regexp_replace(regexp_replace(coalesce(p_message, ''), '§.?', '', 'g'), '[[:cntrl:]]+', ' ', 'g')), '');
  c public.cosmetics;
  v integer;
  v_price integer;
  v_gift bigint;
  v_at timestamptz;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  select * into c from public.cosmetics where id = p_cosmetic;
  if not found or c.price is null or not private.on_sale(c.id, private.today()) then raise exception 'not_for_sale'; end if;
  v_price := private.deal_price(c.id, private.today());
  if v_to <> v_me then
    if not private.are_friends(v_me, v_to) or private.is_blocked(v_me, v_to) then raise exception 'gift_not_friend'; end if;
    if v_msg is not null and length(v_msg) > 200 then raise exception 'gift_message_long'; end if;
    if p_deliver is not null then
      if p_deliver <= private.today() then v_at := null;
      elsif p_deliver > private.today() + 366 then raise exception 'gift_date_invalid';
      else v_at := (p_deliver + time '08:00') at time zone 'Europe/Warsaw'; end if;
    end if;
  elsif p_deliver is not null then raise exception 'gift_date_invalid';
  end if;
  perform 1 from public.profiles where id in (v_me, v_to) order by id for update;
  if private.has_cosmetic(v_to, c.id) or (v_to <> v_me and exists (select 1 from private.gifts g where g.user_id = v_to and g.cosmetic_id = c.id and g.claimed_at is null)) then
    if v_to = v_me then raise exception 'already_owned'; end if;
    raise exception 'friend_has_it';
  end if;
  update public.profiles set coins = coins - v_price where id = v_me and coins >= v_price returning coins into v;
  if v is null then raise exception 'coins_not_enough'; end if;
  if v_to = v_me then
    insert into public.owned_cosmetics (user_id, cosmetic_id, source) values (v_me, c.id, 'shop');
    insert into private.coin_log (user_id, delta, balance, reason, kind, item) values (v_me, -v_price, v, c.name, 'buy', c.id);
    delete from private.wishlist where user_id = v_me and cosmetic_id = c.id;
  else
    insert into private.gifts (user_id, cosmetic_id, message, from_user, deliver_at) values (v_to, c.id, v_msg, v_me, v_at) returning id into v_gift;
    insert into private.coin_log (user_id, delta, balance, reason, kind, item, to_user) values (v_me, -v_price, v, c.name, 'gift', c.id, v_to);
    delete from private.wishlist where user_id = v_to and cosmetic_id = c.id;
  end if;
  return json_build_object('coins', v, 'id', c.id, 'name', c.name, 'type', c.type, 'gift', v_gift, 'price', v_price, 'deliver_at', v_at);
end $$;
revoke all on function public.buy_cosmetic(text, uuid, text, date) from public, anon;
grant execute on function public.buy_cosmetic(text, uuid, text, date) to authenticated;
revoke all on function public.set_cosmetic_color(text, integer), public.wish_toggle(text), public.my_wishlist(), public.friend_wishlist(uuid) from public, anon;
grant execute on function public.set_cosmetic_color(text, integer), public.wish_toggle(text), public.my_wishlist(), public.friend_wishlist(uuid) to authenticated;

-- ===== Znajomi i bezpieczeństwo (od 1.2.0) =====
-- Odpowiedź na wiadomość (cytat), reakcje (jedna na osobę, z 6 do wyboru) i „pisze…” (ostatnie 6 sekund)
alter table private.friend_messages add column if not exists reply_to bigint references private.friend_messages (id) on delete set null;
create table if not exists private.message_reactions (
  message_id bigint not null references private.friend_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🔥')),
  primary key (message_id, user_id)
);
create table if not exists private.typing (
  user_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (user_id, to_id)
);

-- Wyciszenie czatu przez admina (bez bana): do końca czasu nie wyśle wiadomości do znajomych ani party
alter table public.profiles add column if not exists muted_until timestamptz;
create or replace function private.muted(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select muted_until > now() from public.profiles where id = p_user), false);
$$;
revoke all on function private.muted(uuid) from public, anon, authenticated;
drop function if exists public.message_send(uuid, text);
create or replace function public.message_send(p_to uuid, p_body text, p_reply bigint default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_body text := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '§.?', '', 'g'), '[[:cntrl:]]+', ' ', 'g'));
  v_id bigint;
  v_at timestamptz;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if private.muted(v_me) then raise exception 'muted'; end if;
  if p_to is null or not private.are_friends(v_me, p_to) then raise exception 'message_not_friend'; end if;
  if length(v_body) = 0 then raise exception 'message_empty'; end if;
  if length(v_body) > 500 then raise exception 'message_long'; end if;
  if p_reply is not null and not exists (select 1 from private.friend_messages m where m.id = p_reply
      and ((m.from_id = v_me and m.to_id = p_to) or (m.from_id = p_to and m.to_id = v_me))) then raise exception 'message_missing'; end if;
  if (select count(*) from private.friend_messages where from_id = v_me and created_at > now() - interval '1 minute') >= 20
    or (select count(*) from private.friend_messages where from_id = v_me and created_at > now() - interval '1 day') >= 1000 then
    raise exception 'message_limit';
  end if;
  delete from private.friend_messages where created_at < now() - interval '30 days'
    and ((from_id = v_me and to_id = p_to) or (from_id = p_to and to_id = v_me));
  delete from private.typing where user_id = v_me and to_id = p_to;
  insert into private.friend_messages (from_id, to_id, body, reply_to) values (v_me, p_to, v_body, p_reply) returning id, created_at into v_id, v_at;
  return json_build_object('id', v_id, 'created_at', v_at);
end $$;

drop function if exists public.messages_with(uuid, bigint);
create or replace function public.messages_with(p_user uuid, p_before bigint default null)
returns table (id bigint, mine boolean, body text, created_at timestamptz, read boolean, reply_to bigint, reply_body text, reply_mine boolean, reactions json)
language sql stable security definer set search_path = '' as $$
  select x.id, x.mine, x.body, x.created_at, x.read, x.reply_to, x.reply_body, x.reply_mine,
    coalesce((select json_agg(json_build_object('emoji', r.emoji, 'n', r.n, 'mine', r.mine) order by r.emoji)
      from (select r.emoji, count(*) as n, bool_or(r.user_id = (select auth.uid())) as mine from private.message_reactions r where r.message_id = x.id group by r.emoji) r), '[]'::json)
  from (
    select m.id, m.from_id = (select auth.uid()) as mine, m.body, m.created_at, m.read_at is not null as read, m.reply_to,
      left(q.body, 120) as reply_body, q.from_id = (select auth.uid()) as reply_mine
    from private.friend_messages m left join private.friend_messages q on q.id = m.reply_to
    where private.are_friends((select auth.uid()), p_user)
      and ((m.from_id = (select auth.uid()) and m.to_id = p_user) or (m.from_id = p_user and m.to_id = (select auth.uid())))
      and m.created_at > now() - interval '30 days'
      and (p_before is null or m.id < p_before)
    order by m.id desc limit 50) x
  order by x.id;
$$;

create or replace function public.message_react(p_id bigint, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from private.friend_messages m where m.id = p_id and (m.from_id = v_me or m.to_id = v_me)
      and private.are_friends(m.from_id, m.to_id)) then raise exception 'message_missing'; end if;
  if p_emoji is null or exists (select 1 from private.message_reactions where message_id = p_id and user_id = v_me and emoji = p_emoji) then
    delete from private.message_reactions where message_id = p_id and user_id = v_me;
    return;
  end if;
  if p_emoji not in ('👍', '❤️', '😂', '😮', '😢', '🔥') then raise exception 'reaction_invalid'; end if;
  insert into private.message_reactions (message_id, user_id, emoji) values (p_id, v_me, p_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji;
end $$;

create or replace function public.typing_ping(p_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or not private.are_friends(v_me, p_to) then return; end if;
  insert into private.typing (user_id, to_id, at) values (v_me, p_to, now()) on conflict (user_id, to_id) do update set at = now();
end $$;
create or replace function public.is_typing(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.typing where user_id = p_user and to_id = (select auth.uid()) and at > now() - interval '6 seconds');
$$;

-- Znaczek „Zweryfikowany” (admin albo twórca nadany przez admina): przy nicku w launcherze, trudniej się podszyć
alter table public.profiles add column if not exists creator boolean not null default false;
create or replace function private.verified(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from private.admins a where a.user_id = p_user) then 'admin'
    when exists (select 1 from public.profiles p where p.id = p_user and p.creator) then 'creator' end;
$$;
revoke all on function private.verified(uuid) from public, anon, authenticated;
create or replace function public.admin_set_creator(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update public.profiles set creator = coalesce(p_on, false) where id = p_user;
  if not found then raise exception 'player_missing'; end if;
end $$;

drop function if exists public.friends_list();
create or replace function public.friends_list()
returns table (id uuid, nick text, num bigint, state text, status text, version text, server text, seen_at timestamptz, mc_name text, verified text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nick, p.num,
    case when f.accepted then 'friend' when f.from_id = (select auth.uid()) then 'outgoing' else 'incoming' end,
    case when not f.accepted then null
         when pr.seen_at > now() - interval '5 minutes' then case when pr.playing then 'game' else 'launcher' end
         else 'offline' end,
    case when f.accepted and pr.playing and pr.seen_at > now() - interval '5 minutes' then pr.version end,
    case when f.accepted and pr.playing and pr.seen_at > now() - interval '5 minutes' then pr.server end,
    case when f.accepted then pr.seen_at end,
    case when f.accepted then p.mc_name end,
    private.verified(p.id)
  from private.friends f
  join public.profiles p on p.id = case when f.from_id = (select auth.uid()) then f.to_id else f.from_id end
  left join private.presence pr on pr.user_id = p.id
  where f.from_id = (select auth.uid()) or f.to_id = (select auth.uid())
  order by f.accepted, p.nick;
$$;

-- Zgłoszenie „podszywa się pod admina albo MiB”
alter table private.reports drop constraint if exists reports_reason_check;
alter table private.reports add constraint reports_reason_check check (reason in ('insult', 'spam', 'scam', 'other', 'impersonation'));
create or replace function public.report_user(p_user uuid, p_message bigint, p_reason text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_msgs jsonb := '[]'::jsonb;
  v_id bigint;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if p_user is null or p_user = v_me or not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if p_reason is null or p_reason not in ('insult', 'spam', 'scam', 'other', 'impersonation') then raise exception 'report_reason'; end if;
  if v_note is not null and length(v_note) > 300 then raise exception 'report_long'; end if;
  if (select count(*) from private.reports where reporter_id = v_me and created_at > now() - interval '1 day') >= 10 then raise exception 'report_limit'; end if;
  if p_message is not null then
    if not exists (select 1 from private.friend_messages where id = p_message and from_id = p_user and to_id = v_me) then raise exception 'report_message_missing'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('from', x.nick, 'body', x.body, 'at', x.created_at, 'reported', x.id = p_message) order by x.id), '[]'::jsonb) into v_msgs
    from (select m.id, p.nick, m.body, m.created_at from private.friend_messages m join public.profiles p on p.id = m.from_id
          where ((m.from_id = v_me and m.to_id = p_user) or (m.from_id = p_user and m.to_id = v_me)) and m.id <= p_message
          order by m.id desc limit 10) x;
  end if;
  insert into private.reports (reporter_id, user_id, message_id, reason, note, messages) values (v_me, p_user, p_message, p_reason, v_note, v_msgs) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'report_exists';
end $$;

-- Aktywne sesje profilu MiB: komputery zalogowane do profilu (nazwa od launchera: system i wersja), „Wyloguj” i „Wyloguj
-- wszędzie poza tym komputerem”. Wylogowanie usuwa sesję Supabase (auth.sessions; tokeny odświeżania znikają razem z nią).
create table if not exists private.session_labels (
  session_id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null check (length(label) between 1 and 60),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create or replace function public.session_hello(p_label text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_sid uuid := private.session_id();
begin
  if v_me is null or v_sid is null then return; end if;
  if not exists (select 1 from public.profiles where id = v_me) then return; end if;
  insert into private.session_labels (session_id, user_id, label) values (v_sid, v_me, left(coalesce(nullif(btrim(regexp_replace(coalesce(p_label, ''), '[[:cntrl:]]+', ' ', 'g')), ''), 'MiB Client'), 60))
    on conflict (session_id) do update set label = excluded.label, last_at = now() where private.session_labels.user_id = v_me;
  delete from private.session_labels l where l.user_id = v_me and not exists (select 1 from auth.sessions s where s.id = l.session_id);
end $$;
create or replace function public.my_sessions()
returns table (id uuid, label text, created_at timestamptz, last_at timestamptz, current boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, coalesce(l.label, 'Inne urządzenie'), coalesce(l.first_at, s.created_at), coalesce(l.last_at, s.updated_at, s.created_at), s.id = private.session_id()
  from auth.sessions s left join private.session_labels l on l.session_id = s.id
  where s.user_id = (select auth.uid())
  order by s.id = private.session_id() desc, coalesce(l.last_at, s.updated_at, s.created_at) desc;
$$;
create or replace function public.end_session(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  delete from auth.sessions where id = p_id and user_id = auth.uid();
  delete from private.session_labels where session_id = p_id;
end $$;
create or replace function public.end_other_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  delete from auth.sessions where user_id = auth.uid() and id is distinct from private.session_id();
  get diagnostics n = row_count;
  delete from private.session_labels where user_id = auth.uid() and session_id is distinct from private.session_id();
  return n;
end $$;
revoke all on function public.message_send(uuid, text, bigint), public.messages_with(uuid, bigint), public.message_react(bigint, text), public.typing_ping(uuid), public.is_typing(uuid),
  public.friends_list(), public.session_hello(text), public.my_sessions(), public.end_session(uuid), public.end_other_sessions() from public, anon;
grant execute on function public.message_send(uuid, text, bigint), public.messages_with(uuid, bigint), public.message_react(bigint, text), public.typing_ping(uuid), public.is_typing(uuid),
  public.friends_list(), public.session_hello(text), public.my_sessions(), public.end_session(uuid), public.end_other_sessions() to authenticated;

-- ===== Panel admina (od 1.2.0) =====
-- Role: moderator (zgłoszenia, ostrzeżenia, wyciszenia, bany, odwołania, nazwy, wizytówki) i pomocnik (zgłoszenia,
-- ostrzeżenia, wyciszenie do 24 godzin). Panel w ich launcherze ma tylko te zakładki; sesję potwierdza Mojang jak u admina
-- (admin_unlock: konto Minecraft profilu). Ról nie da się nadać adminowi ani odebrać mu uprawnień.
create table if not exists private.staff (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role text not null check (role in ('moderator', 'helper')),
  added_at timestamptz not null default now()
);
create or replace function private.staff_role(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from private.admins where user_id = p_user) then 'admin' else (select role from private.staff where user_id = p_user) end;
$$;
create or replace function private.unlocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admin_unlocks u where u.user_id = auth.uid() and u.session_id = private.session_id() and u.until > now());
$$;
-- p_helper: pomocnik też może; wynik: rola wołającego
create or replace function private.need_mod(p_helper boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.staff_role(auth.uid());
begin
  if v_role is null then raise exception 'not_admin'; end if;
  if not private.unlocked() then raise exception 'admin_locked'; end if;
  if v_role = 'helper' and not p_helper then raise exception 'not_admin'; end if;
  return v_role;
end $$;
revoke all on function private.staff_role(uuid), private.unlocked(), private.need_mod(boolean) from public, anon, authenticated;
-- konto chronione: admin i ludzie z rolą (moderator może ukarać pomocnika, admin każdego z rolą)
create or replace function private.protected(p_target uuid, p_by text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.staff_role(p_target) when 'admin' then true when 'moderator' then p_by <> 'admin' when 'helper' then p_by = 'helper' else false end;
$$;
revoke all on function private.protected(uuid, text) from public, anon, authenticated;

create or replace function public.admin_status() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('admin', private.staff_role(auth.uid()) is not null, 'role', private.staff_role(auth.uid()), 'unlocked', private.unlocked() and private.staff_role(auth.uid()) is not null);
$$;
create or replace function public.admin_unlock(p_name text, p_server_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v json;
  v_sid uuid := private.session_id();
  v_mc uuid;
  v_until timestamptz := now() + interval '12 hours';
begin
  if private.staff_role(auth.uid()) is null then raise exception 'not_admin'; end if;
  if v_sid is null then raise exception 'no_session'; end if;
  v := private.mojang_verify(p_name, p_server_id);
  if v ->> 'error' is not null then return v; end if;
  select mc_uuid into v_mc from public.profiles where id = auth.uid();
  if v_mc is null or v_mc <> (v ->> 'uuid')::uuid then return json_build_object('error', 'not_admin_account'); end if;
  delete from private.admin_unlocks where until < now();
  insert into private.admin_unlocks (session_id, user_id, until) values (v_sid, auth.uid(), v_until)
    on conflict (session_id) do update set user_id = excluded.user_id, until = excluded.until;
  return json_build_object('ok', true, 'until', v_until);
end $$;
create or replace function public.admin_set_staff(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_role is not null and p_role not in ('moderator', 'helper') then raise exception 'role_invalid'; end if;
  if exists (select 1 from private.admins where user_id = p_user) then raise exception 'cannot_ban_admin'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if p_role is null then delete from private.staff where user_id = p_user;
  else insert into private.staff (user_id, role) values (p_user, p_role) on conflict (user_id) do update set role = excluded.role; end if;
  delete from private.admin_unlocks where user_id = p_user and p_role is null;
end $$;
create or replace function public.admin_list_staff() returns table (id uuid, nick text, num bigint, role text, added_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select p.id, p.nick, p.num, s.role, s.added_at from private.staff s join public.profiles p on p.id = s.user_id order by s.role, p.nick;
end $$;

-- Ban czasowy (1, 7, 30 dni …): po czasie konto samo wraca (is_banned patrzy na banned_until)
alter table public.profiles add column if not exists banned_until timestamptz;
create or replace function private.is_banned(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p and banned_at is not null and (banned_until is null or banned_until > now()));
$$;

-- Zgłoszenia i kary z rolami
create or replace function public.admin_list_reports()
returns table (id bigint, reporter text, user_id uuid, nick text, num bigint, warnings integer, banned boolean, reason text, note text, messages jsonb, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_mod(true);
  return query
    select r.id, rp.nick, p.id, p.nick, p.num, p.warnings, private.is_banned(p.id), r.reason, r.note, r.messages, r.status, r.created_at
    from private.reports r join public.profiles p on p.id = r.user_id left join public.profiles rp on rp.id = r.reporter_id
    order by r.status = 'new' desc, r.created_at desc limit 200;
end $$;
create or replace function public.admin_count_new_reports() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_mod(true);
  return (select count(*) from private.reports where status = 'new');
end $$;
create or replace function public.admin_dismiss_report(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_mod(true);
  update private.reports set status = 'dismissed' where id = p_id;
  if not found then raise exception 'report_missing'; end if;
end $$;
-- Ostrzeżenia wygasają po 90 dniach: do bana (4.) liczą się tylko świeże
-- (zdjęcie bana i przyjęte odwołanie zerują je: cleared_at)
alter table private.warnings add column if not exists cleared_at timestamptz;
create or replace function public.admin_warn(p_user uuid, p_reason text, p_report bigint) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_by text := private.need_mod(true);
  v_n integer;
begin
  if v_reason is null or length(v_reason) > 300 then raise exception 'warn_reason'; end if;
  if private.protected(p_user, v_by) then raise exception 'cannot_ban_admin'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if private.is_banned(p_user) then raise exception 'already_banned'; end if;
  v_n := (select count(*) from private.warnings where user_id = p_user and created_at > now() - interval '90 days' and cleared_at is null) + 1;
  update public.profiles set warnings = v_n where id = p_user;
  insert into private.warnings (user_id, num, reason) values (p_user, v_n, v_reason);
  if v_n >= 4 then
    update public.profiles set banned_at = now(), banned_until = null, ban_reason = v_reason where id = p_user;
    delete from private.presence where user_id = p_user;
  end if;
  if p_report is not null then update private.reports set status = case when v_n >= 4 then 'banned' else 'warned' end where id = p_report; end if;
  return json_build_object('warnings', v_n, 'banned', v_n >= 4);
end $$;
-- Liczba świeżych ostrzeżeń dla gracza i panelu
create or replace function private.active_warnings(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from private.warnings where user_id = p_user and created_at > now() - interval '90 days' and cleared_at is null;
$$;
revoke all on function private.active_warnings(uuid) from public, anon, authenticated;
drop function if exists public.admin_ban(uuid, text, bigint);
create or replace function public.admin_ban(p_user uuid, p_reason text, p_report bigint, p_days integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_by text := private.need_mod(false);
begin
  if v_reason is null or length(v_reason) > 300 then raise exception 'warn_reason'; end if;
  if p_days is not null and (p_days < 1 or p_days > 365) then raise exception 'ban_days'; end if;
  if private.protected(p_user, v_by) then raise exception 'cannot_ban_admin'; end if;
  if private.is_banned(p_user) then raise exception 'already_banned'; end if;
  update public.profiles set banned_at = now(), ban_reason = v_reason, banned_until = case when p_days is null then null else now() + make_interval(days => p_days) end where id = p_user;
  if not found then raise exception 'player_missing'; end if;
  delete from private.presence where user_id = p_user;
  if p_report is not null then update private.reports set status = 'banned' where id = p_report; end if;
end $$;
create or replace function public.admin_unban(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_mod(false);
  update public.profiles set banned_at = null, banned_until = null, ban_reason = null, warnings = 0 where id = p_user;
  if not found then raise exception 'player_missing'; end if;
  update private.warnings set seen_at = coalesce(seen_at, now()), cleared_at = coalesce(cleared_at, now()) where user_id = p_user;
  update private.appeals set status = 'accepted', answered_at = coalesce(answered_at, now()) where user_id = p_user and status = 'open';
end $$;
create or replace function public.admin_list_banned()
returns table (id uuid, nick text, num bigint, banned_at timestamptz, ban_reason text, warnings integer)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_mod(false);
  return query select p.id, p.nick, p.num::bigint, p.banned_at, p.ban_reason || case when p.banned_until is not null then ' (do ' || to_char(p.banned_until at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || ')' else '' end,
    private.active_warnings(p.id)
    from public.profiles p where private.is_banned(p.id) order by p.banned_at desc;
end $$;
-- Wyciszenie czatu (znajomi i party): minuty, 0 = koniec; pomocnik najwyżej 24 godziny
create or replace function public.admin_mute(p_user uuid, p_minutes integer) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.need_mod(true); v_until timestamptz;
begin
  if p_minutes is null or p_minutes < 0 or p_minutes > 525600 or (v_by = 'helper' and p_minutes > 1440) then raise exception 'mute_minutes'; end if;
  if private.protected(p_user, v_by) then raise exception 'cannot_ban_admin'; end if;
  v_until := case when p_minutes = 0 then null else now() + make_interval(mins => p_minutes) end;
  update public.profiles set muted_until = v_until where id = p_user;
  if not found then raise exception 'player_missing'; end if;
  return v_until;
end $$;
create or replace function public.admin_find_players(p_q text)
returns table (id uuid, num bigint, nick text, email text, created_at timestamptz, founder boolean, playtime_min integer, launches integer,
  warnings integer, banned boolean, ban_reason text, coins integer, bio text, fav_server text)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := trim(coalesce(p_q, ''));
  like_q text := '%' || replace(replace(replace(trim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_admin boolean := private.need_mod(true) = 'admin';
begin
  -- moderator i pomocnik nie widzą e-maili ani coinsów
  return query
    select p.id, p.num, p.nick, case when v_admin then u.email::text end, p.created_at, p.founder, p.playtime_min, p.launches, private.active_warnings(p.id), private.is_banned(p.id), p.ban_reason,
      case when v_admin then p.coins end, p.bio, p.fav_server
    from public.profiles p join auth.users u on u.id = p.id
    where q = ''
       or (q ~* '^(MIB-)?[0-9]{1,12}$' and p.num = regexp_replace(upper(q), '^MIB-', '')::bigint)
       or p.nick ilike like_q or (v_admin and u.email ilike like_q)
    order by p.num desc limit 20;
end $$;
create or replace function public.admin_clear_card(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_mod(false);
  update public.profiles set bio = null, fav_server = null where id = p_user;
  if not found then raise exception 'player_missing'; end if;
end $$;

-- Gracz oczami admina: rola, twórca, wyciszenie, ban czasowy, świeże ostrzeżenia, saldo, przedmioty, lista życzeń, sesje
create or replace function public.admin_player_view(p_user uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_admin boolean := private.need_mod(true) = 'admin'; p public.profiles;
begin
  select * into p from public.profiles where id = p_user;
  if not found then raise exception 'player_missing'; end if;
  return json_build_object('nick', p.nick, 'num', p.num, 'role', private.staff_role(p.id), 'creator', p.creator, 'muted_until', case when p.muted_until > now() then p.muted_until end,
    'banned', private.is_banned(p.id), 'banned_until', p.banned_until, 'warnings', private.active_warnings(p.id), 'bio', p.bio, 'fav_server', p.fav_server,
    'coins', case when v_admin then p.coins end, 'equipped', p.equipped, 'pet', p.pet,
    'owned', (select count(*) from public.owned_cosmetics where user_id = p.id), 'friends', (select count(*) from private.friends where accepted and (from_id = p.id or to_id = p.id)),
    'wishlist', (select coalesce(json_agg(c.name order by w.created_at desc), '[]'::json) from private.wishlist w join public.cosmetics c on c.id = w.cosmetic_id where w.user_id = p.id),
    'sessions', case when v_admin then (select count(*) from auth.sessions where user_id = p.id) end,
    'appeal', (select json_build_object('id', a.id, 'body', a.body, 'status', a.status, 'created_at', a.created_at) from private.appeals a where a.user_id = p.id order by a.id desc limit 1),
    'playtime_min', p.playtime_min, 'created_at', p.created_at);
end $$;

-- Odwołania od bana: jedno otwarte naraz, po odrzuceniu następne po 7 dniach; przyjęcie zdejmuje bana
create table if not exists private.appeals (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (length(body) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'accepted', 'rejected')),
  answer text check (answer is null or length(answer) <= 500),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create or replace function public.ban_appeal(p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_body text := btrim(regexp_replace(coalesce(p_body, ''), '[[:cntrl:]]+', ' ', 'g')); v_id bigint;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not private.is_banned(v_me) then raise exception 'not_banned'; end if;
  if length(v_body) < 10 or length(v_body) > 1000 then raise exception 'appeal_length'; end if;
  if exists (select 1 from private.appeals where user_id = v_me and status = 'open') then raise exception 'appeal_open'; end if;
  if exists (select 1 from private.appeals where user_id = v_me and status = 'rejected' and answered_at > now() - interval '7 days') then raise exception 'appeal_wait'; end if;
  insert into private.appeals (user_id, body) values (v_me, v_body) returning id into v_id;
  return v_id;
end $$;
create or replace function public.my_appeal() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('id', a.id, 'status', a.status, 'answer', a.answer, 'created_at', a.created_at, 'answered_at', a.answered_at)
  from private.appeals a where a.user_id = (select auth.uid()) order by a.id desc limit 1;
$$;
create or replace function public.admin_appeals(p_open boolean default true)
returns table (id bigint, user_id uuid, nick text, num bigint, ban_reason text, body text, status text, answer text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_mod(false);
  return query select a.id, p.id, p.nick, p.num, p.ban_reason, a.body, a.status, a.answer, a.created_at
    from private.appeals a join public.profiles p on p.id = a.user_id where (not coalesce(p_open, true) or a.status = 'open') order by a.status = 'open' desc, a.id desc limit 100;
end $$;
create or replace function public.admin_answer_appeal(p_id bigint, p_accept boolean, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  perform private.need_mod(false);
  update private.appeals set status = case when p_accept then 'accepted' else 'rejected' end, answer = nullif(left(btrim(coalesce(p_answer, '')), 500), ''), answered_at = now()
    where id = p_id and status = 'open' returning user_id into v_user;
  if v_user is null then raise exception 'appeal_missing'; end if;
  if p_accept then
    update public.profiles set banned_at = null, banned_until = null, ban_reason = null, warnings = 0 where id = v_user;
    update private.warnings set seen_at = coalesce(seen_at, now()), cleared_at = coalesce(cleared_at, now()) where user_id = v_user;
  end if;
end $$;

-- Wiadomość od administracji do jednego gracza: okno w launcherze i powiadomienie w grze
create table if not exists private.staff_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  body text not null check (length(body) between 1 and 1000),
  by_user uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create or replace function public.admin_message(p_user uuid, p_title text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.need_mod(false);
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'player_missing'; end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null or nullif(btrim(coalesce(p_body, '')), '') is null then raise exception 'message_empty'; end if;
  insert into private.staff_messages (user_id, title, body, by_user) values (p_user, left(btrim(p_title), 80), left(btrim(p_body), 1000), auth.uid()) returning id into v_id;
  return v_id;
end $$;
create or replace function public.my_staff_messages() returns table (id bigint, title text, body text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, m.title, m.body, m.created_at from private.staff_messages m where m.user_id = (select auth.uid()) and m.read_at is null order by m.id;
$$;
create or replace function public.staff_message_read(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  update private.staff_messages set read_at = now() where id = p_id and user_id = (select auth.uid()) and read_at is null;
$$;

-- Komunikat do wszystkich, którzy mają teraz włączony launcher (np. „Prace za 5 minut”): okienko i powiadomienie w grze
create table if not exists private.broadcasts (
  id bigint generated always as identity primary key,
  body text not null check (length(body) between 1 and 200),
  until timestamptz not null,
  created_at timestamptz not null default now()
);
create or replace function public.admin_broadcast(p_body text, p_minutes integer) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.need_admin();
  if nullif(btrim(coalesce(p_body, '')), '') is null or length(btrim(p_body)) > 200 then raise exception 'message_long'; end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 1440 then raise exception 'broadcast_minutes'; end if;
  insert into private.broadcasts (body, until) values (btrim(p_body), now() + make_interval(mins => p_minutes)) returning id into v_id;
  return v_id;
end $$;
create or replace function public.admin_end_broadcast() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  update private.broadcasts set until = now() where until > now();
end $$;
create or replace function public.live_broadcast() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('id', b.id, 'body', b.body, 'until', b.until) from private.broadcasts b where b.until > now() order by b.id desc limit 1;
$$;
grant execute on function public.live_broadcast() to anon, authenticated;

-- Moderacja nazw: imiona petów i nazwy zestawów (panel sprawdza filtrem przekleństw), „Wyczyść” zmienia je na domyślne
create or replace function public.admin_names() returns table (kind text, id text, user_id uuid, nick text, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_mod(false);
  return query
    select 'pet'::text, p.id::text, p.id, p.nick, p.pet ->> 'name' from public.profiles p where coalesce(p.pet ->> 'name', '') <> ''
    union all
    select 'outfit'::text, o.id::text, p.id, p.nick, o.name from private.outfits o join public.profiles p on p.id = o.user_id
    order by 4 limit 1000;
end $$;
create or replace function public.admin_clear_name(p_kind text, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_mod(false);
  if p_kind = 'pet' then update public.profiles set pet = coalesce(pet, '{}'::jsonb) || '{"name": ""}'::jsonb where id = p_id::uuid;
  elsif p_kind = 'outfit' then update private.outfits set name = 'Zestaw ' || id where id = p_id::bigint;
  else raise exception 'name_kind'; end if;
  if not found then raise exception 'name_missing'; end if;
end $$;

-- Wersje launchera i systemy: losowy numer instalacji (jak przy raportach błędów), wersja i system, raz na uruchomienie
create table if not exists private.launcher_installs (
  install text primary key check (install ~ '^[0-9a-f]{16}$'),
  version text not null check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  os text not null check (os in ('win32', 'darwin', 'linux')),
  seen_at timestamptz not null default now()
);
create or replace function public.launcher_hello(p_install text, p_version text, p_os text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_install !~ '^[0-9a-f]{16}$' or p_version !~ '^[0-9]+\.[0-9]+\.[0-9]+$' or p_os not in ('win32', 'darwin', 'linux') then return; end if;
  insert into private.launcher_installs (install, version, os) values (p_install, p_version, p_os)
    on conflict (install) do update set version = excluded.version, os = excluded.os, seen_at = now();
end $$;
revoke all on function public.launcher_hello(text, text, text) from public;
grant execute on function public.launcher_hello(text, text, text) to anon, authenticated;
create or replace function public.admin_launcher_stats() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return json_build_object(
    'total', (select count(*) from private.launcher_installs where seen_at > now() - interval '30 days'),
    'versions', coalesce((select json_agg(x order by x.n desc) from (select version, count(*) as n from private.launcher_installs where seen_at > now() - interval '30 days' group by version) x), '[]'::json),
    'systems', coalesce((select json_agg(x order by x.n desc) from (select os, count(*) as n from private.launcher_installs where seen_at > now() - interval '30 days' group by os) x), '[]'::json));
end $$;

-- Zwrot zakupu: coinsy wracają, przedmiot znika (zakup dla siebie) albo nieodebrany prezent znika; raz na wpis
alter table private.coin_log add column if not exists refunded_at timestamptz;
alter table private.coin_log drop constraint if exists coin_log_kind_check;
alter table private.coin_log add constraint coin_log_kind_check check (kind in ('admin', 'buy', 'gift', 'offer', 'daily', 'theme', 'advent', 'code', 'refund'));
create or replace function public.admin_refund(p_log bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare l private.coin_log; v integer;
begin
  perform private.need_admin();
  select * into l from private.coin_log where id = p_log for update;
  if not found or l.kind not in ('buy', 'gift') or l.delta >= 0 then raise exception 'refund_invalid'; end if;
  if l.refunded_at is not null then raise exception 'refund_done'; end if;
  if l.kind = 'buy' then
    delete from public.owned_cosmetics where user_id = l.user_id and cosmetic_id = l.item and source = 'shop';
    update public.profiles set equipped = (select coalesce(jsonb_object_agg(k, e.value), '{}'::jsonb) from jsonb_each(equipped) e(k, value) where e.value #>> '{}' <> l.item) where id = l.user_id;
  else
    delete from private.gifts where id = (select g.id from private.gifts g where g.from_user = l.user_id and g.user_id = l.to_user and g.cosmetic_id = l.item and g.claimed_at is null order by g.id desc limit 1);
    if not found then raise exception 'refund_claimed'; end if;
  end if;
  update public.profiles set coins = coins - l.delta where id = l.user_id returning coins into v;
  update private.coin_log set refunded_at = now() where id = l.id;
  insert into private.coin_log (user_id, delta, balance, reason, kind, item, by_admin) values (l.user_id, -l.delta, v, 'Zwrot: ' || coalesce(l.reason, l.item), 'refund', l.item, auth.uid());
  return v;
end $$;

-- Rabaty na rodzaj przedmiotów (tabela i liczenie ceny w sekcji sklepu 1.2.0)
create or replace function public.admin_save_discount(p_kind text, p_percent integer, p_ends timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.need_admin();
  if p_ends is null or p_ends <= now() then raise exception 'discount_end'; end if;
  insert into private.discounts (kind, percent, ends_at) values (p_kind, p_percent, p_ends) returning id into v_id;
  return v_id;
exception when check_violation then raise exception 'discount_invalid';
end $$;
create or replace function public.admin_discounts() returns table (id bigint, kind text, percent integer, ends_at timestamptz, active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return query select d.id, d.kind, d.percent, d.ends_at, d.ends_at > now() from private.discounts d order by d.ends_at > now() desc, d.ends_at desc limit 50;
end $$;
create or replace function public.admin_delete_discount(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from private.discounts where id = p_id;
end $$;

revoke all on function public.ban_appeal(text), public.my_appeal(), public.my_staff_messages(), public.staff_message_read(bigint) from public, anon;
grant execute on function public.ban_appeal(text), public.my_appeal(), public.my_staff_messages(), public.staff_message_read(bigint) to authenticated;

-- ===== Mody i launcher (od 1.2.0) =====
-- Minimalna wersja launchera (app_config 'min_version', x.y.z): starszy launcher pokazuje okno aktualizacji bez „Później”
-- i nie uruchamia gry. Pusta wartość usuwa wymóg.
alter table public.app_config drop constraint if exists app_config_key_check;
alter table public.app_config add constraint app_config_key_check check (key in ('shop_url', 'min_version'));
create or replace function public.admin_set_config(p_key text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := trim(coalesce(p_value, ''));
begin
  perform private.need_admin();
  if p_key is null or p_key not in ('shop_url', 'min_version') then raise exception 'config_key'; end if;
  if v = '' then
    delete from public.app_config where key = p_key;
    return;
  end if;
  if p_key = 'min_version' then
    if v !~ '^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$' then raise exception 'min_version_invalid'; end if;
  elsif length(v) > 300 or v !~ '^https://[^\s<>"''/]+\.[^\s<>"'']+$' then raise exception 'shop_url_invalid'; end if;
  insert into public.app_config (key, value) values (p_key, v)
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- Zdalna lista złych modów: mody, które psują grę albo są niebezpieczne. Launcher przed GRAJ wyłącza pasujące pliki (.disabled)
-- i pokazuje powód. mod_id = id z fabric.mod.json / mcmod.info; game = wersja gry albo jej początek ('1.21' = 1.21 i 1.21.x,
-- pusta = wszystkie); below = złe są wersje moda niższe od tej (pusta = wszystkie wersje). Czytają wszyscy, także bez logowania.
create table if not exists public.bad_mods (
  id bigserial primary key,
  mod_id text not null check (mod_id ~ '^[a-z0-9_.-]{1,64}$'),
  game text check (game is null or game ~ '^[0-9]+(\.[0-9]+){0,2}$'),
  below text check (below is null or below ~ '^[0-9A-Za-z.+_-]{1,40}$'),
  reason text not null check (length(reason) between 3 and 200),
  created_at timestamptz not null default now()
);
alter table public.bad_mods enable row level security;
revoke all on public.bad_mods from public, anon, authenticated;
grant select on public.bad_mods to anon, authenticated;
drop policy if exists bad_mods_read on public.bad_mods;
create policy bad_mods_read on public.bad_mods for select to anon, authenticated using (true);
create or replace function public.admin_save_bad_mod(p_id bigint, p_mod text, p_game text, p_below text, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.need_admin();
  if p_id is null then
    insert into public.bad_mods (mod_id, game, below, reason)
      values (lower(trim(p_mod)), nullif(trim(coalesce(p_game, '')), ''), nullif(trim(coalesce(p_below, '')), ''), trim(coalesce(p_reason, '')))
      returning id into v_id;
  else
    update public.bad_mods set mod_id = lower(trim(p_mod)), game = nullif(trim(coalesce(p_game, '')), ''), below = nullif(trim(coalesce(p_below, '')), ''),
      reason = trim(coalesce(p_reason, '')) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'bad_mod_missing'; end if;
  end if;
  return v_id;
exception when check_violation or not_null_violation then raise exception 'bad_mod_invalid';
end $$;
create or replace function public.admin_delete_bad_mod(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from public.bad_mods where id = p_id;
end $$;

-- Oceny modów od graczy MiB (1–5 gwiazdek, jedna na gracza i mod z Modrinth; 0 albo null usuwa ocenę). Średnie widzą wszyscy.
create table if not exists private.mod_ratings (
  user_id uuid not null references public.profiles (id) on delete cascade,
  project text not null check (project ~ '^[A-Za-z0-9_.-]{1,64}$'),
  stars smallint not null check (stars between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (user_id, project)
);
create index if not exists mod_ratings_project on private.mod_ratings (project);
create or replace function public.rate_mod(p_project text, p_stars integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if p_project is null or p_project !~ '^[A-Za-z0-9_.-]{1,64}$' then raise exception 'mod_invalid'; end if;
  if coalesce(p_stars, 0) = 0 then
    delete from private.mod_ratings where user_id = v_me and project = p_project;
    return;
  end if;
  if p_stars not between 1 and 5 then raise exception 'stars_invalid'; end if;
  if not exists (select 1 from private.mod_ratings where user_id = v_me and project = p_project)
     and (select count(*) from private.mod_ratings where user_id = v_me) >= 500 then raise exception 'ratings_full'; end if;
  insert into private.mod_ratings (user_id, project, stars) values (v_me, p_project, p_stars)
    on conflict (user_id, project) do update set stars = excluded.stars, updated_at = now();
end $$;

-- Popularne wśród graczy MiB: kto zainstalował mod z MiB Hub (jeden wpis na gracza i mod), lista bez nazw graczy. Mod musi mieć
-- co najmniej 2 graczy z ostatnich 90 dni, żeby nie dało się zgadnąć, co zainstalowała jedna osoba.
create table if not exists private.mod_installs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  project text not null check (project ~ '^[A-Za-z0-9_.-]{1,64}$'),
  game text check (game is null or game ~ '^[0-9]+(\.[0-9]+){1,2}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, project)
);
create index if not exists mod_installs_recent on private.mod_installs (created_at desc);
create or replace function public.mod_installed(p_project text, p_game text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if p_project is null or p_project !~ '^[A-Za-z0-9_.-]{1,64}$' or private.is_banned(v_me) then return; end if;
  if not exists (select 1 from private.mod_installs where user_id = v_me and project = p_project)
     and (select count(*) from private.mod_installs where user_id = v_me) >= 1000 then return; end if;
  insert into private.mod_installs (user_id, project, game)
    values (v_me, p_project, case when p_game ~ '^[0-9]+(\.[0-9]+){1,2}$' then p_game end)
    on conflict (user_id, project) do update set game = excluded.game, created_at = now();
end $$;
create or replace function public.popular_mods(p_limit integer default 30) returns table (project text, n integer)
language sql stable security definer set search_path = '' as $$
  select i.project, count(*)::int from private.mod_installs i
  where i.created_at > now() - interval '90 days' and not private.is_banned(i.user_id)
  group by i.project having count(*) >= 2
  order by count(*) desc, i.project limit least(greatest(coalesce(p_limit, 30), 1), 50);
$$;
-- Oceny i gracze MiB z modem dla listy modów (najwyżej 40 naraz; wiersz dla każdego): avg i n — średnia i liczba ocen,
-- mine — moja ocena (bez logowania null), players — ilu graczy MiB zainstalowało go z MiB Hub w 90 dni. Zbanowani się nie liczą.
drop function if exists public.mod_ratings(text[]);
create function public.mod_ratings(p_projects text[]) returns table (project text, avg numeric, n integer, mine integer, players integer)
language sql stable security definer set search_path = '' as $$
  with p as (select distinct x from unnest((coalesce(p_projects, '{}'::text[]))[1:40]) x where x ~ '^[A-Za-z0-9_.-]{1,64}$')
  select p.x,
    (select round(avg(r.stars), 1) from private.mod_ratings r where r.project = p.x and not private.is_banned(r.user_id)),
    (select count(*)::int from private.mod_ratings r where r.project = p.x and not private.is_banned(r.user_id)),
    (select r.stars::int from private.mod_ratings r where r.project = p.x and r.user_id = (select auth.uid())),
    (select count(*)::int from private.mod_installs i where i.project = p.x and i.created_at > now() - interval '90 days' and not private.is_banned(i.user_id))
  from p;
$$;
revoke all on function public.rate_mod(text, integer), public.mod_installed(text, text) from public, anon;
grant execute on function public.rate_mod(text, integer), public.mod_installed(text, text) to authenticated;
revoke all on function public.mod_ratings(text[]), public.popular_mods(integer) from public;
grant execute on function public.mod_ratings(text[]), public.popular_mods(integer) to anon, authenticated;
-- ===== Emotki ze sklepu widoczne w grze (od 1.2.0) =====
-- Emotka ze sklepu to kosmetyk typu „emote” (id emote_<nazwa>) bez tekstury: ruch jest w modzie (Emotes.java) i w launcherze
-- (emotePose w lib/profile.js, podgląd w sklepie). Nie zakłada się jej — kupiona jest w kole emotek w grze (cosmetics.json,
-- pole emotes). Cenę, rzadkość i rabat zmienia się w panelu admina jak u innych przedmiotów.
insert into public.cosmetics (id, name, type, price, rarity) values
  ('emote_salute', 'Salut', 'emote', 250, 'common'),
  ('emote_heart', 'Serce', 'emote', 400, 'rare'),
  ('emote_shrug', 'Wzruszenie ramion', 'emote', 250, 'common'),
  ('emote_think', 'Myślenie', 'emote', 300, 'rare'),
  ('emote_robot', 'Robot', 'emote', 600, 'epic'),
  ('emote_laugh', 'Śmiech', 'emote', 450, 'rare')
on conflict (id) do nothing;
alter table private.discounts drop constraint if exists discounts_kind_check;
alter table private.discounts add constraint discounts_kind_check check (kind in ('all', 'cape', 'hat', 'mask', 'wings', 'aura', 'pet', 'tail', 'back', 'emote'));

-- Emotka w grze widoczna dla innych graczy MiB: ostatnia emotka gracza w private.mib_players (zgłoszenie tokenem obecności jak
-- mib_ping); launchery graczy obok pytają co 2 s, gdy w liście Tab jest ktoś z MiB. Darmowe emotki ma każdy, ze sklepu — kupione.
alter table private.mib_players add column if not exists emote text, add column if not exists emote_at timestamptz, add column if not exists emote_len integer;
create or replace function private.emote_ok(p_user uuid, p_emote text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_emote = any (array['wave', 'dance', 'clap', 'point', 'cheer', 'dab', 'take_l', 'floss', 'facepalm', 'zombie'])
    or (p_emote = any (array['salute', 'heart', 'shrug', 'think', 'robot', 'laugh'])
        and exists (select 1 from public.owned_cosmetics o where o.user_id = p_user and o.cosmetic_id = 'emote_' || p_emote));
$$;
create or replace function public.mib_emote(p_uuid uuid, p_token text, p_emote text, p_len integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m private.mib_players;
begin
  select * into m from private.mib_players where uuid = p_uuid and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found or private.is_banned(m.user_id) or not private.emote_ok(m.user_id, p_emote) then return false; end if;
  -- najwyżej jedna emotka na sekundę
  if m.emote_at is not null and m.emote_at > now() - interval '1 second' then return false; end if;
  update private.mib_players set emote = p_emote, emote_at = now(), emote_len = greatest(500, least(15000, coalesce(p_len, 5000))), seen_at = now()
    where uuid = p_uuid;
  return true;
end $$;
-- Trwające emotki podanych graczy (po UUID albo nicku jak mib_who): age — ile ms trwa, len — jak długo; bez własnej i zbanowanych
create or replace function public.mib_emotes(p_uuid uuid, p_token text, p_ids uuid[], p_names text[])
returns table (uuid uuid, name text, emote text, age integer, len integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.mib_players x where x.uuid = p_uuid and x.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')) then return; end if;
  return query
    select m.uuid, m.name, m.emote, (extract(epoch from now() - m.emote_at) * 1000)::int, m.emote_len
    from private.mib_players m
    where m.emote is not null and m.emote_at > now() - make_interval(secs => greatest(coalesce(m.emote_len, 5000), 500) / 1000.0)
      and m.uuid <> p_uuid and not private.is_banned(m.user_id)
      and (m.uuid = any ((coalesce(p_ids, '{}'::uuid[]))[1:200])
        or lower(m.name) = any (select lower(n) from unnest((coalesce(p_names, '{}'::text[]))[1:200]) n));
end $$;
-- Panel admina: emotki tylko do zmiany nazwy (ruch jest w modzie i launcherze), cena i rzadkość jak u innych przedmiotów
create or replace function public.admin_save_cosmetic(p_id text, p_name text, p_type text, p_texture text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_id !~ '^[a-z0-9_]{2,32}$' then raise exception 'cosmetic_id_invalid'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'cosmetic_name_invalid'; end if;
  if p_type = 'emote' then
    update public.cosmetics set name = trim(p_name) where id = p_id and type = 'emote';
    if not found then raise exception 'emote_new'; end if;
    return;
  end if;
  if p_type not in ('cape', 'hat', 'wings', 'aura', 'mask', 'pet', 'tail', 'back') then raise exception 'cosmetic_type_invalid'; end if;
  if p_type = 'aura' and p_id !~ '_(souls|pumpkins|ghosts|magic|snow|burst)$' then raise exception 'aura_id_invalid'; end if;
  if exists (select 1 from public.cosmetics where id = p_id and type = 'emote') then raise exception 'emote_new'; end if;
  insert into public.cosmetics (id, name, type, texture) values (p_id, trim(p_name), p_type, p_texture)
    on conflict (id) do update set name = excluded.name, type = excluded.type, texture = coalesce(excluded.texture, public.cosmetics.texture);
end $$;
revoke all on function private.emote_ok(uuid, text) from public, anon, authenticated;
revoke all on function public.mib_emote(uuid, text, text, integer), public.mib_emotes(uuid, text, uuid[], text[]) from public;
grant execute on function public.mib_emote(uuid, text, text, integer), public.mib_emotes(uuid, text, uuid[], text[]) to anon, authenticated;

-- ===== Kod serwera dla znajomych (od 1.2.2): serwer przez internet dostaje kod „MiBClient#1234” (losowe 4 cyfry, nowe przy
-- każdym starcie, ten sam adres = ten sam kod), który znajomi z MiB Client wpisują w „Dołącz do serwera” — launcher sam
-- znajduje adres i uruchamia grę. Launcher gospodarza odświeża kod co 2 minuty, po 5 minutach bez sygnału kod wygasa.
-- Sprawdzanie kodów najwyżej 15 na godzinę na konto, więc zgadywanie po kolei nic nie da; zablokowany przez gospodarza nie
-- dostanie adresu. Adres tylko w postaci, jaką daje launcher: domena e4mc albo IPv4[:port] z routera. =====
create table if not exists private.server_codes (
  code integer primary key check (code between 1000 and 9999),
  owner uuid not null unique references public.profiles (id) on delete cascade,
  address text not null check (char_length(address) between 7 and 80),
  version text not null check (version ~ '^[0-9]+\.[0-9]+(\.[0-9]+)?$'),
  seen_at timestamptz not null default now()
);
create table if not exists private.server_code_lookups (
  user_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists server_code_lookups_user on private.server_code_lookups (user_id, at);
create or replace function public.server_code_open(p_address text, p_version text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); a text := lower(btrim(coalesce(p_address, ''))); v integer; tries integer := 0; h inet; pt integer;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if a ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}(:[0-9]{1,5})?$' then
    -- adres z routera: tylko publiczny (nie sieć domowa, nie CGNAT) i port 1–65535
    begin h := split_part(a, ':', 1)::inet; exception when others then raise exception 'server_address_invalid'; end;
    pt := coalesce(nullif(split_part(a, ':', 2), '')::integer, 25565);
    if pt not between 1 and 65535 or h << any (array['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16', '224.0.0.0/3']::inet[]) then
      raise exception 'server_address_invalid';
    end if;
  elsif a !~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.e4mc\.link$' then raise exception 'server_address_invalid';
  end if;
  if coalesce(p_version, '') !~ '^[0-9]+\.[0-9]+(\.[0-9]+)?$' then raise exception 'version_invalid'; end if;
  delete from private.server_codes where seen_at < now() - interval '5 minutes';
  select code into v from private.server_codes where owner = v_me and address = a;
  if v is not null then
    update private.server_codes set version = p_version, seen_at = now() where code = v;
    return v;
  end if;
  delete from private.server_codes where owner = v_me;
  loop
    v := 1000 + floor(random() * 9000)::integer;
    begin
      insert into private.server_codes (code, owner, address, version) values (v, v_me, a, p_version);
      return v;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 40 then raise exception 'server_codes_full'; end if;
    end;
  end loop;
end $$;
create or replace function public.server_code_ping() returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  update private.server_codes set seen_at = now() where owner = v_me and not private.is_banned(v_me);
  return found;
end $$;
create or replace function public.server_code_close() returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  delete from private.server_codes where owner = v_me;
end $$;
create or replace function public.server_code_join(p_code integer) returns json
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); r record;
begin
  if v_me is null then raise exception 'not_logged_in'; end if;
  if not exists (select 1 from public.profiles where id = v_me) then raise exception 'no_profile'; end if;
  if private.is_banned(v_me) then raise exception 'banned'; end if;
  if (select count(*) from private.server_code_lookups where user_id = v_me and at > now() - interval '1 hour') >= 15 then raise exception 'rate_limited'; end if;
  insert into private.server_code_lookups (user_id) values (v_me);
  delete from private.server_code_lookups where at < now() - interval '1 day';
  select c.address, c.version, c.owner, p.nick into r from private.server_codes c join public.profiles p on p.id = c.owner
    where c.code = p_code and c.seen_at > now() - interval '5 minutes';
  if not found or private.is_banned(r.owner) or exists (select 1 from private.blocks b where b.user_id = r.owner and b.blocked_id = v_me) then
    raise exception 'server_code_missing';
  end if;
  return json_build_object('address', r.address, 'version', r.version, 'host', r.nick, 'mine', r.owner = v_me);
end $$;
revoke all on function public.server_code_open(text, text), public.server_code_ping(), public.server_code_close(), public.server_code_join(integer) from public, anon;
grant execute on function public.server_code_open(text, text), public.server_code_ping(), public.server_code_close(), public.server_code_join(integer) to authenticated;

-- funkcje pomocnicze bez wcześniejszego odebrania praw (i tak niedostępne — schemat private jest zamknięty; test bezpieczeństwa
-- w test/sql/schema.test.sql pilnuje, żeby żadna funkcja z private nie była dostępna dla anon/authenticated)
revoke all on function private.ver_num(text), private.sync_admins(), private.admins_from_mc() from public, anon, authenticated;

-- panel admina: wywołać może każdy zalogowany, ale każda funkcja sama sprawdza, czy to admin
revoke all on function private.need_admin() from public, anon, authenticated;
revoke all on function private.random_code() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.admin_status() from public, anon, authenticated;
grant execute on function public.admin_status() to authenticated;
revoke all on function public.admin_unlock(text, text) from public, anon, authenticated;
grant execute on function public.admin_unlock(text, text) to authenticated;
revoke all on function private.session_id() from public, anon, authenticated;
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'admin\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
