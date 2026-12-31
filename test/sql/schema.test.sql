-- Testy supabase/schema.sql. Każdy błąd kończy run.sh (ON_ERROR_STOP).
\set u1 '11111111-1111-1111-1111-111111111111'
\set u2 '22222222-2222-2222-2222-222222222222'

-- Oczekiwany wyjątek: uruchamia SQL i sprawdza treść błędu
create function pg_temp.expect_error(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected error % but statement succeeded: %', p_msg, p_sql;
exception when others then
  if sqlerrm not like '%' || p_msg || '%' then raise exception 'expected % got %', p_msg, sqlerrm; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;

-- Rejestracja tworzy profil, pierwszy jest Założycielem
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values (:'u1', 'a@test.pl', 'x', '{"nick":"Gracz_1"}');
do $$ begin
  assert (select num from public.profiles where nick = 'Gracz_1') = 1, 'num 1';
  assert (select founder from public.profiles where nick = 'Gracz_1'), 'founder';
end $$;
select pg_temp.expect_error($q$insert into auth.users (email, raw_user_meta_data) values ('b@test.pl', '{"nick":"GRACZ_1"}')$q$, 'nick_taken');
select pg_temp.expect_error($q$insert into auth.users (email, raw_user_meta_data) values ('c@test.pl', '{"nick":"Łukasz"}')$q$, 'nick_invalid');
select pg_temp.expect_error($q$insert into auth.users (email, raw_user_meta_data) values ('d@test.pl', '{}')$q$, 'nick_invalid');
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values (:'u2', 'b@test.pl', 'x', '{"nick":"Drugi"}');
do $$ begin
  assert (select num from public.profiles where nick = 'Drugi') = 2, 'num 2 (nieudane rejestracje nie mogą zostawić profilu)';
end $$;
-- ponowne uruchomienie schematu, gdy profile już są: adminem zostaje konto MIB-000002 (tu: Drugi)
\i ../../supabase/schema.sql
\i ../../supabase/schema.sql
do $$ begin
  assert (select count(*) from private.admins) = 1, 'jeden admin';
  assert exists (select 1 from private.admins where user_id = '22222222-2222-2222-2222-222222222222'), 'adminem jest konto MIB-000002';
end $$;

set role anon;
do $$ begin
  assert not public.nick_available('gracz_1'), 'nick zajęty';
  assert public.nick_available('wolny'), 'nick wolny';
end $$;
select pg_temp.expect_error($q$select count(*) from public.profiles$q$, 'permission denied');
select pg_temp.expect_error($q$select public.redeem_code('X')$q$, 'permission denied');
reset role;

-- Uprawnienia zalogowanego gracza
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.expect_error($q$update public.profiles set nick = 'Inny'$q$, 'permission denied');
select pg_temp.expect_error($q$update public.profiles set founder = true$q$, 'permission denied');
select pg_temp.expect_error($q$insert into public.owned_cosmetics (user_id, cosmetic_id) values (auth.uid(), 'x')$q$, 'permission denied');
update public.profiles set settings = '{"ram":4096}', settings_updated_at = 5;
select pg_temp.expect_error($q$update public.profiles set settings = jsonb_build_object('x', repeat('a', 20000))$q$, 'check constraint');
do $$ begin
  assert (select count(*) from public.profiles) = 1, 'widzi tylko swój profil';
  assert (select settings->>'ram' from public.profiles) = '4096', 'zapis ustawień';
end $$;
reset role;

-- Kody prezentowe
insert into public.cosmetics (id, name) values ('cape_start', 'Peleryna Start'), ('cape_two', 'Peleryna Dwa');
insert into private.gift_codes (code, cosmetic_id, max_uses) values ('TEST', 'cape_start', 1), ('MULTI', 'cape_two', 5);
insert into private.gift_codes (code, cosmetic_id, expires_at) values ('OLD', 'cape_two', now() - interval '1 day');
select pg_temp.expect_error($q$insert into private.gift_codes (code, cosmetic_id) values ('lower', 'cape_two')$q$, 'check constraint');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (public.redeem_code(' test ') ->> 'name') = 'Peleryna Start', 'kod działa';
  assert (select count(*) from public.owned_cosmetics) = 1, 'kosmetyk na profilu';
  assert (public.redeem_code('MULTI') ->> 'cosmetic_id') = 'cape_two', 'kod wielorazowy';
end $$;
select pg_temp.expect_error($q$select public.redeem_code('MULTI')$q$, 'code_already_used');
select pg_temp.expect_error($q$select public.redeem_code('NOPE')$q$, 'code_invalid');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.expect_error($q$select public.redeem_code('TEST')$q$, 'code_used_up');
select pg_temp.expect_error($q$select public.redeem_code('OLD')$q$, 'code_expired');
do $$ begin assert (select count(*) from public.owned_cosmetics) = 0, 'drugi gracz nie widzi cudzych kosmetyków'; end $$;
reset role;

-- Zakładanie kosmetyków: tylko własne, tylko pasujący typ, zdejmowanie
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (public.equip_cosmetic('cape', 'cape_start') ->> 'cape') = 'cape_start', 'zakładanie peleryny';
  assert (select equipped ->> 'cape' from public.profiles) = 'cape_start', 'zapisane na profilu';
  assert (public.equip_cosmetic('cape', 'cape_two') ->> 'cape') = 'cape_two', 'zmiana peleryny';
  assert (public.equip_cosmetic('cape', null) ->> 'cape') is null, 'zdejmowanie';
end $$;
select pg_temp.expect_error($q$select public.equip_cosmetic('hat', 'cape_two')$q$, 'not_owned');
select pg_temp.expect_error($q$select public.equip_cosmetic('cape', 'nie_ma')$q$, 'not_owned');
select pg_temp.expect_error($q$select public.equip_cosmetic('xyz', null)$q$, 'cosmetic_type_invalid');
reset role;
-- aura (od 0.22.0): kosmetyki na Halloween są w bazie po wczytaniu schematu
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('11111111-1111-1111-1111-111111111111', 'halloween_aura_ghosts');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (public.equip_cosmetic('aura', 'halloween_aura_ghosts') ->> 'aura') = 'halloween_aura_ghosts', 'zakładanie aury';
  assert (public.equip_cosmetic('aura', null) ->> 'aura') is null, 'zdejmowanie aury';
end $$;
select pg_temp.expect_error($q$select public.equip_cosmetic('aura', 'cape_two')$q$, 'not_owned');
reset role;
delete from public.owned_cosmetics where cosmetic_id = 'halloween_aura_ghosts';
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.expect_error($q$update public.profiles set equipped = '{"cape":"cape_two"}'$q$, 'permission denied');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.expect_error($q$select public.equip_cosmetic('cape', 'cape_start')$q$, 'not_owned');
reset role;

-- Kod odzyskiwania i reset hasła
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.set_recovery_code('K7QM-2XPA-9TFD-W4HN');
select pg_temp.expect_error($q$select public.set_recovery_code('ABC')$q$, 'code_format');
reset role;
insert into auth.sessions (user_id) values (:'u1'), (:'u1');
select encrypted_password as old_pw from auth.users where id = :'u1' \gset
set role anon;
do $$ begin
  assert public.reset_password_with_code('A@test.pl ', 'k7qm2xpa9tfdw4hn', 'nowehaslo1'), 'reset działa (wielkość liter e-maila, kod małymi literami)';
end $$;
reset role;
do $$ begin
  assert (select count(*) from auth.sessions where user_id = '11111111-1111-1111-1111-111111111111') = 0, 'sesje usunięte';
  assert (select encrypted_password from auth.users where email = 'a@test.pl') = extensions.crypt('nowehaslo1', (select encrypted_password from auth.users where email = 'a@test.pl')), 'nowe hasło (bcrypt)';
  assert not exists (select 1 from private.recovery where user_id = '11111111-1111-1111-1111-111111111111'), 'kod zużyty';
end $$;
set role anon;
do $$ begin
  assert not public.reset_password_with_code('a@test.pl', 'K7QM2XPA9TFDW4HN', 'innehaslo1'), 'zużyty kod nie działa';
end $$;
select pg_temp.expect_error($q$select public.reset_password_with_code('a@test.pl', 'x', 'krotkie')$q$, 'weak_password');
do $$ begin
  for i in 1..5 loop
    assert not public.reset_password_with_code('b@test.pl', 'ZZZZZZZZZZZZZZZZ', 'haslohaslo'), 'zła próba';
  end loop;
end $$;
select pg_temp.expect_error($q$select public.reset_password_with_code('b@test.pl', 'ZZZZZZZZZZZZZZZZ', 'haslohaslo')$q$, 'reset_locked');
do $$ begin
  assert not public.reset_password_with_code(repeat('x', 400) || '@test.pl', 'ZZZZZZZZZZZZZZZZ', 'haslohaslo'), 'za długi e-mail';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from private.reset_attempts where length(email) > 320), 'za długi e-mail nie jest zapisywany';
end $$;
-- licznik prób zeruje się po dobie
update private.reset_attempts set fails = 4, locked_until = null, last_at = now() - interval '2 days' where email = 'b@test.pl';
set role anon;
do $$ begin
  assert not public.reset_password_with_code('b@test.pl', 'ZZZZZZZZZZZZZZZZ', 'haslohaslo'), 'zła próba po dobie';
end $$;
reset role;
do $$ begin
  assert (select fails from private.reset_attempts where email = 'b@test.pl') = 1, 'licznik od nowa po dobie';
end $$;
set role anon;
reset role;

-- Statystyki
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.add_play_session('1.8.9', 5000);
select public.add_play_session('1.8.9', 30);
do $$ begin
  assert (select playtime_min from public.profiles) = 1470, 'czas przycięty do 1440 + 30';
  assert (select launches from public.profiles) = 2, 'uruchomienia';
  assert (select (version_stats -> '1.8.9' ->> 'runs')::int from public.profiles) = 2, 'statystyki wersji';
end $$;

-- Konto bez profilu (założone przed uruchomieniem schematu): gracz dokańcza profil sam
reset role;
delete from public.profiles where id = '22222222-2222-2222-2222-222222222222';
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.expect_error($q$select public.create_my_profile('Gracz_1')$q$, 'nick_taken');
select pg_temp.expect_error($q$select public.create_my_profile('zły nick')$q$, 'nick_invalid');
select public.create_my_profile('Drugi_Nowy');
do $$ begin
  assert (select nick from public.profiles) = 'Drugi_Nowy', 'profil dokończony';
  assert (select num from public.profiles) = 3, 'kolejny numer';
end $$;
select pg_temp.expect_error($q$select public.create_my_profile('Trzeci')$q$, 'profile_exists');
reset role;
set role anon;
select pg_temp.expect_error($q$select public.create_my_profile('Anonim')$q$, 'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

-- ===== Panel admina =====
reset role;
\i ../../supabase/schema.sql
do $$ begin
  assert (select count(*) from private.admins) = 1 and exists (select 1 from private.admins where user_id = '22222222-2222-2222-2222-222222222222'), 'ponowne uruchomienie nie zmienia admina';
end $$;
set role anon;
select pg_temp.expect_error($q$select public.admin_stats()$q$, 'permission denied');
select pg_temp.expect_error($q$select public.is_admin()$q$, 'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin assert not public.is_admin(), 'zwykły gracz nie jest adminem'; end $$;
select pg_temp.expect_error($q$select public.admin_stats()$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_save_announcement(null, 'x', '', false, null)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_create_codes('cape_start', 1, 1, null)$q$, 'not_admin');
select pg_temp.expect_error($q$select * from public.admin_find_players('')$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_grant_all(auth.uid())$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_revoke_all(auth.uid())$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_unlock('Gracz_1', 'dddddddddddddddddddddddddddddddd')$q$, 'not_admin');

-- Pomysły graczy
select public.submit_idea('feature', '  Tryb ciemny w konsoli launchera  ');
select pg_temp.expect_error($q$select public.submit_idea('feature', 'krótko')$q$, 'idea_short');
select pg_temp.expect_error($q$select public.submit_idea('hack', 'Dłuższy pomysł gracza')$q$, 'idea_category');
select pg_temp.expect_error($q$select public.submit_idea(null, 'Dłuższy pomysł gracza')$q$, 'idea_category');
select pg_temp.expect_error($q$select public.submit_idea('bug', repeat('x', 1001))$q$, 'idea_long');
do $$ begin
  for i in 1..4 loop perform public.submit_idea('other', 'Pomysł numer ' || i || ' od gracza'); end loop;
end $$;
select pg_temp.expect_error($q$select public.submit_idea('other', 'Szósty pomysł tego dnia')$q$, 'idea_limit');
select pg_temp.expect_error($q$insert into public.ideas (user_id, category, body) values (auth.uid(), 'other', 'Wpis z pominięciem limitu')$q$, 'permission denied');
select pg_temp.expect_error($q$update public.ideas set status = 'done'$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.admin_list_ideas()$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_set_idea_status(1, 'done')$q$, 'not_admin');
do $$ begin
  assert (select count(*) from public.ideas) = 5, 'gracz widzi swoje pomysły';
  assert (select body from public.ideas order by id limit 1) = 'Tryb ciemny w konsoli launchera', 'treść bez spacji na brzegach';
  assert (select status from public.ideas order by id limit 1) = 'new', 'nowy pomysł';
end $$;
reset role;
set role anon;
select pg_temp.expect_error($q$select public.submit_idea('feature', 'Pomysł bez profilu MiB')$q$, 'permission denied');
select pg_temp.expect_error($q$select count(*) from public.ideas$q$, 'permission denied');
reset role;
-- panel admina tylko w sesji potwierdzonej przez Mojanga (0.35.0)
insert into extensions.fake_mojang values ('Drugi', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 'aaaabbbbccccddddeeeeffff00001111');
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.expect_error($q$select public.admin_unlock('Drugi', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')$q$, 'no_session');
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-000000000002';
do $$ begin
  assert not public.is_admin(), 'sesja admina bez potwierdzenia Mojanga nie ma panelu';
  assert (public.admin_status() ->> 'admin')::boolean and not (public.admin_status() ->> 'unlocked')::boolean, 'status: konto admina, sesja zablokowana';
  assert public.admin_unlock('Drugi', 'dddddddddddddddddddddddddddddddd') ->> 'error' = 'not_verified', 'bez Mojanga nie odblokuje';
  assert public.admin_unlock('Drugi', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') ->> 'error' = 'not_admin_account', 'konto Minecraft musi być kontem profilu admina';
  assert not public.is_admin(), 'nic nie odblokowane';
end $$;
select pg_temp.expect_error($q$select count(*) from private.admin_unlocks$q$, 'permission denied');
select pg_temp.expect_error($q$select public.admin_stats()$q$, 'admin_locked');
reset role;
-- (profil Drugi nie ma konta Minecraft: odblokowanie wpisane ręcznie; prawdziwe odblokowanie niżej, przy koncie ban19910k)
delete from private.hello_log; -- (pytania do Mojanga wyżej nie mieszają w teście limitu)
insert into private.admin_unlocks (session_id, user_id, until) values ('5e550000-0000-0000-0000-000000000002', :'u2', now() + interval '1 day');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin assert not public.is_admin() and not (public.admin_status() ->> 'admin')::boolean, 'ta sama sesja innego gracza nie jest adminem'; end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
declare v bigint; codes text[];
begin
  assert public.is_admin(), 'admin';
  assert (public.admin_status() ->> 'unlocked')::boolean, 'status: odblokowany';
  -- ogłoszenia
  v := public.admin_save_announcement(null, ' Turniej w sobotę ', 'Start 18:00', true, null);
  perform public.admin_save_announcement(null, 'Stare', '', false, now() - interval '1 day');
  perform public.admin_save_announcement(v, 'Turniej w niedzielę', 'Start 18:00', true, null);
  assert (select count(*) from public.admin_list_announcements()) = 2, 'admin widzi wszystkie';
  -- kosmetyki
  perform public.admin_save_cosmetic('cape_mib', 'Peleryna MiB', 'cape', 'data:image/png;base64,iVBORw0KGgo=');
  assert (select texture from public.cosmetics where id = 'cape_mib') like 'data:image/png;base64,%', 'tekstura zapisana';
  perform public.admin_save_cosmetic('cape_mib', 'Peleryna MiB 2', 'cape', null);
  assert (select texture from public.cosmetics where id = 'cape_mib') is not null, 'edycja bez tekstury jej nie kasuje';
  perform public.admin_save_cosmetic('zimowa_aura_magic', 'Zimowa magia', 'aura', null);
  assert (select type from public.cosmetics where id = 'zimowa_aura_magic') = 'aura', 'aura z ruchem w id';
  -- kody
  codes := array(select json_array_elements_text(public.admin_create_codes('cape_mib', 3, 1, 7)));
  assert array_length(codes, 1) = 3, '3 kody';
  assert codes[1] ~ '^MIB-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$', 'format kodu: ' || codes[1];
  assert (select count(*) from public.admin_list_codes() where cosmetic_id = 'cape_mib') = 3, 'lista kodów';
  -- gracze
  assert (select nick from public.admin_find_players('MIB-000001')) = 'Gracz_1', 'szukanie po ID';
  assert (select count(*) from public.admin_find_players('gracz_')) >= 1, 'szukanie po nicku';
  assert (select count(*) from public.admin_find_players('gracz_x')) = 0, '_ nie jest wildcardem';
  assert (select count(*) from public.admin_find_players('a@test')) = 1, 'szukanie po e-mailu';
  assert (select count(*) from public.admin_find_players('100%')) = 0, 'procent nie jest wildcardem';
  perform public.admin_grant('11111111-1111-1111-1111-111111111111', 'cape_mib');
  assert json_array_length(public.admin_player_cosmetics('11111111-1111-1111-1111-111111111111')) = 3, 'nadany przedmiot';
  perform public.admin_revoke('11111111-1111-1111-1111-111111111111', 'cape_mib');
  assert json_array_length(public.admin_player_cosmetics('11111111-1111-1111-1111-111111111111')) = 2, 'zabrany przedmiot';
  -- statystyki
  assert (public.admin_stats() ->> 'profiles')::int = 2, 'liczba profili';
  assert (public.admin_stats() ->> 'foundersLeft')::int = 997, 'wolne miejsca Założyciela';
  -- pomysły
  assert (select count(*) from public.ideas) = 0, 'przez tabelę admin widzi tylko swoje pomysły';
  assert public.admin_count_new_ideas() = 5, 'nowe pomysły';
  assert (select count(*) from public.admin_list_ideas()) = 5, 'admin widzi pomysły graczy';
  assert (select nick from public.admin_list_ideas() limit 1) = 'Gracz_1', 'z nickiem autora';
  assert (select num from public.admin_list_ideas() limit 1) = 1, 'z numerem MIB autora';
  perform public.admin_set_idea_status((select min(i.id) from public.admin_list_ideas() i), 'planned');
  assert public.admin_count_new_ideas() = 4, 'zmieniony status';
  assert (select status from public.admin_list_ideas() order by created_at, id limit 1) = 'planned', 'status zapisany';
  assert (select status from public.admin_list_ideas() limit 1) = 'new', 'nowe na górze listy';
  perform public.admin_delete_idea((select max(i.id) from public.admin_list_ideas() i));
  assert (select count(*) from public.admin_list_ideas()) = 4, 'usunięty pomysł';
end $$;
select pg_temp.expect_error($q$select public.admin_set_idea_status(1, 'zrobione')$q$, 'idea_status_invalid');
select pg_temp.expect_error($q$select public.admin_set_idea_status(999999, 'done')$q$, 'idea_missing');
select pg_temp.expect_error($q$select public.admin_save_cosmetic('Zła Nazwa', 'x', 'cape', null)$q$, 'cosmetic_id_invalid');
select pg_temp.expect_error($q$select public.admin_save_cosmetic('aura_bez_ruchu', 'x', 'aura', null)$q$, 'aura_id_invalid');
select pg_temp.expect_error($q$select public.admin_save_cosmetic('ok_id', 'x', 'cape', 'http://zly.link/x.png')$q$, 'check constraint');
select pg_temp.expect_error($q$select public.admin_delete_cosmetic('cape_mib')$q$, 'cosmetic_in_use');
select pg_temp.expect_error($q$select public.admin_create_codes('cape_mib', 500, 1, null)$q$, 'codes_invalid');
select pg_temp.expect_error($q$select public.admin_delete_player('22222222-2222-2222-2222-222222222222')$q$, 'cannot_delete_admin');
select pg_temp.expect_error($q$select public.delete_my_profile()$q$, 'admin_cannot_delete');
reset role;
set role anon;
do $$ begin
  assert (select count(*) from public.announcements) = 1, 'gracze widzą tylko aktualne ogłoszenia';
  assert (select title from public.announcements) = 'Turniej w niedzielę', 'edycja ogłoszenia';
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.expect_error($q$insert into public.announcements (title) values ('hack')$q$, 'permission denied');
select pg_temp.expect_error($q$update public.cosmetics set name = 'hack'$q$, 'permission denied');
do $$ begin
  assert (select count(*) from public.ideas) = 4, 'gracz widzi swoje pomysły po usunięciu jednego przez admina';
  assert (select status from public.ideas order by id limit 1) = 'planned', 'gracz widzi status nadany przez admina';
end $$;

-- Kopia modów: tylko swoja
insert into public.mod_backups (game_version, loader, mods) values ('1.20.1', 'fabric', '[{"project":"p"}]');
select pg_temp.expect_error($q$insert into public.mod_backups (game_version) values ('zły; wpis')$q$, 'check constraint');
select pg_temp.expect_error($q$insert into public.mod_backups (game_version, loader) values ('1.8.9', 'quilt')$q$, 'check constraint');
do $$ begin
  for i in 1..49 loop insert into public.mod_backups (game_version) values ('9.' || i); end loop;
end $$;
select pg_temp.expect_error($q$insert into public.mod_backups (game_version) values ('9.99')$q$, 'too_many_backups');
delete from public.mod_backups where game_version like '9.%';
reset role;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin assert (select count(*) from public.mod_backups) = 0, 'cudza kopia niewidoczna'; end $$;
select pg_temp.expect_error($q$insert into public.mod_backups (user_id, game_version) values ('11111111-1111-1111-1111-111111111111', 'x')$q$, 'row-level security');

-- Znajomi: zaproszenie po nicku i numerze, przyjęcie, obecność widoczna tylko dla znajomych
reset role;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ('44444444-4444-4444-4444-444444444444', 'z@test.pl', 'x', '{"nick":"Trzeci"}');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.expect_error($q$select public.friend_request('Nikt_Taki')$q$, 'friend_not_found');
select pg_temp.expect_error($q$select public.friend_request('gracz_1')$q$, 'friend_self');
do $$ begin
  assert public.friend_request('drugi_nowy') = 'sent', 'zaproszenie po nicku (bez wielkości liter)';
end $$;
select pg_temp.expect_error($q$select public.friend_request('Drugi_Nowy')$q$, 'friend_exists');
select public.presence_ping(true, '1.21.11', 'MC.Hypixel.net');
-- gracze MiB online (1.2.0): tylko liczby, także bez logowania
do $$ begin
  assert (public.mib_online() ->> 'online')::int >= 1 and (public.mib_online() ->> 'playing')::int >= 1, 'gracz w grze liczy się jako online';
end $$;
reset role;
set role anon;
do $$ begin
  assert (public.mib_online() ->> 'online')::int >= 1, 'licznik online bez logowania';
  assert (select count(*) from json_object_keys(public.mib_online())) = 2, 'same liczby';
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select state from public.friends_list() where nick = 'Gracz_1') = 'incoming', 'zaproszenie widać u odbiorcy';
  assert (select status from public.friends_list() where nick = 'Gracz_1') is null, 'przed przyjęciem bez obecności';
end $$;
select pg_temp.expect_error($q$select public.friend_answer('44444444-4444-4444-4444-444444444444', true)$q$, 'friend_missing');
select public.friend_answer('11111111-1111-1111-1111-111111111111', true);
do $$ begin
  assert (select state from public.friends_list() where nick = 'Gracz_1') = 'friend', 'przyjęte';
  assert (select status from public.friends_list() where nick = 'Gracz_1') = 'game', 'znajomy w grze';
  assert (select server from public.friends_list() where nick = 'Gracz_1') = 'mc.hypixel.net', 'serwer znajomego';
  assert (select version from public.friends_list() where nick = 'Gracz_1') = '1.21.11', 'wersja gry znajomego';
end $$;
-- zaproszenie po numerze MIB i przyjęcie przez wzajemne zaproszenie
reset role;
select lpad(num::text, 6, '0') as n3 from public.profiles where nick = 'Trzeci' \gset
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.friend_request('MIB-' || :'n3');
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
do $$ begin
  assert public.friend_request('Drugi_Nowy') = 'accepted', 'wzajemne zaproszenie od razu przyjmuje';
  assert (select count(*) from public.friends_list()) = 1, 'Trzeci zna tylko Drugi_Nowy';
  assert not exists (select 1 from public.friends_list() where nick = 'Gracz_1'), 'cudzych znajomych nie widać';
end $$;
reset role;
do $$ begin
  assert (select count(*) from private.friends) = 2, 'jedna para = jeden wiersz';
end $$;
-- odrzucenie, usunięcie, zły serwer w obecności
set role authenticated;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select public.friend_request('Gracz_1');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.friend_answer('44444444-4444-4444-4444-444444444444', false);
select public.presence_ping(true, '1.21.11', 'zły serwer; drop table');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select server from public.friends_list() where nick = 'Gracz_1') is null, 'zły adres serwera odrzucony';
end $$;
select public.friend_remove('44444444-4444-4444-4444-444444444444');
do $$ begin
  assert not exists (select 1 from public.friends_list() where nick = 'Trzeci'), 'znajomy usunięty';
end $$;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.presence_leave();
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select status from public.friends_list() where nick = 'Gracz_1') = 'offline', 'po zamknięciu launchera offline';
end $$;
select pg_temp.expect_error($q$select * from private.friends$q$, 'permission denied');
reset role;
set role anon;
select pg_temp.expect_error($q$select public.friend_request('Drugi_Nowy')$q$, 'permission denied');
reset role;

-- Usunięcie profilu (razem z wpisem o próbach resetu)
reset role;
insert into private.reset_attempts (email, fails) values ('a@test.pl', 2) on conflict (email) do update set fails = 2;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.delete_my_profile();
reset role;
do $$ begin
  assert not exists (select 1 from auth.users where id = '11111111-1111-1111-1111-111111111111'), 'konto usunięte';
  assert not exists (select 1 from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'profil usunięty';
  assert not exists (select 1 from public.mod_backups), 'kopia usunięta';
  assert not exists (select 1 from private.reset_attempts where email = 'a@test.pl'), 'e-mail usunięty z prób resetu';
  assert (select count(*) from public.ideas where user_id is null) = 4, 'pomysły zostają, ale bez autora';
  assert not exists (select 1 from private.friends where '11111111-1111-1111-1111-111111111111' in (from_id, to_id)), 'znajomi usuniętego konta znikają';
end $$;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select nick from public.admin_list_ideas() limit 1) is null, 'admin nie widzi nicku usuniętego konta';
end $$;
reset role;

-- Gracze MiB w grze: obecność potwierdzona przez Mojanga, peleryna tylko posiadana i założona
insert into extensions.fake_mojang values ('Gracz', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '33333333333333333333333333333333');
set role anon;
do $$ begin
  assert (public.mib_hello('Gracz', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb') ->> 'error') = 'not_verified', 'Mojang nie potwierdził';
end $$;
select pg_temp.expect_error($q$select public.mib_hello('Zły nick', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$, 'name_invalid');
select pg_temp.expect_error($q$select public.mib_hello('Gracz', 'x')$q$, 'server_id_invalid');
select pg_temp.expect_error($q$select public.mib_hello('Gracz', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$, 'server_id_invalid');
select pg_temp.expect_error($q$select count(*) from private.mib_players$q$, 'permission denied');
select public.mib_hello('Gracz', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') ->> 'token' as tok \gset
do $$ begin
  assert (select count(*) from public.mib_who(array['33333333-3333-3333-3333-333333333333']::uuid[], null)) = 1, 'gracz MiB widoczny po UUID';
  assert (select name from public.mib_who(null, array['GRACZ'])) = 'Gracz', 'po nicku, bez wielkości liter';
  assert (select count(*) from public.mib_who(array['44444444-4444-4444-4444-444444444444']::uuid[], array['ktos'])) = 0, 'inni gracze nie';
  assert (select cape from public.mib_who(null, array['Gracz'])) is null, 'bez profilu MiB bez peleryny';
  assert not public.mib_ping('33333333-3333-3333-3333-333333333333', 'zly', true), 'zły token';
end $$;
select public.mib_ping('33333333-3333-3333-3333-333333333333', :'tok', false);
do $$ begin
  assert (select count(*) from public.mib_who(null, array['Gracz'])) = 0, 'po zamknięciu gry niewidoczny';
end $$;
select public.mib_ping('33333333-3333-3333-3333-333333333333', :'tok', true);
do $$ begin
  assert (select count(*) from public.mib_who(null, array['Gracz'])) = 1, 'po sygnale znowu widoczny';
end $$;
reset role;
-- zalogowany gracz z założoną peleryną
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('22222222-2222-2222-2222-222222222222', 'cape_two') on conflict do nothing;
insert into public.cosmetics (id, name, type) values ('hat_one', 'Czapka', 'hat') on conflict do nothing;
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('22222222-2222-2222-2222-222222222222', 'hat_one') on conflict do nothing;
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('22222222-2222-2222-2222-222222222222', 'halloween_aura_magic') on conflict do nothing;
update public.profiles set equipped = '{"cape":"cape_two","hat":"hat_one","wings":"nie_ma","aura":"halloween_aura_magic"}' where id = '22222222-2222-2222-2222-222222222222';
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.mib_hello('Gracz', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') ->> 'token' as tok2 \gset
do $$ begin
  assert (select cape from public.mib_who(null, array['Gracz'])) = 'cape_two', 'peleryna gracza MiB';
  assert (select hat from public.mib_who(null, array['Gracz'])) = 'hat_one', 'czapka gracza MiB';
  assert (select wings from public.mib_who(null, array['Gracz'])) is null, 'skrzydeł nie ma';
  assert (select aura from public.mib_who(null, array['Gracz'])) = 'halloween_aura_magic', 'aura gracza MiB';
  assert not public.mib_ping('33333333-3333-3333-3333-333333333333', 'zly', true), 'stary token po ponownym zgłoszeniu nie działa';
end $$;
reset role;
delete from public.owned_cosmetics where user_id = '22222222-2222-2222-2222-222222222222' and cosmetic_id = 'cape_two';
do $$ begin
  assert (select cape from public.mib_who(null, array['Gracz'])) is null, 'zabrana peleryna znika';
end $$;
-- Pety, ogony i plecaki (0.34.0): osobne miejsca naraz, ustawienia peta widzą inni gracze MiB
insert into public.cosmetics (id, name, type) values ('pet_t', 'Pet', 'pet'), ('tail_t', 'Ogon', 'tail'), ('back_t', 'Plecak', 'back') on conflict do nothing;
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('22222222-2222-2222-2222-222222222222', 'pet_t'),
  ('22222222-2222-2222-2222-222222222222', 'tail_t'), ('22222222-2222-2222-2222-222222222222', 'back_t'), ('22222222-2222-2222-2222-222222222222', 'cape_start') on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ declare e jsonb; begin
  perform public.equip_cosmetic('pet', 'pet_t');
  perform public.equip_cosmetic('tail', 'tail_t');
  e := public.equip_cosmetic('back', 'back_t');
  assert e ->> 'pet' = 'pet_t' and e ->> 'tail' = 'tail_t' and e ->> 'back' = 'back_t' and e ->> 'hat' = 'hat_one', 'pet, ogon i plecak razem z czapką';
  -- peleryna i plecak się wykluczają (0.38.0)
  e := public.equip_cosmetic('cape', 'cape_start');
  assert e ->> 'cape' = 'cape_start' and not e ? 'back' and e ->> 'pet' = 'pet_t', 'peleryna zdejmuje plecak (reszta zostaje)';
  e := public.equip_cosmetic('back', 'back_t');
  assert e ->> 'back' = 'back_t' and not e ? 'cape', 'plecak zdejmuje pelerynę';
  assert (select pet from public.profiles) = '{"mode": "fly", "side": "left", "name": ""}'::jsonb, 'domyślnie lata po lewej, bez imienia';
  assert (select pet_mode from public.mib_who(null, array['Gracz'])) = 'fly' and (select pet_name from public.mib_who(null, array['Gracz'])) is null, 'domyślne ustawienia peta';
  assert public.set_pet('walk', 'right', '  Mruczek ') = '{"mode": "walk", "side": "right", "name": "Mruczek"}'::jsonb, 'zapis ustawień peta';
  assert (select row(pet, tail, back, pet_mode, pet_side, pet_name)::text from public.mib_who(null, array['Gracz'])) = '(pet_t,tail_t,back_t,walk,right,Mruczek)', 'inni widzą peta, ogon, plecak i ustawienia';
  assert public.set_pet('shoulder', 'left', null) ->> 'name' = '', 'bez imienia';
end $$;
select pg_temp.expect_error($q$select public.equip_cosmetic('pet', 'tail_t')$q$, 'not_owned');
select pg_temp.expect_error($q$select public.set_pet('swim', 'left', '')$q$, 'pet_mode_invalid');
select pg_temp.expect_error($q$select public.set_pet('fly', 'up', '')$q$, 'pet_side_invalid');
select pg_temp.expect_error($q$select public.set_pet('fly', 'left', 'Bardzo długie imię peta')$q$, 'pet_name_invalid');
select pg_temp.expect_error($q$select public.set_pet('fly', 'left', E'Ala\nkot')$q$, 'pet_name_invalid');
select pg_temp.expect_error($q$update public.profiles set pet = '{"mode":"walk"}'$q$, 'permission denied');
reset role;
select pg_temp.expect_error($q$select public.set_pet('fly', 'left', '')$q$, 'not_logged_in');
do $$ begin
  assert (select count(*) from private.hello_log) = 3, 'nieudane próby też liczą się do limitu';
end $$;
-- limit pytań do Mojanga z jednego adresu
delete from private.hello_log;
set request.headers = '{"x-forwarded-for": "1.2.3.4, 10.0.0.1"}';
insert into private.hello_log (ip) select '1.2.3.4' from generate_series(1, 10);
set role anon;
select pg_temp.expect_error($q$select public.mib_hello('Gracz', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$, 'busy');
reset role;
reset request.headers;
delete from private.hello_log;
-- limit pytań do Mojanga dla wszystkich
insert into private.hello_log select now() from generate_series(1, 120);
set role anon;
select pg_temp.expect_error($q$select public.mib_hello('Gracz', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$, 'busy');
reset role;
delete from private.hello_log;

-- „Teraz gra” w statystykach admina: gracze w grze i w launcherze (ostatnie 5 minut), w grze z modem MiB,
-- najpopularniejsze serwery i wersje (tylko zbiorczo)
delete from private.presence;
delete from private.mib_players;
insert into private.presence (user_id, seen_at, playing, version, server)
  select id, now(), true, '1.21.11', 'play.mib.pl' from public.profiles where id <> '22222222-2222-2222-2222-222222222222' order by num limit 1;
insert into private.presence (user_id, seen_at, playing, version, server) values ('22222222-2222-2222-2222-222222222222', now(), false, null, null);
insert into private.mib_players (uuid, name, user_id, token_hash, seen_at) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'GraczMiB', null, 'x', now()),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Dawno', null, 'x', now() - interval '1 hour');
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
declare s json := public.admin_stats();
begin
  assert (s ->> 'nowGame')::int = 1, 'w grze teraz';
  assert (s ->> 'nowLauncher')::int = 1, 'w launcherze teraz';
  assert (s ->> 'nowMod')::int = 1, 'w grze z modem MiB teraz (dawne zgłoszenie się nie liczy)';
  assert (s -> 'nowServers' -> 0 ->> 'server') = 'play.mib.pl' and (s -> 'nowServers' -> 0 ->> 'players')::int = 1, 'serwery teraz';
  assert (s -> 'nowVersions' -> 0 ->> 'version') = '1.21.11', 'wersje teraz';
end $$;
reset role;

-- Zaproszenie znajomego do gry: tylko znajomi, tylko gdy zapraszający gra teraz na serwerze; zaproszenie widać
-- 10 minut, można je odrzucić; ponowne zaproszenie tylko je odświeża
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('55555555-5555-5555-5555-555555555555', 'inv1@test.pl', 'x', '{"nick":"Zapraszam"}'),
  ('66666666-6666-6666-6666-666666666666', 'inv2@test.pl', 'x', '{"nick":"Zaproszony"}'),
  ('77777777-7777-7777-7777-777777777777', 'inv3@test.pl', 'x', '{"nick":"Obcy"}');
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select public.friend_request('Zaproszony');
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select public.friend_answer('55555555-5555-5555-5555-555555555555', true);
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select pg_temp.expect_error($q$select public.game_invite('66666666-6666-6666-6666-666666666666')$q$, 'invite_no_server');
select public.presence_ping(true, '1.21.11', 'Play.MiB.pl');
select pg_temp.expect_error($q$select public.game_invite('77777777-7777-7777-7777-777777777777')$q$, 'invite_not_friend');
do $$ begin
  assert (public.game_invite('66666666-6666-6666-6666-666666666666') ->> 'server') = 'play.mib.pl', 'zaproszenie na mój serwer';
  perform public.game_invite('66666666-6666-6666-6666-666666666666');
  assert (select count(*) from public.game_invites_list()) = 0, 'zaproszenia do mnie: brak';
end $$;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$ begin
  assert (select count(*) from public.game_invites_list()) = 1, 'jedno zaproszenie mimo dwóch kliknięć';
  assert (select nick || ' ' || server || ' ' || version from public.game_invites_list()) = 'Zapraszam play.mib.pl 1.21.11', 'od kogo i dokąd';
  perform public.game_invite_dismiss('55555555-5555-5555-5555-555555555555');
  assert (select count(*) from public.game_invites_list()) = 0, 'odrzucone znika';
end $$;
reset role;
update private.game_invites set created_at = now() - interval '11 minutes';
insert into private.game_invites (from_id, to_id, server, version, created_at)
  values ('55555555-5555-5555-5555-555555555555', '66666666-6666-6666-6666-666666666666', 'play.mib.pl', '1.21.11', now() - interval '11 minutes')
  on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$ begin
  assert (select count(*) from public.game_invites_list()) = 0, 'stare zaproszenie (ponad 10 minut) nie wraca';
end $$;
select pg_temp.expect_error($q$select * from private.game_invites$q$, 'permission denied');
reset role;
set role anon;
select pg_temp.expect_error($q$select public.game_invite('66666666-6666-6666-6666-666666666666')$q$, 'permission denied');
reset role;

-- Wiadomości do znajomych: tylko znajomi, 1–500 znaków bez znaków sterujących i kodów §, nieprzeczytane do licznika,
-- rozmowę widzą tylko te dwie osoby, usunięcie ze znajomych kasuje rozmowę
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select pg_temp.expect_error($q$select public.message_send('77777777-7777-7777-7777-777777777777', 'hej')$q$, 'message_not_friend');
select pg_temp.expect_error($q$select public.message_send('66666666-6666-6666-6666-666666666666', '  ')$q$, 'message_empty');
select pg_temp.expect_error($q$select public.message_send('66666666-6666-6666-6666-666666666666', repeat('a', 501))$q$, 'message_long');
do $$ begin
  assert (public.message_send('66666666-6666-6666-6666-666666666666', E'  §cHej\n co  tam? ') ->> 'id') is not null, 'wysłana';
  perform public.message_send('66666666-6666-6666-6666-666666666666', 'Wchodzisz na serwer?');
  assert (select string_agg(body, '|' order by id) from public.messages_with('66666666-6666-6666-6666-666666666666')) = 'Hej  co  tam?|Wchodzisz na serwer?', 'treść bez kodu §c i nowej linii';
  assert (select bool_and(mine) from public.messages_with('66666666-6666-6666-6666-666666666666')), 'moje wiadomości';
  assert (select count(*) from public.messages_unread()) = 0, 'moje wiadomości nie są dla mnie nieprzeczytane';
end $$;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$ begin
  assert (select count(*) from public.messages_with('55555555-5555-5555-5555-555555555555')) = 0, 'obcy nie widzi cudzej rozmowy';
end $$;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$ begin
  assert (select nick || ' ' || unread || ' ' || last_body from public.messages_unread()) = 'Zapraszam 2 Wchodzisz na serwer?', 'licznik nieprzeczytanych i ostatnia';
  assert (select count(*) from public.messages_with('55555555-5555-5555-5555-555555555555') where not mine) = 2, 'odbiorca widzi rozmowę';
  perform public.messages_read('55555555-5555-5555-5555-555555555555');
  assert (select count(*) from public.messages_unread()) = 0, 'po otwarciu przeczytane';
  perform public.message_send('55555555-5555-5555-5555-555555555555', 'Już!');
end $$;
-- 1.2.0: odpowiedź z cytatem, reakcje, „pisze…”
do $$
declare q bigint; r bigint;
begin
  select id into q from public.messages_with('55555555-5555-5555-5555-555555555555') where body = 'Wchodzisz na serwer?';
  r := (public.message_send('55555555-5555-5555-5555-555555555555', 'Tak, za 5 minut', q) ->> 'id')::bigint;
  assert (select reply_body from public.messages_with('55555555-5555-5555-5555-555555555555') where id = r) = 'Wchodzisz na serwer?', 'cytat w odpowiedzi';
  assert not (select reply_mine from public.messages_with('55555555-5555-5555-5555-555555555555') where id = r), 'cytat cudzej wiadomości';
  perform public.message_react(q, '🔥');
  assert (select reactions::text from public.messages_with('55555555-5555-5555-5555-555555555555') where id = q) like '%🔥%"n" : 1, "mine" : true%', 'reakcja';
  perform public.message_react(q, '🔥');
  assert (select json_array_length(reactions) from public.messages_with('55555555-5555-5555-5555-555555555555') where id = q) = 0, 'ta sama reakcja drugi raz zdejmuje';
  perform public.message_react(q, '👍');
  perform public.typing_ping('55555555-5555-5555-5555-555555555555');
end $$;
select pg_temp.expect_error($q$select public.message_react((select max(id) from public.messages_with('55555555-5555-5555-5555-555555555555')), '💩')$q$, 'reaction_invalid');
select pg_temp.expect_error($q$select public.message_send('55555555-5555-5555-5555-555555555555', 'x', 999999)$q$, 'message_missing');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$ begin
  assert public.is_typing('66666666-6666-6666-6666-666666666666'), 'znajomy pisze';
  assert not public.is_typing('77777777-7777-7777-7777-777777777777'), 'obcy nie pisze';
end $$;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select pg_temp.expect_error($q$select public.message_react((select max(id) from private.friend_messages), '👍')$q$, 'permission denied');
reset role;
update public.profiles set muted_until = now() + interval '1 hour' where id = '66666666-6666-6666-6666-666666666666';
set role authenticated;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select pg_temp.expect_error($q$select public.message_send('55555555-5555-5555-5555-555555555555', 'hej')$q$, 'muted');
reset role;
update public.profiles set muted_until = null where id = '66666666-6666-6666-6666-666666666666';
set role authenticated;
select pg_temp.expect_error($q$select * from private.friend_messages$q$, 'permission denied');
select pg_temp.expect_error($q$select private.are_friends('55555555-5555-5555-5555-555555555555', '66666666-6666-6666-6666-666666666666')$q$, 'permission denied');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$ begin
  assert (select read from public.messages_with('66666666-6666-6666-6666-666666666666') where mine order by id limit 1), 'nadawca widzi, że przeczytane';
  for i in 1..17 loop perform public.message_send('66666666-6666-6666-6666-666666666666', 'spam ' || i); end loop;
end $$;
select pg_temp.expect_error($q$select public.message_send('66666666-6666-6666-6666-666666666666', 'za dużo')$q$, 'message_limit');
select public.friend_remove('66666666-6666-6666-6666-666666666666');
reset role;
do $$ begin
  assert (select count(*) from private.friend_messages where '55555555-5555-5555-5555-555555555555' in (from_id, to_id)) = 0, 'usunięcie ze znajomych kasuje rozmowę';
end $$;
set role anon;
select pg_temp.expect_error($q$select public.messages_unread()$q$, 'permission denied');
reset role;

-- Prezenty od MiB i odpowiedzi na pomysły: tylko admin wysyła, gracz odbiera raz, nagrodzony błąd liczy się do odznaki,
-- zmiana statusu i odpowiedź trafiają do powiadomień autora, do obejrzenia
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select public.submit_idea('bug', 'Czat w grze gubi polskie litery');
select public.submit_idea('feature', 'Więcej emotek tanecznych w kole');
select pg_temp.expect_error($q$select public.admin_gift('55555555-5555-5555-5555-555555555555', 'cape_two', 'x', null)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_answer_idea(1, 'done', 'x')$q$, 'not_admin');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
declare v_bug bigint; v_feat bigint;
begin
  select id into v_bug from public.admin_list_ideas() where nick = 'Zapraszam' and category = 'bug';
  select id into v_feat from public.admin_list_ideas() where nick = 'Zapraszam' and category = 'feature';
  assert (select user_id from public.admin_list_ideas() where id = v_bug) = '55555555-5555-5555-5555-555555555555', 'admin widzi autora';
  perform public.admin_gift('55555555-5555-5555-5555-555555555555', 'cape_two', '  Dzięki za znalezienie błędu z czatem!  ', v_bug);
  assert (select status || ' ' || rewarded from public.admin_list_ideas() where id = v_bug) = 'done true', 'nagrodzony pomysł: Zrobione';
  perform public.admin_answer_idea(v_feat, 'planned', 'Dodamy w następnej wersji.');
  perform public.admin_gift('55555555-5555-5555-5555-555555555555', 'hat_one', null, null);
end $$;
select pg_temp.expect_error($q$select public.admin_gift('55555555-5555-5555-5555-555555555555', 'cape_two', null,
  (select id from public.admin_list_ideas() where nick = 'Zapraszam' and category = 'bug'))$q$, 'idea_rewarded');
select pg_temp.expect_error($q$select public.admin_gift('55555555-5555-5555-5555-555555555555', 'nie_ma', null, null)$q$, 'cosmetic_missing');
select pg_temp.expect_error($q$select public.admin_gift('55555555-5555-5555-5555-555555555555', 'cape_two', repeat('x', 201), null)$q$, 'gift_message_long');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$
declare v_gift bigint;
begin
  assert (select count(*) from public.my_gifts()) = 2, 'dwa prezenty do odebrania';
  assert (select message || ' ' || bug || ' ' || name from public.my_gifts() order by id limit 1) = 'Dzięki za znalezienie błędu z czatem! true Peleryna Dwa', 'wiadomość i nagroda za błąd';
  assert (select bugs_found from public.profiles) = 1, 'odznaka Łowca błędów: 1';
  assert (select count(*) from public.ideas_updates()) = 2, 'dwie zmiany w moich pomysłach';
  assert (select reply from public.ideas_updates() where status = 'planned') = 'Dodamy w następnej wersji.', 'odpowiedź twórcy';
  perform public.ideas_seen();
  assert (select count(*) from public.ideas_updates()) = 0, 'po obejrzeniu brak nowych zmian';
  select id into v_gift from public.my_gifts() order by id limit 1;
  assert public.claim_gift(v_gift) = 'cape_two', 'odebrany kosmetyk';
  assert exists (select 1 from public.owned_cosmetics where cosmetic_id = 'cape_two' and source = 'gift'), 'kosmetyk na profilu';
  assert (select count(*) from public.my_gifts()) = 1, 'odebrany znika z listy';
end $$;
select pg_temp.expect_error($q$select public.claim_gift((select min(id) from private.gifts))$q$, 'permission denied');
select pg_temp.expect_error($q$select * from private.gifts$q$, 'permission denied');
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$ begin
  assert (select count(*) from public.my_gifts()) = 0, 'cudzych prezentów nie widać';
end $$;
select pg_temp.expect_error($q$select public.claim_gift((select id from public.my_gifts() limit 1) + 0)$q$, 'gift_missing');
reset role;
do $$ begin
  assert (select count(*) from private.gifts where claimed_at is not null) = 1, 'odebrany tylko raz';
end $$;

-- Bezpieczeństwo (0.20.0): zgłoszenie wiadomości z kopią rozmowy, blokowanie, ostrzeżenia (czwarte = ban), zdjęcie bana
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select public.friend_request('Zaproszony');
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select public.friend_answer('55555555-5555-5555-5555-555555555555', true);
select public.message_send('55555555-5555-5555-5555-555555555555', 'Cześć');
select public.message_send('55555555-5555-5555-5555-555555555555', 'Jesteś słaby, noob');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$
declare v_msg bigint;
begin
  select max(id) into v_msg from public.messages_with('66666666-6666-6666-6666-666666666666') where not mine;
  assert public.report_user('66666666-6666-6666-6666-666666666666', v_msg, 'insult', ' Obraża mnie ') > 0, 'zgłoszenie zapisane';
end $$;
select pg_temp.expect_error($q$select public.report_user('66666666-6666-6666-6666-666666666666',
  (select max(id) from public.messages_with('66666666-6666-6666-6666-666666666666') where not mine), 'spam', null)$q$, 'report_exists');
select pg_temp.expect_error($q$select public.report_user('66666666-6666-6666-6666-666666666666', 99999999, 'insult', null)$q$, 'report_message_missing');
select pg_temp.expect_error($q$select public.report_user('66666666-6666-6666-6666-666666666666', null, 'zly', null)$q$, 'report_reason');
select pg_temp.expect_error($q$select public.report_user('55555555-5555-5555-5555-555555555555', null, 'spam', null)$q$, 'player_missing');
select pg_temp.expect_error($q$select public.report_user('66666666-6666-6666-6666-666666666666', null, 'spam', repeat('x', 301))$q$, 'report_long');
select pg_temp.expect_error($q$select * from private.reports$q$, 'permission denied');
select pg_temp.expect_error($q$select public.admin_list_reports()$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_warn('66666666-6666-6666-6666-666666666666', 'x', null)$q$, 'not_admin');
select public.block_user('66666666-6666-6666-6666-666666666666');
do $$ begin
  assert (select count(*) from public.friends_list()) = 0, 'blokada kończy znajomość';
  assert (select nick from public.blocked_list()) = 'Zaproszony', 'lista zablokowanych';
end $$;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select pg_temp.expect_error($q$select public.friend_request('Zapraszam')$q$, 'friend_blocked');
select pg_temp.expect_error($q$select public.message_send('55555555-5555-5555-5555-555555555555', 'hej')$q$, 'message_not_friend');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select public.unblock_user('66666666-6666-6666-6666-666666666666');
do $$ begin
  assert (select count(*) from public.blocked_list()) = 0, 'odblokowany';
end $$;
reset role;
insert into private.mib_players (uuid, name, user_id, token_hash) values ('99999999-9999-9999-9999-999999999999', 'Zaproszony_MC', '66666666-6666-6666-6666-666666666666', 'x');
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
declare r record; v json;
begin
  select * into r from public.admin_list_reports() where nick = 'Zaproszony';
  assert r.reporter = 'Zapraszam' and r.status = 'new' and r.note = 'Obraża mnie' and r.reason = 'insult', 'zgłoszenie w panelu';
  assert jsonb_array_length(r.messages) = 2 and (r.messages -> 1 ->> 'body') = 'Jesteś słaby, noob' and (r.messages -> 1 ->> 'reported')::boolean
    and (r.messages -> 0 ->> 'from') = 'Zaproszony', 'kopia rozmowy do zgłoszonej wiadomości';
  assert public.admin_count_new_reports() = 1, 'licznik nowych zgłoszeń';
  v := public.admin_warn(r.user_id, ' Obrażanie graczy na czacie ', r.id);
  assert (v ->> 'warnings')::integer = 1 and not (v ->> 'banned')::boolean, 'pierwsze ostrzeżenie';
  assert (select status from public.admin_list_reports() where id = r.id) = 'warned', 'zgłoszenie załatwione';
  assert public.admin_count_new_reports() = 0, 'brak nowych zgłoszeń';
  perform public.admin_warn(r.user_id, 'Spam', null);
  perform public.admin_warn(r.user_id, 'Spam', null);
  v := public.admin_warn(r.user_id, 'Ostatnie ostrzeżenie', null);
  assert (v ->> 'banned')::boolean, 'czwarte ostrzeżenie to ban';
  assert (select banned and warnings = 4 and ban_reason = 'Ostatnie ostrzeżenie' from public.admin_find_players('Zaproszony')), 'ban w panelu';
end $$;
select pg_temp.expect_error($q$select public.admin_warn('66666666-6666-6666-6666-666666666666', 'x', null)$q$, 'already_banned');
select pg_temp.expect_error($q$select public.admin_warn('22222222-2222-2222-2222-222222222222', 'x', null)$q$, 'cannot_ban_admin');
select pg_temp.expect_error($q$select public.admin_ban('22222222-2222-2222-2222-222222222222', 'x', null)$q$, 'cannot_ban_admin');
select pg_temp.expect_error($q$select public.admin_warn('55555555-5555-5555-5555-555555555555', '  ', null)$q$, 'warn_reason');
set role anon;
do $$ begin
  assert (select count(*) from public.mib_who(array['99999999-9999-9999-9999-999999999999'::uuid], null)) = 0, 'zbanowany bez logo MiB w grze';
end $$;
set role authenticated;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$ begin
  assert (select count(*) from public.my_warnings()) = 4 and (select max(num) from public.my_warnings()) = 4, 'gracz widzi ostrzeżenia';
  assert (select reason from public.my_warnings() order by id limit 1) = 'Obrażanie graczy na czacie', 'powód ostrzeżenia';
  perform public.warnings_seen();
  assert (select count(*) from public.my_warnings()) = 0, 'obejrzane';
  assert (select banned_at is not null from public.profiles), 'gracz widzi swój ban';
  perform public.presence_ping(false, '1.21.11', null);
end $$;
select pg_temp.expect_error($q$select public.submit_idea('bug', 'Coś tu wcale nie działa')$q$, 'banned');
select pg_temp.expect_error($q$select public.friend_request('Gracz_1')$q$, 'banned');
select pg_temp.expect_error($q$select public.report_user('55555555-5555-5555-5555-555555555555', null, 'spam', null) + public.message_send('55555555-5555-5555-5555-555555555555', 'x')::text::bigint$q$, 'banned');
reset role;
do $$ begin
  assert not exists (select 1 from private.presence where user_id = '66666666-6666-6666-6666-666666666666'), 'zbanowany bez obecności dla znajomych';
  assert exists (select 1 from private.activity where user_id = '66666666-6666-6666-6666-666666666666' and day = private.today()), 'aktywność liczy się dalej';
end $$;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.admin_unban('66666666-6666-6666-6666-666666666666');
do $$ begin
  assert (select not banned and warnings = 0 from public.admin_find_players('Zaproszony')), 'ban zdjęty, ostrzeżenia od zera';
end $$;
set role anon;
do $$ begin
  assert (select count(*) from public.mib_who(array['99999999-9999-9999-9999-999999999999'::uuid], null)) = 1, 'po zdjęciu bana logo wraca';
end $$;

-- Osiągnięcia, karta znajomego i tryb niewidoczny
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$
declare c json := public.profile_card();
begin
  assert c ->> 'nick' = 'Zapraszam' and (c ->> 'ideas')::integer = 2 and (c ->> 'ideas_done')::integer = 1 and (c ->> 'bugs_found')::integer = 1, 'moje liczby do osiągnięć';
  assert (c ->> 'owned')::integer >= 1 and (c ->> 'friends')::integer = 0, 'kosmetyki i znajomi';
end $$;
select pg_temp.expect_error($q$select public.profile_card('66666666-6666-6666-6666-666666666666')$q$, 'not_friend');
select public.friend_request('Zaproszony');
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select public.friend_answer('55555555-5555-5555-5555-555555555555', true);
select public.presence_ping(true, '1.21.11', 'play.mib.pl', true);
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$
declare c json := public.profile_card('66666666-6666-6666-6666-666666666666');
begin
  assert (select status from public.friends_list() where nick = 'Zaproszony') = 'offline', 'niewidoczny wygląda na offline';
  assert c ->> 'nick' = 'Zaproszony' and c ->> 'mc_name' = 'Zaproszony_MC' and json_typeof(c -> 'equipped') = 'array', 'karta znajomego';
end $$;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select public.presence_ping(true, '1.21.11', 'play.mib.pl', false);
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$ begin
  assert (select status from public.friends_list() where nick = 'Zaproszony') = 'game', 'widoczny znów w grze';
end $$;

-- Prezent dla wszystkich, kody z własną nazwą i datą końca, raport awarii, aktualność w oknie, wykres graczy
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select pg_temp.expect_error($q$select public.admin_gift_all('hat_one', null)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_activity(30)$q$, 'not_admin');
do $$
declare v bigint;
begin
  v := public.submit_crash('Awaria gry: Minecraft 1.21.11, zabrakło pamięci', repeat('log ', 100));
  assert v > 0, 'raport awarii wysłany';
end $$;
select pg_temp.expect_error($q$select public.submit_crash('krótko', null)$q$, 'idea_short');
select pg_temp.expect_error($q$select public.submit_crash('Awaria gry: Minecraft 26.1', repeat('x', 20001))$q$, 'crash_long');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
declare v_n integer; v_id bigint; v_codes json; r record;
begin
  v_n := public.admin_gift_all('hat_one', 'Na święta!');
  assert v_n > 0, 'prezent dla wszystkich, którzy go nie mają';
  assert public.admin_gift_all('hat_one', null) = 0, 'drugi raz nikt nie dostaje podwójnie';
  v_codes := public.admin_create_codes('cape_mib', 1, 50, null, now() + interval '2 days', ' turniej2026 ');
  assert v_codes::text = '["TURNIEJ2026"]', 'kod o własnej nazwie';
  select * into r from public.admin_list_codes() where code = 'TURNIEJ2026';
  assert r.max_uses = 50 and r.expires_at between now() + interval '47 hours' and now() + interval '49 hours', 'ważny do daty';
  select id into v_id from public.admin_list_ideas() where has_details;
  assert public.admin_idea_details(v_id) like 'log log%', 'admin czyta raport awarii';
  assert (select category from public.admin_list_ideas() where id = v_id) = 'bug', 'raport to zgłoszenie błędu';
  perform public.admin_save_announcement(null, 'Turniej za godzinę', '', false, null, true);
  assert (select popup from public.admin_list_announcements() where title = 'Turniej za godzinę'), 'aktualność w oknie';
  assert (select count(*) from public.admin_activity(30)) = 30, '30 dni na wykresie';
  select * into r from public.admin_activity(30) order by day desc limit 1;
  assert r.players >= 2 and r.played >= 1 and r.new_profiles >= 5, 'dzisiaj: gracze, w grze i nowe profile';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.profiles p where p.banned_at is null
    and not exists (select 1 from public.owned_cosmetics o where o.user_id = p.id and o.cosmetic_id = 'hat_one')
    and (select count(*) from private.gifts g where g.user_id = p.id and g.cosmetic_id = 'hat_one' and g.claimed_at is null) <> 1),
    'każdy gracz bez tej czapki ma dokładnie jeden prezent do odebrania';
  assert (select message from private.gifts where cosmetic_id = 'hat_one' order by id desc limit 1) = 'Na święta!', 'wiadomość do wszystkich';
end $$;
set role authenticated;
select pg_temp.expect_error($q$select public.admin_create_codes('cape_mib', 1, 1, null, null, 'TURNIEJ2026')$q$, 'code_exists');
select pg_temp.expect_error($q$select public.admin_create_codes('cape_mib', 2, 1, null, null, 'DWA-KODY')$q$, 'codes_invalid');
select pg_temp.expect_error($q$select public.admin_create_codes('cape_mib', 1, 1, null, null, 'zły kod')$q$, 'code_name_invalid');
select pg_temp.expect_error($q$select public.admin_create_codes('cape_mib', 1, 1, null, now() - interval '1 hour', null)$q$, 'codes_invalid');
set role anon;
do $$ begin
  assert (select popup from public.announcements where title = 'Turniej za godzinę'), 'gracze widzą, że to okno';
end $$;
reset role;

-- Głosowanie na pomysły (0.21.0): bez zgłoszeń błędów, odrzuconych i od zbanowanych; jeden głos, nie na własny
set role authenticated;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
do $$
declare v_id bigint;
begin
  select id into v_id from public.ideas_public('top') where body = 'Więcej emotek tanecznych w kole';
  assert v_id is not null, 'pomysł innego gracza na liście';
  assert not exists (select 1 from public.ideas_public('new') where category = 'bug'), 'bez zgłoszeń błędów';
  assert (select nick || ' ' || votes || ' ' || voted || ' ' || mine from public.ideas_public('top') where id = v_id) = 'Zapraszam 0 false false', 'autor, głosy, mój głos';
  assert public.idea_vote(v_id, true) = 1, 'głos oddany';
  assert public.idea_vote(v_id, true) = 1, 'drugi raz ten sam głos';
  assert (select voted from public.ideas_public('top') where id = v_id), 'widać mój głos';
  assert public.idea_vote(v_id, false) = 0, 'głos cofnięty';
  perform public.idea_vote(v_id, true);
end $$;
select pg_temp.expect_error($q$select public.idea_vote((select min(id) from public.admin_list_ideas()), true)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.idea_vote(99999999, true)$q$, 'idea_missing');
select pg_temp.expect_error($q$select * from private.idea_votes$q$, 'permission denied');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select pg_temp.expect_error($q$select public.idea_vote((select id from public.ideas_public('top') where body = 'Więcej emotek tanecznych w kole'), true)$q$, 'idea_own');
do $$ begin
  assert (select mine from public.ideas_public('top') where body = 'Więcej emotek tanecznych w kole'), 'mój pomysł oznaczony';
end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
declare v_id bigint; v_bug bigint;
begin
  select id into v_id from public.admin_list_ideas() where body = 'Więcej emotek tanecznych w kole';
  assert (select votes from public.admin_list_ideas() where id = v_id) = 1, 'admin widzi głosy';
  select id into v_bug from public.admin_list_ideas() where category = 'bug' limit 1;
  begin
    perform public.idea_vote(v_bug, true);
    raise exception 'głos na zgłoszenie błędu przeszedł';
  exception when others then
    if sqlerrm <> 'idea_missing' then raise; end if;
  end;
  perform public.admin_set_idea_status(v_id, 'rejected');
  assert not exists (select 1 from public.ideas_public('top') where id = v_id), 'odrzucony znika z głosowania';
  perform public.admin_set_idea_status(v_id, 'planned');
  perform public.admin_ban('55555555-5555-5555-5555-555555555555', 'Test', null);
  assert not exists (select 1 from public.ideas_public('top') where id = v_id), 'pomysły zbanowanego znikają';
  perform public.admin_unban('55555555-5555-5555-5555-555555555555');
  assert exists (select 1 from public.ideas_public('top') where id = v_id), 'po zdjęciu bana wracają';
end $$;
set role anon;
select pg_temp.expect_error($q$select * from public.ideas_public('top')$q$, 'permission denied');
reset role;

-- Kosmetyki na Halloween (od 0.22.0): 3 peleryny, 5 czapek, 2 skrzydła, 4 aury z ruchem w id; tekstury PNG
do $$ begin
  assert (select count(*) from public.cosmetics where id like 'halloween\_%' and type not in ('pet', 'tail', 'back')) = 14, 'kosmetyki na Halloween';
  assert (select string_agg(type || ':' || n, ',' order by type) from (select type, count(*) n from public.cosmetics where id like 'halloween\_%' and type not in ('pet', 'tail', 'back') group by type) x)
    = 'aura:4,cape:3,hat:5,wings:2', 'rodzaje kosmetyków na Halloween';
  assert not exists (select 1 from public.cosmetics where id like 'halloween\_%' and (texture not like 'data:image/png;base64,iVBORw0KGgo%'
    or (type = 'aura' and id !~ '_(souls|pumpkins|ghosts|magic)$'))), 'tekstury PNG i ruch aur';
end $$;

-- MiB Coins i sklep (od 0.23.0): saldo zmienia tylko admin, gracz widzi swoje, link do sklepu widzą wszyscy
set role authenticated;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$ begin
  assert (select coins from public.profiles where id = '77777777-7777-7777-7777-777777777777') = 0, 'na start 0 coinsów';
end $$;
select pg_temp.expect_error($q$update public.profiles set coins = 999999$q$, 'permission denied');
select pg_temp.expect_error($q$select public.admin_give_coins('77777777-7777-7777-7777-777777777777', 100, 'x')$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_set_config('shop_url', 'https://sklep.mib.pl')$q$, 'not_admin');
reset role;
insert into private.admins (user_id) values ('22222222-2222-2222-2222-222222222222') on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  assert public.admin_give_coins('77777777-7777-7777-7777-777777777777', 1000, 'zakup na stronie') = 1000, 'dodane coinsy';
  assert public.admin_give_coins('77777777-7777-7777-7777-777777777777', -250, null) = 750, 'zabrane coinsy';
  assert (select coins from public.admin_find_players('Obcy')) = 750, 'saldo w panelu admina';
  perform public.admin_set_config('shop_url', ' https://sklep.mib.pl/coins ');
  assert (select value from public.app_config where key = 'shop_url') = 'https://sklep.mib.pl/coins', 'link do sklepu';
end $$;
select pg_temp.expect_error($q$select public.admin_give_coins('77777777-7777-7777-7777-777777777777', -5000, null)$q$, 'coins_not_enough');
select pg_temp.expect_error($q$select public.admin_give_coins('77777777-7777-7777-7777-777777777777', 0, null)$q$, 'coins_amount');
select pg_temp.expect_error($q$select public.admin_give_coins('99999999-0000-0000-0000-000000000000', 5, null)$q$, 'player_missing');
select pg_temp.expect_error($q$select public.admin_set_config('shop_url', 'http://zly.pl')$q$, 'shop_url_invalid');
select pg_temp.expect_error($q$select public.admin_set_config('shop_url', 'https://a.pl/"><script>')$q$, 'shop_url_invalid');
select pg_temp.expect_error($q$select public.admin_set_config('inne', 'x')$q$, 'config_key');
reset role;
do $$ begin
  assert (select count(*) from private.coin_log where user_id = '77777777-7777-7777-7777-777777777777') = 2, 'historia coinsów';
  assert (select balance from private.coin_log where user_id = '77777777-7777-7777-7777-777777777777' order by id desc limit 1) = 750, 'saldo w historii';
end $$;
set role anon;
do $$ begin assert (select value from public.app_config where key = 'shop_url') = 'https://sklep.mib.pl/coins', 'link widać bez profilu'; end $$;
select pg_temp.expect_error($q$insert into public.app_config (key, value) values ('shop_url', 'https://zly.pl')$q$, 'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
do $$ begin assert (select count(*) from public.profiles where id = '77777777-7777-7777-7777-777777777777') = 0, 'cudzego salda nie widać'; end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform public.admin_set_config('shop_url', ''); assert not exists (select 1 from public.app_config), 'pusty link usuwa przycisk'; end $$;
reset role;

-- Sklep za MiB Coins (od 0.24.0): ceny i oferty ustawia admin, gracz kupuje dla siebie albo dla znajomego,
-- pakiet taniej o to, co już ma, historia coinsów i nagroda dzienna
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('88888888-8888-8888-8888-888888888888', 'shop1@test.pl', 'x', '{"nick":"Kupiec"}'),
  ('99999999-9999-9999-9999-999999999999', 'shop2@test.pl', 'x', '{"nick":"Kumpel"}');
-- kolekcja Halloween jest na sprzedaż tylko w czasie święta (od 0.25.0): tu bez kolekcji, żeby test nie zależał od daty
update public.themes set items = '{}' where id = 'halloween';
-- i bez okazji dnia: 31.12.2026 Dynia była o 25% tańsza i test padał (okazje sprawdza część 1.2.0 niżej)
alter function private.deal_ids(date) rename to deal_ids_prawdziwe;
create function private.deal_ids(p_day date) returns text[] language sql stable as $$ select '{}'::text[] $$;
insert into public.cosmetics (id, name, type) values ('shop_test_hat', 'Testowa czapka', 'hat');
set role authenticated;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_cape_pumpkin')$q$, 'not_for_sale');
select pg_temp.expect_error($q$select public.admin_set_price('halloween_cape_pumpkin', 800)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_save_offer(null, 'X', array['halloween_cape_pumpkin'], 1, null)$q$, 'not_admin');
select pg_temp.expect_error($q$select * from private.shop_offers$q$, 'permission denied');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.expect_error($q$select public.admin_set_price('halloween_cape_pumpkin', 0)$q$, 'price_invalid');
select pg_temp.expect_error($q$select public.admin_set_price('nie_ma_takiego', 100)$q$, 'cosmetic_missing');
select pg_temp.expect_error($q$select public.admin_save_offer(null, 'Zły', array['nie_ma_takiego'], 100, null)$q$, 'offer_items_invalid');
select pg_temp.expect_error($q$select public.admin_save_offer(null, 'Zły', array[]::text[], 100, null)$q$, 'offer_items_invalid');
select pg_temp.expect_error($q$select public.admin_save_offer(null, '', array['halloween_hat_skull'], 100, null)$q$, 'offer_name_invalid');
select pg_temp.expect_error($q$select public.admin_save_offer(null, 'Zły', array['halloween_hat_skull'], 0, null)$q$, 'price_invalid');
select pg_temp.expect_error($q$select public.admin_save_offer(null, 'Zły', array['halloween_hat_skull'], 100, now() - interval '1 minute')$q$, 'offer_end_past');
select pg_temp.expect_error($q$select public.admin_save_offer(99999999, 'Zły', array['halloween_hat_skull'], 100, null)$q$, 'offer_missing');
do $$
declare v_id bigint;
begin
  perform public.admin_set_price('halloween_cape_pumpkin', 800);
  perform public.admin_set_price('halloween_hat_pumpkin', 500);
  perform public.admin_set_price('halloween_hat_skull', 500);
  perform public.admin_set_price('halloween_aura_souls', 1000);
  v_id := public.admin_save_offer(null, ' Pakiet Halloween ', array['halloween_cape_pumpkin', 'halloween_hat_pumpkin', 'halloween_hat_skull', 'halloween_hat_skull'],
    1200, now() + interval '5 days');
  assert (select name || ' ' || cardinality(items) || ' ' || full_price from public.admin_list_offers() where id = v_id) = 'Pakiet Halloween 3 1800',
    'oferta bez powtórzeń z sumą zwykłych cen';
  perform public.admin_save_offer(null, 'Tylko testowa', array['shop_test_hat'], 50, null);
  perform public.admin_give_coins('88888888-8888-8888-8888-888888888888', 2000, 'zakup na stronie');
end $$;
select pg_temp.expect_error($q$select public.admin_delete_cosmetic('shop_test_hat')$q$, 'cosmetic_in_use');
do $$ begin
  perform public.admin_delete_offer((select id from public.admin_list_offers() where name = 'Tylko testowa'));
  perform public.admin_delete_cosmetic('shop_test_hat');
  assert not exists (select 1 from public.cosmetics where id = 'shop_test_hat'), 'kosmetyk bez oferty można usunąć';
end $$;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
do $$
declare s json; r json;
begin
  s := public.shop();
  assert (s ->> 'coins')::integer = 2000, 'saldo w sklepie';
  assert (select (x ->> 'price')::integer from json_array_elements(s -> 'items') x where x ->> 'id' = 'halloween_cape_pumpkin') = 800, 'cena kosmetyku';
  assert (select x ->> 'texture' from json_array_elements(s -> 'items') x where x ->> 'id' = 'halloween_cape_pumpkin') like 'data:image/png;base64,%', 'tekstura do podglądu';
  assert not exists (select 1 from json_array_elements(s -> 'items') x where x ->> 'id' = 'cape_start'), 'bez kosmetyków spoza sklepu';
  assert (select (x ->> 'full')::integer || ' ' || (x ->> 'mine')::integer from json_array_elements(s -> 'offers') x) = '1800 1200', 'pełna i moja cena pakietu';
  r := public.buy_cosmetic('halloween_hat_pumpkin');
  assert (r ->> 'coins')::integer = 1500 and r ->> 'name' = 'Dynia' and r ->> 'gift' is null, 'zakup dla siebie';
  assert (select source from public.owned_cosmetics where user_id = auth.uid() and cosmetic_id = 'halloween_hat_pumpkin') = 'shop', 'kosmetyk na profilu';
  s := public.shop();
  assert (select (x ->> 'owned')::boolean from json_array_elements(s -> 'items') x where x ->> 'id' = 'halloween_hat_pumpkin'), 'kupiony oznaczony';
  assert (select (x ->> 'mine')::integer from json_array_elements(s -> 'offers') x) = 867, 'pakiet taniej o to, co już mam (1200 × 1300/1800 w górę)';
end $$;
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_hat_pumpkin')$q$, 'already_owned');
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_aura_souls', '99999999-9999-9999-9999-999999999999', 'hej')$q$, 'gift_not_friend');
select public.friend_request('Kumpel');
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select public.friend_answer('88888888-8888-8888-8888-888888888888', true);
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_aura_souls', '99999999-9999-9999-9999-999999999999', repeat('x', 201))$q$, 'gift_message_long');
do $$
declare r json;
begin
  r := public.buy_cosmetic('halloween_aura_souls', '99999999-9999-9999-9999-999999999999', E' Dla Ciebie! §c\n');
  assert (r ->> 'coins')::integer = 500 and (r ->> 'gift') is not null, 'prezent dla znajomego';
  assert not exists (select 1 from public.owned_cosmetics where user_id = auth.uid() and cosmetic_id = 'halloween_aura_souls'), 'kupujący go nie dostaje';
end $$;
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_aura_souls', '99999999-9999-9999-9999-999999999999', null)$q$, 'friend_has_it');
select pg_temp.expect_error($q$select public.buy_offer((select (x ->> 'id')::bigint from json_array_elements(public.shop() -> 'offers') x))$q$, 'coins_not_enough');
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$ begin
  assert (select from_nick || ' ' || message || ' ' || cosmetic_id from public.my_gifts()) = 'Kupiec Dla Ciebie! halloween_aura_souls', 'prezent od znajomego z wiadomością';
end $$;
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_aura_souls')$q$, 'already_owned');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.admin_give_coins('88888888-8888-8888-8888-888888888888', 1000, null);
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
do $$
declare v_offer bigint := (select (x ->> 'id')::bigint from json_array_elements(public.shop() -> 'offers') x); r json;
begin
  r := public.buy_offer(v_offer);
  assert (r ->> 'coins')::integer = 633 and (r ->> 'price')::integer = 867, 'pakiet za moją cenę';
  assert (select string_agg(x, ',' order by x) from json_array_elements_text(r -> 'items') x) = 'halloween_cape_pumpkin,halloween_hat_skull', 'brakujące przedmioty';
  assert (select count(*) from public.owned_cosmetics where user_id = auth.uid() and source = 'shop') = 3, 'pakiet na profilu';
  assert (select (x ->> 'mine')::integer from json_array_elements(public.shop() -> 'offers') x) = 0, 'mam wszystko z pakietu';
  assert (select string_agg(kind, ',' order by id desc) from public.my_coin_log()) = 'offer,admin,gift,buy,admin', 'historia coinsów';
  assert (select label || ' ' || delta || ' ' || balance from public.my_coin_log() where kind = 'offer') = 'Pakiet Halloween -867 633', 'pakiet w historii';
  assert (select friend || ' ' || label from public.my_coin_log() where kind = 'gift') = 'Kumpel Dusze', 'komu prezent';
  assert (select count(*) from public.my_coin_log((select max(id) from public.my_coin_log()))) = 4, 'starsze wpisy';
end $$;
select pg_temp.expect_error($q$select public.buy_offer((select (x ->> 'id')::bigint from json_array_elements(public.shop() -> 'offers') x))$q$, 'already_owned');
select pg_temp.expect_error($q$select public.buy_offer(99999999)$q$, 'offer_missing');
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$ begin
  assert not exists (select 1 from public.my_coin_log()), 'cudzej historii nie widać';
end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select sold from public.admin_list_offers() where name = 'Pakiet Halloween') = 1, 'sprzedane pakiety';
  assert (select count(*) from public.admin_coin_log('88888888-8888-8888-8888-888888888888')) = 5, 'historia gracza dla admina';
  perform public.admin_save_offer(null, 'Krótka', array['halloween_hat_mummy'], 100, now() + interval '1 hour');
end $$;
-- statystyki sklepu (0.47.3): wydane coinsy, pakiety, najczęściej kupowane, wykres dzienny
do $$
declare s json := public.admin_shop_stats(30);
begin
  assert (s ->> 'sales')::int >= 2 and (s ->> 'spent')::int > 0 and (s ->> 'buyers')::int >= 1, 'statystyki sklepu: ' || s::text;
  assert (select (x ->> 'sales')::int from json_array_elements(s -> 'offers') x where x ->> 'name' = 'Pakiet Halloween') = 1, 'pakiety w statystykach';
  assert json_array_length(s -> 'top') >= 1 and json_array_length(s -> 'days') = 30, 'najczęściej kupowane i wykres 30 dni';
  assert (select sum((x ->> 'spent')::int) from json_array_elements(s -> 'days') x) = (s ->> 'spent')::int, 'wykres sumuje się do wydanych';
  assert (s ->> 'held')::int > 0, 'coinsy u graczy (wszystkich, nie tylko widocznych dla admina przez RLS)';
  assert json_array_length(public.admin_shop_stats(null) -> 'days') = 90, 'od początku: wykres 90 dni';
end $$;
-- 1.2.0: rzadkość, kolory, okazje dnia, lista życzeń, prezent z datą dostarczenia
reset role;
drop function private.deal_ids(date);
alter function private.deal_ids_prawdziwe(date) rename to deal_ids;
select set_config('test.c8', coins::text, false) from public.profiles where id = '88888888-8888-8888-8888-888888888888';
insert into public.cosmetics (id, name, type, price, texture) values
  ('t12_cape_a', 'A', 'cape', 400, 'data:image/png;base64,AAAA'), ('t12_cape_b', 'B', 'cape', 400, 'data:image/png;base64,AAAA'),
  ('t12_cape_c', 'C', 'cape', 400, 'data:image/png;base64,AAAA'), ('t12_cape_d', 'D', 'cape', 400, 'data:image/png;base64,AAAA'),
  ('t12_cape_e', 'E', 'cape', 400, 'data:image/png;base64,AAAA') on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.admin_set_rarity('t12_cape_a', 'epic');
select pg_temp.expect_error($q$select public.admin_set_rarity('t12_cape_a', 'mityczny')$q$, 'rarity_invalid');
do $$ begin
  assert public.admin_save_colors('t12_cape_a', '[{"name":"Czerwona","texture":"data:image/png;base64,BBBB"},{"name":"Zielona","texture":"data:image/png;base64,CCCC"}]') = 2, 'dwa kolory';
  perform public.admin_give_coins('99999999-9999-9999-9999-999999999999', 2000, 'test');
  perform public.admin_give_coins('88888888-8888-8888-8888-888888888888', 2000, 'test');
end $$;
select pg_temp.expect_error($q$select public.admin_save_colors('t12_cape_a', '{"x":1}')$q$, 'colors_invalid');
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.admin_set_rarity('t12_cape_a', null)$q$, 'not_admin');
do $$
declare s json := public.shop(); d text; p integer; c0 integer; r json;
begin
  assert (select count(*) from json_array_elements(s -> 'items') x where (x ->> 'deal')::boolean) = 4, 'cztery okazje dnia';
  select x ->> 'id', (x ->> 'price')::int into d, p from json_array_elements(s -> 'items') x where (x ->> 'deal')::boolean and not (x ->> 'owned')::boolean and x ->> 'id' <> 't12_cape_b' limit 1;
  assert p = (select round(price * 0.75) from public.cosmetics where id = d), 'okazja 25% taniej';
  assert (select x ->> 'rarity' from json_array_elements(s -> 'items') x where x ->> 'id' = 't12_cape_a') = 'epic', 'rzadkość w sklepie';
  assert (select (x ->> 'colors')::int from json_array_elements(s -> 'items') x where x ->> 'id' = 't12_cape_a') = 2, 'liczba kolorów w sklepie';
  c0 := (s ->> 'coins')::int;
  r := public.buy_cosmetic(d);
  assert (r ->> 'coins')::int = c0 - p and (r ->> 'price')::int = p, 'zakup po cenie okazji';
  if d <> 't12_cape_a' then perform public.buy_cosmetic('t12_cape_a'); end if;
  assert public.wish_toggle('t12_cape_b') and not public.wish_toggle('t12_cape_b') and public.wish_toggle('t12_cape_b'), 'lista życzeń: dodaj, usuń, dodaj';
  assert 't12_cape_b' = any (array(select public.my_wishlist())), 'moja lista';
end $$;
select pg_temp.expect_error($q$select public.wish_toggle('nie_ma_takiego')$q$, 'not_for_sale');
select pg_temp.expect_error($q$select public.set_cosmetic_color('t12_cape_b', 1)$q$, 'not_owned');
select pg_temp.expect_error($q$select public.set_cosmetic_color('t12_cape_a', 5)$q$, 'color_missing');
select public.set_cosmetic_color('t12_cape_a', 2);
select pg_temp.expect_error($q$select public.buy_cosmetic('t12_cape_b', null, null, current_date + 3)$q$, 'gift_date_invalid');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin assert not exists (select 1 from public.friend_wishlist('88888888-8888-8888-8888-888888888888')), 'obcy nie widzi listy życzeń'; end $$;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$
declare r json;
begin
  assert (select count(*) from public.friend_wishlist('88888888-8888-8888-8888-888888888888') where id = 't12_cape_b') = 1, 'znajomy widzi listę życzeń';
  r := public.buy_cosmetic('t12_cape_b', '88888888-8888-8888-8888-888888888888', 'Wszystkiego najlepszego!', (now() at time zone 'Europe/Warsaw')::date + 3);
  assert (r ->> 'deliver_at') is not null, 'prezent z datą';
  perform set_config('test.gift12', r ->> 'gift', false);
end $$;
select pg_temp.expect_error($q$select public.buy_cosmetic('t12_cape_b', '88888888-8888-8888-8888-888888888888')$q$, 'friend_has_it');
select pg_temp.expect_error($q$select public.buy_cosmetic('t12_cape_c', '88888888-8888-8888-8888-888888888888', null, (now() at time zone 'Europe/Warsaw')::date + 400)$q$, 'gift_date_invalid');
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
do $$ begin
  assert not exists (select 1 from public.my_gifts() where id = current_setting('test.gift12')::bigint), 'prezent na później jeszcze niewidoczny';
  assert not ('t12_cape_b' = any (array(select public.my_wishlist()))), 'kupiony prezent znika z listy życzeń';
end $$;
select pg_temp.expect_error($q$select public.claim_gift(current_setting('test.gift12')::bigint)$q$, 'gift_missing');
reset role;
update private.gifts set deliver_at = now() - interval '1 minute' where id = current_setting('test.gift12')::bigint;
do $$ begin
  assert private.worn('88888888-8888-8888-8888-888888888888', '{"cape":"t12_cape_a"}', (select colors from public.profiles where id = '88888888-8888-8888-8888-888888888888'), 'cape') = 't12_cape_a__c2', 'kolor w grze: id__c2';
  assert private.worn('88888888-8888-8888-8888-888888888888', '{"cape":"t12_cape_a"}', '{}', 'cape') = 't12_cape_a', 'bez koloru: samo id';
  assert (select texture from public.color_textures(array['t12_cape_a__c2', 'zle__c9'])) = 'data:image/png;base64,CCCC', 'tekstura koloru dla gry';
end $$;
set role authenticated;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
do $$ begin
  assert exists (select 1 from public.my_gifts() where id = current_setting('test.gift12')::bigint), 'prezent widać w dniu dostarczenia';
  assert public.claim_gift(current_setting('test.gift12')::bigint) = 't12_cape_b';
end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin assert public.admin_save_colors('t12_cape_a', '[{"name":"Czerwona","texture":"data:image/png;base64,BBBB"}]') = 1; end $$;
reset role;
do $$ begin assert not ((select colors from public.profiles where id = '88888888-8888-8888-8888-888888888888') ? 't12_cape_a'), 'usunięty kolor wraca do oryginału'; end $$;
set role anon;
select pg_temp.expect_error($q$select public.wish_toggle('t12_cape_a')$q$, 'permission denied');
reset role;
update public.profiles set coins = current_setting('test.c8')::int where id = '88888888-8888-8888-8888-888888888888';
delete from public.owned_cosmetics where cosmetic_id like 't12\_%';
update private.wishlist set cosmetic_id = cosmetic_id where false;
reset role;
update private.shop_offers set ends_at = now() - interval '1 second' where name = 'Krótka';
set role authenticated;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.admin_shop_stats(7)$q$, 'not_admin');
do $$ begin
  assert not exists (select 1 from json_array_elements(public.shop() -> 'offers') x where x ->> 'name' = 'Krótka'), 'zakończonej oferty nie ma';
  assert not exists (select 1 from json_array_elements(public.shop() -> 'items') x where x ->> 'id' = 'halloween_hat_mummy'), 'ani jej przedmiotów';
end $$;
select pg_temp.expect_error($q$select public.buy_offer((select id from private.shop_offers where name = 'Krótka'))$q$, 'permission denied');
-- nagroda dzienna: raz na dobę, co 7. dzień z rzędu 50 więcej, przerwa zeruje serię
do $$
declare r json;
begin
  r := public.claim_daily();
  assert (r ->> 'claimed')::boolean and (r ->> 'amount')::integer = 10 and (r ->> 'streak')::integer = 1 and (r ->> 'coins')::integer = 643, 'pierwsza nagroda';
  r := public.claim_daily();
  assert not (r ->> 'claimed')::boolean and (r ->> 'streak')::integer = 1, 'drugi raz tego dnia nic';
end $$;
reset role;
update private.daily set last_day = private.today() - 1, streak = 6 where user_id = '88888888-8888-8888-8888-888888888888';
set role authenticated;
do $$
declare r json;
begin
  r := public.claim_daily();
  assert (r ->> 'streak')::integer = 7 and (r ->> 'amount')::integer = 60, '7. dzień z rzędu z bonusem';
  assert (select kind || ' ' || item || ' ' || delta from public.my_coin_log() limit 1) = 'daily 7 60', 'nagroda w historii';
end $$;
reset role;
update private.daily set last_day = private.today() - 3 where user_id = '88888888-8888-8888-8888-888888888888';
set role authenticated;
do $$ begin
  assert (public.claim_daily() ->> 'streak')::integer = 1, 'przerwa zeruje serię';
end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.admin_ban('88888888-8888-8888-8888-888888888888', 'Test', null);
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_hat_skull')$q$, 'banned');
do $$ begin assert not (public.claim_daily() ->> 'claimed')::boolean, 'zbanowany bez nagrody'; end $$;
set role anon;
select pg_temp.expect_error($q$select public.shop()$q$, 'permission denied');
select pg_temp.expect_error($q$select public.buy_cosmetic('halloween_hat_skull')$q$, 'permission denied');
select pg_temp.expect_error($q$select public.claim_daily()$q$, 'permission denied');
do $$ begin assert (select price from public.cosmetics where id = 'halloween_cape_pumpkin') = 800, 'ceny widać bez profilu'; end $$;
reset role;
do $$ begin
  assert not exists (select 1 from private.coin_log where kind is null), 'stare wpisy to admin';
end $$;

-- Motywy świąteczne, nagrody, kalendarz adwentowy i maska (od 0.25.0). Dzień „dzisiaj” podmieniony przez mib.today.
create or replace function private.today() returns date language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('mib.today', true), '')::date, (now() at time zone 'Europe/Warsaw')::date);
$$;
do $$ begin
  assert private.easter(2024) = '2024-03-31' and private.easter(2025) = '2025-04-20' and private.easter(2026) = '2026-04-05'
    and private.easter(2027) = '2027-03-28' and private.easter(2028) = '2028-04-16', 'Wielkanoc';
  assert (select private.theme_season(t, '2026-12-31') from public.themes t where id = 'boze') = 2026, 'grudzień';
  assert (select private.theme_season(t, '2027-01-06') from public.themes t where id = 'boze') = 2026, 'przez Nowy Rok do 6 stycznia';
  assert (select private.theme_season(t, '2027-01-07') from public.themes t where id = 'boze') is null, 'po 6 stycznia koniec';
  assert (select private.theme_season(t, '2027-01-01') from public.themes t where id = 'sylwester') = 2026, 'Sylwester do 1 stycznia';
  assert (select private.theme_season(t, '2027-03-21') from public.themes t where id = 'wielkanoc') = 2027, 'tydzień przed Wielkanocą';
  assert (select private.theme_season(t, '2027-03-30') from public.themes t where id = 'wielkanoc') = 2027, '2 dni po Wielkanocy';
  assert (select private.theme_season(t, '2027-03-31') from public.themes t where id = 'wielkanoc') is null, 'po Wielkanocy';
  assert (select private.theme_until(t, '2026-12-10') from public.themes t where id = 'boze') = '2027-01-06', 'do kiedy';
  assert (select private.theme_until(t, '2026-11-20') from public.themes t where id = 'boze') is null, 'przed świętem bez końca';
  assert not private.on_sale('zima_cape_sweter', '2026-10-27') and private.on_sale('zima_cape_sweter', '2026-12-10'), 'kolekcja tylko w czasie święta';
  assert private.on_sale('shop_test_nie_ma', '2026-10-27') and private.on_sale('cape_start', '2026-10-27'), 'spoza kolekcji zawsze';
  assert (select count(*) from public.cosmetics where id ~ '^(niepodleglosc|zima|adwent|sylwester|walentynki|wielkanoc|primaaprilis|urodzinymc|dziendziecka|wakacje|urodzinymib)_' and type not in ('pet', 'tail', 'back')) = 43, '43 kosmetyki na święta';
  assert (select count(*) from public.cosmetics where type = 'mask') = 2, 'dwie maski';
  assert (select count(*) from public.cosmetics where id like 'adwent\_%' and type not in ('pet', 'tail', 'back') and price is null) = 5, 'kalendarz: bez ceny';
  assert not exists (select 1 from public.cosmetics where type = 'aura' and id !~ '_(souls|pumpkins|ghosts|magic|snow|burst)$'), 'ruch aur';
  assert (select count(*) from public.themes) = 11, '11 motywów';
end $$;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'xmas1@test.pl', 'x', '{"nick":"Mikolaj"}');
set role anon;
do $$ begin assert (select count(*) from public.themes) = 11, 'motywy widać bez profilu'; end $$;
select pg_temp.expect_error($q$select public.advent()$q$, 'permission denied');
select pg_temp.expect_error($q$select * from private.advent_days$q$, 'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.expect_error($q$select public.admin_save_theme('boze', '12-01', '01-06', true, false, 0, null, 0, '{}')$q$, 'not_admin');
select pg_temp.expect_error($q$update public.themes set gift_coins = 99999$q$, 'permission denied');
-- 27 października: Halloween trwa (nagroda 50), kolekcja zimowa nie jest na sprzedaż
set mib.today = '2026-10-27';
do $$ declare s json; begin
  s := public.shop();
  assert (select string_agg(x ->> 'id', ',') from json_array_elements(s -> 'themes') x) is null, 'kolekcja Halloween wyłączona w tym teście';
  assert not exists (select 1 from json_array_elements(s -> 'items') x where x ->> 'id' like 'zima\_%'), 'zimowych jeszcze nie ma w sklepie';
  assert (select string_agg(id || ':' || coins, ',') from public.my_theme_gifts()) = 'halloween:50', 'nagroda na Halloween';
end $$;
select pg_temp.expect_error($q$select public.buy_cosmetic('zima_hat_mikolaj')$q$, 'not_for_sale');
select pg_temp.expect_error($q$select public.claim_theme_gift('boze')$q$, 'theme_gift_missing');
do $$ declare r json; begin
  r := public.claim_theme_gift('halloween');
  assert (r ->> 'amount')::integer = 50 and (r ->> 'coins')::integer = 50 and json_typeof(r -> 'cosmetic') = 'null', 'nagroda odebrana';
  assert not exists (select 1 from public.my_theme_gifts()), 'drugi raz jej nie ma';
  assert (select kind || ' ' || label || ' ' || delta from public.my_coin_log() limit 1) = 'theme Halloween 50', 'w historii';
end $$;
select pg_temp.expect_error($q$select public.claim_theme_gift('halloween')$q$, 'theme_gift_claimed');
select pg_temp.expect_error($q$select public.claim_theme_gift('nie_ma')$q$, 'theme_missing');
-- admin: nagroda z kosmetykiem, dodatek do nagrody dziennej, błędne daty, „Włącz teraz” tylko jeden
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.expect_error($q$select public.admin_save_theme('boze', '12-01', 'xx', true, false, 0, null, 0, '{}')$q$, 'theme_date_invalid');
select pg_temp.expect_error($q$select public.admin_save_theme('boze', '02-30', '03-01', true, false, 0, null, 0, '{}')$q$, 'theme_date_invalid');
select pg_temp.expect_error($q$select public.admin_save_theme('boze', '12-01', '01-06', true, false, 0, null, 0, '{nie_ma}')$q$, 'theme_items_invalid');
select pg_temp.expect_error($q$select public.admin_save_theme('nie_ma', '12-01', '01-06', true, false, 0, null, 0, '{}')$q$, 'theme_missing');
select pg_temp.expect_error($q$select public.admin_save_theme('boze', '12-01', '01-06', true, false, 0, 'nie_ma', 0, '{}')$q$, 'cosmetic_missing');
select pg_temp.expect_error($q$select public.admin_save_theme('boze', '12-01', '01-06', true, false, 0, null, 5000, '{}')$q$, 'theme_bonus_invalid');
do $$ declare r record; begin
  perform public.admin_save_theme('niepodleglosc', '11-08', '11-12', true, false, 30, 'niepodleglosc_hat_kotylion', 0, '{niepodleglosc_cape_flaga}');
  perform public.admin_save_theme('boze', '12-01', '01-06', true, false, 0, null, 15, (select items from public.themes where id = 'boze'));
  perform public.admin_save_theme('walentynki', '02-10', '02-15', false, true, 50, null, 0, (select items from public.themes where id = 'walentynki'));
  perform public.admin_save_theme('wakacje', '06-25', '08-31', true, true, 100, null, 0, (select items from public.themes where id = 'wakacje'));
  assert (select string_agg(id, ',') from public.themes where forced) = 'wakacje', 'tylko jeden wymuszony';
  assert (select enabled from public.themes where id = 'walentynki'), 'wymuszenie włącza motyw';
  select * into r from public.admin_list_themes() where id = 'wakacje';
  assert r.active and r.forced, 'wymuszony trwa';
  select * into r from public.admin_list_themes() where id = 'halloween';
  assert r.active and r.claims = 1 and r.d_from = '2026-10-15' and r.d_to = '2026-11-05', 'Halloween: trwa, 1 odebrana nagroda';
  select * into r from public.admin_list_themes() where id = 'niepodleglosc';
  assert not r.active and r.d_from = '2026-11-08' and r.gift_name = 'Kotylion' and r.items = '{niepodleglosc_cape_flaga}', 'najbliższy termin i nagroda';
  perform public.admin_save_theme('wakacje', '06-25', '08-31', true, false, 100, null, 0, (select items from public.themes where id = 'wakacje'));
end $$;
-- 10 listopada: nagroda z kosmetykiem; kolekcja w sklepie z datą końca
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
set mib.today = '2026-11-10';
do $$ declare r json; s json; begin
  s := public.shop();
  assert (select (x ->> 'until') || ' ' || (x -> 'items') from json_array_elements(s -> 'themes') x where x ->> 'id' = 'niepodleglosc') = '2026-11-12 ["niepodleglosc_cape_flaga"]', 'kolekcja do 12 listopada';
  assert (select (x ->> 'price')::integer from json_array_elements(s -> 'items') x where x ->> 'id' = 'niepodleglosc_cape_flaga') = 800, 'peleryna na sprzedaż';
  assert (select (x ->> 'price')::integer from json_array_elements(s -> 'items') x where x ->> 'id' = 'niepodleglosc_hat_kotylion') = 300, 'wyjęty z kolekcji: na sprzedaż zawsze';
  r := public.claim_theme_gift('niepodleglosc');
  assert (r ->> 'amount')::integer = 30 and r -> 'cosmetic' ->> 'id' = 'niepodleglosc_hat_kotylion' and (r -> 'cosmetic' ->> 'new')::boolean, 'nagroda z kosmetykiem';
  assert (select source from public.owned_cosmetics where user_id = auth.uid() and cosmetic_id = 'niepodleglosc_hat_kotylion') = 'theme', 'kosmetyk z nagrody';
end $$;
-- 30 listopada: kalendarz jeszcze zamknięty
set mib.today = '2026-11-30';
do $$ begin assert not (public.advent() ->> 'open')::boolean and (public.advent() ->> 'today')::integer = 0, 'kalendarz zamknięty w listopadzie'; end $$;
select pg_temp.expect_error($q$select public.claim_advent(1)$q$, 'advent_closed');
-- 3 grudnia: okienka 1–3, nagroda dzienna z dodatkiem świątecznym
set mib.today = '2026-12-03';
do $$ declare r json; a json; begin
  r := public.claim_advent(1);
  assert (r ->> 'amount')::integer = 20 and r -> 'cosmetic' is not null and json_typeof(r -> 'cosmetic') = 'null', 'okienko 1: 20 coinsów';
  a := public.advent();
  assert (a ->> 'open')::boolean and (a ->> 'today')::integer = 3 and json_array_length(a -> 'days') = 24, 'kalendarz otwarty';
  assert (select (x ->> 'opened')::boolean and (x ->> 'coins')::integer = 20 from json_array_elements(a -> 'days') x where (x ->> 'day')::integer = 1), 'otwarte okienko pokazuje nagrodę';
  assert (select x -> 'coins' is null or json_typeof(x -> 'coins') = 'null' from json_array_elements(a -> 'days') x where (x ->> 'day')::integer = 2), 'zamknięte nie pokazuje nagrody';
  assert (select x ->> 'kind' from json_array_elements(a -> 'days') x where (x ->> 'day')::integer = 22) = 'cosmetic', 'wiadomo, że to kosmetyk';
  r := public.claim_daily();
  assert (r ->> 'amount')::integer = 25 and (r ->> 'bonus')::integer = 15, 'nagroda dzienna z dodatkiem świątecznym';
end $$;
select pg_temp.expect_error($q$select public.claim_advent(1)$q$, 'advent_opened');
select pg_temp.expect_error($q$select public.claim_advent(4)$q$, 'advent_locked');
select pg_temp.expect_error($q$select public.claim_advent(0)$q$, 'advent_locked');
select pg_temp.expect_error($q$select public.buy_cosmetic('adwent_hat_pompon')$q$, 'not_for_sale');
-- 21 grudnia: zaległe okienka i kosmetyki z kalendarza; maska zakłada się osobno od czapki
set mib.today = '2026-12-21';
do $$ declare r json; begin
  perform public.claim_advent(2);
  r := public.claim_advent(21);
  assert r -> 'cosmetic' ->> 'id' = 'adwent_mask_broda' and r -> 'cosmetic' ->> 'type' = 'mask', 'okienko 21: broda';
  perform public.claim_advent(20);
  assert (select source from public.owned_cosmetics where user_id = auth.uid() and cosmetic_id = 'adwent_mask_broda') = 'advent', 'kosmetyk z kalendarza';
  perform public.equip_cosmetic('mask', 'adwent_mask_broda');
  perform public.equip_cosmetic('hat', 'adwent_hat_pompon');
  assert (select equipped ->> 'mask' || ',' || (equipped ->> 'hat') from public.profiles where id = auth.uid()) = 'adwent_mask_broda,adwent_hat_pompon', 'maska razem z czapką';
end $$;
select pg_temp.expect_error($q$select public.equip_cosmetic('hat', 'adwent_mask_broda')$q$, 'not_owned');
select pg_temp.expect_error($q$select public.claim_advent(22)$q$, 'advent_locked');
-- 26 grudnia: ostatni dzień na zaległe (do 24 okienka), 27 grudnia zamknięty
set mib.today = '2026-12-26';
do $$ begin perform public.claim_advent(24); assert (public.advent() ->> 'today')::integer = 24, 'po Wigilii do okienka 24'; end $$;
set mib.today = '2026-12-27';
select pg_temp.expect_error($q$select public.claim_advent(23)$q$, 'advent_closed');
-- następny rok: znów nagroda i nowy kalendarz
set mib.today = '2027-11-09';
do $$ begin assert (select string_agg(id, ',') from public.my_theme_gifts()) = 'niepodleglosc', 'nagroda w następnym roku'; end $$;
set mib.today = '2027-12-01';
do $$ begin assert not (select bool_or((x ->> 'opened')::boolean) from json_array_elements(public.advent() -> 'days') x), 'nowy kalendarz'; end $$;
-- admin: dni kalendarza, wyłączony motyw zamyka kalendarz
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set mib.today = '2026-12-21';
select pg_temp.expect_error($q$select public.admin_set_advent_day(25, 10, null)$q$, 'advent_day_invalid');
select pg_temp.expect_error($q$select public.admin_set_advent_day(3, 0, null)$q$, 'advent_empty');
select pg_temp.expect_error($q$select public.admin_set_advent_day(3, 10, 'nie_ma')$q$, 'cosmetic_missing');
do $$ begin
  perform public.admin_set_advent_day(3, 40, 'zima_hat_elf');
  assert (select coins || ' ' || cosmetic_name || ' ' || opened from public.admin_advent() where day = 3) = '40 Czapka elfa 0', 'dzień zmieniony';
  assert (select opened from public.admin_advent() where day = 21) = 1, 'ile otwarło';
  perform public.admin_save_theme('boze', '12-01', '01-06', false, false, 0, null, 0, (select items from public.themes where id = 'boze'));
  assert not (public.advent() ->> 'open')::boolean, 'wyłączony motyw zamyka kalendarz';
  perform public.admin_save_theme('boze', '12-01', '01-06', true, false, 0, null, 0, (select items from public.themes where id = 'boze'));
  perform public.admin_save_cosmetic('zimowa_aura_snow', 'Śnieżyca', 'aura', null);
  perform public.admin_save_cosmetic('maska_test', 'Maska', 'mask', null);
end $$;
reset role;
reset mib.today;

-- ===== Profil MiB z konta Minecraft (0.26.0) =====
delete from private.hello_log;
-- konto zakładane przez funkcję mc-login (dane konta Minecraft w app_metadata): profil z nickiem z Minecrafta
insert into auth.users (id, email, raw_app_meta_data) values ('aaaaaaaa-0000-0000-0000-00000000c001', 'mc-1@mc.mib.invalid', '{"mc_uuid":"44444444-4444-4444-4444-444444444444","mc_name":"Steve"}');
-- zajęty nick dostaje dopisek, za krótki jest dopełniony, ten sam Minecraft drugi raz nie przejdzie
insert into auth.users (id, email, raw_app_meta_data) values ('aaaaaaaa-0000-0000-0000-00000000c002', 'mc-2@mc.mib.invalid', '{"mc_uuid":"55555555-5555-5555-5555-555555555555","mc_name":"steve"}');
insert into auth.users (id, email, raw_app_meta_data) values ('aaaaaaaa-0000-0000-0000-00000000c003', 'mc-3@mc.mib.invalid', '{"mc_uuid":"66666666-6666-6666-6666-666666666666","mc_name":"Al"}');
insert into auth.users (id, email, raw_app_meta_data) values ('aaaaaaaa-0000-0000-0000-00000000c004', 'mc-4@mc.mib.invalid', '{"mc_uuid":"77777777-7777-7777-7777-777777777771","mc_name":"Drugi_Nowy"}');
select pg_temp.expect_error($q$insert into auth.users (email, raw_app_meta_data) values ('mc-5@mc.mib.invalid', '{"mc_uuid":"44444444-4444-4444-4444-444444444444","mc_name":"Steve"}')$q$, 'mc_taken');
-- zwykła rejestracja z mc_uuid w danych gracza (user_metadata) niczego nie łączy
insert into auth.users (id, email, raw_user_meta_data) values ('aaaaaaaa-0000-0000-0000-00000000c006', 'hack@test.pl', '{"nick":"Podszywacz","mc_uuid":"88888888-8888-8888-8888-888888888888"}');
do $$ begin
  assert (select nick || ' ' || mc_name || ' ' || mc_uuid from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c001') = 'Steve Steve 44444444-4444-4444-4444-444444444444', 'profil z konta Minecraft';
  assert (select nick from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c002') = 'steve_1', 'zajęty nick z dopiskiem';
  assert (select nick from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c003') = 'Al_', 'krótki nick dopełniony';
  assert (select nick from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c004') = 'Drugi_Nowy_1', 'nick Drugi_Nowy zajęty';
  assert (select mc_uuid from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c006') is null, 'user_metadata nie łączy konta Minecraft';
end $$;
-- mc_account: tylko klucz serwisowy; zapisuje nowy nick z Minecrafta
set role service_role;
do $$ declare v json; begin
  v := public.mc_account('44444444-4444-4444-4444-444444444444', 'Steve2');
  assert v ->> 'user_id' = 'aaaaaaaa-0000-0000-0000-00000000c001' and v ->> 'email' = 'mc-1@mc.mib.invalid', 'konto po Minecrafcie';
  assert public.mc_account('99999999-9999-9999-9999-999999999999', 'Nikt') is null, 'brak konta';
end $$;
reset role;
do $$ begin assert (select mc_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c001') = 'Steve2', 'nowy nick z Minecrafta'; end $$;
set role authenticated;
select pg_temp.expect_error($q$select public.mc_account('44444444-4444-4444-4444-444444444444', 'Steve')$q$, 'permission denied');
reset role;
-- link_minecraft: profil e-mail łączy się z kontem potwierdzonym u Mojanga
insert into extensions.fake_mojang values ('Notch', 'cccccccccccccccccccccccccccccccc', '99999999999999999999999999999999'),
  ('Steve2', 'dddddddddddddddddddddddddddddddd', '44444444444444444444444444444444'), ('Inny', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', '12121212121212121212121212121212'),
  ('steve', 'abababababababababababababababab', '55555555555555555555555555555555');
-- profil Steve2 (z konta Minecraft) ma już kosmetyk: nie ustąpi profilowi e-mail
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('aaaaaaaa-0000-0000-0000-00000000c001', (select id from public.cosmetics order by id limit 1));
insert into auth.users (id, email, raw_user_meta_data) values ('aaaaaaaa-0000-0000-0000-00000000c007', 'mail7@test.pl', '{"nick":"Mailowy"}');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000c006';
do $$ begin
  assert public.link_minecraft('Notch', 'ffffffffffffffffffffffffffffffff') ->> 'error' = 'not_verified', 'Mojang nie potwierdził';
  assert public.link_minecraft('Steve2', 'dddddddddddddddddddddddddddddddd') ->> 'error' = 'mc_taken', 'konto Minecraft ma już inny profil';
  assert (public.link_minecraft('Notch', 'cccccccccccccccccccccccccccccccc') ->> 'ok')::boolean, 'połączone';
  assert public.link_minecraft('Inny', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') ->> 'error' = 'mc_other', 'profil ma już inne konto Minecraft';
  assert (public.link_minecraft('Notch', 'cccccccccccccccccccccccccccccccc') ->> 'ok')::boolean, 'ponowne połączenie tego samego konta';
end $$;
select pg_temp.expect_error($q$select public.link_minecraft('Zły nick', 'cccccccccccccccccccccccccccccccc')$q$, 'name_invalid');
-- pusty profil z samego konta Minecraft (steve_1) ustępuje profilowi e-mail tego gracza
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000c007';
do $$ begin assert (public.link_minecraft('steve', 'abababababababababababababababab') ->> 'ok')::boolean, 'przejęte od pustego profilu'; end $$;
reset role;
do $$ begin
  assert (select mc_name || ' ' || mc_uuid from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c006') = 'Notch 99999999-9999-9999-9999-999999999999', 'profil e-mail połączony';
  assert not exists (select 1 from auth.users where id = 'aaaaaaaa-0000-0000-0000-00000000c002'), 'pusty profil z konta Minecraft usunięty';
  assert (select mc_uuid from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c007') = '55555555-5555-5555-5555-555555555555', 'konto Minecraft przy profilu e-mail';
  assert not (select mc_auto from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c007'), 'profil e-mail nie jest „z konta Minecraft”';
  assert (select mc_auto from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000c001'), 'profil z konta Minecraft oznaczony';
end $$;
-- mib_hello dalej działa przez wspólną weryfikację
set role anon;
do $$ begin assert public.mib_hello('Notch', 'cccccccccccccccccccccccccccccccc') ->> 'name' = 'Notch', 'mib_hello'; end $$;
reset role;

-- ===== Admin z konta Minecraft (0.31.0) =====
-- dopóki nie ma profilu z kontem właściciela, admin się nie zmienia
do $$ begin assert exists (select 1 from private.admins where user_id = '22222222-2222-2222-2222-222222222222'), 'stary admin zostaje bez konta właściciela'; end $$;
-- profil założony kontem Minecraft ban19910k zostaje adminem, stary admin traci panel
insert into auth.users (id, email, raw_app_meta_data) values ('aaaaaaaa-0000-0000-0000-0000000ad001', 'mc-owner@mc.mib.invalid', '{"mc_uuid":"d9b57e25-d63d-46c8-ace3-93815017fc83","mc_name":"ban19910k"}');
do $$ begin
  assert (select array_agg(user_id) from private.admins) = array['aaaaaaaa-0000-0000-0000-0000000ad001']::uuid[], 'adminem tylko profil z kontem ban19910k';
end $$;
insert into extensions.fake_mojang values ('ban19910k', 'abababababababababababababababab', 'd9b57e25d63d46c8ace393815017fc83');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$ begin
  assert not public.is_admin(), 'bez potwierdzenia Mojanga nie';
  assert (public.admin_unlock('ban19910k', 'abababababababababababababababab') ->> 'ok')::boolean, 'konto ban19910k potwierdzone przez Mojanga odblokowuje panel';
  assert public.is_admin(), 'ban19910k widzi panel admina';
end $$;
-- inna sesja tego samego profilu (np. na innym komputerze) musi się potwierdzić sama
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-00000000000b';
do $$ begin assert not public.is_admin(), 'inna sesja bez potwierdzenia'; end $$;
select pg_temp.expect_error($q$select public.admin_stats()$q$, 'admin_locked');
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
-- po 12 godzinach trzeba potwierdzić jeszcze raz
reset role;
update private.admin_unlocks set until = now() - interval '1 minute' where session_id = '5e550000-0000-0000-0000-0000000000ad';
set role authenticated;
do $$ begin assert not public.is_admin(), 'odblokowanie wygasa'; end $$;
reset role;
update private.admin_unlocks set until = now() + interval '1 hour' where session_id = '5e550000-0000-0000-0000-0000000000ad';
set role authenticated;
do $$ begin assert public.is_admin(), 'ban19910k widzi panel admina'; end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin assert not public.is_admin(), 'stary profil admina już nie'; end $$;
select pg_temp.expect_error($q$select public.admin_stats()$q$, 'not_admin');
reset role;
-- ponowne uruchomienie schematu niczego nie psuje
do $$ begin perform private.sync_admins(); assert (select count(*) from private.admins) = 1, 'jeden admin'; end $$;

-- czapki z modelem 3D (0.33.0): podmienione raz w bazie sprzed 0.33.0, inne tekstury zmienione z panelu admina zostają
do $$ begin
  assert (select count(*) from public.cosmetics where id in ('zima_hat_mikolaj', 'zima_hat_renifer', 'zima_hat_elf', 'adwent_hat_pompon', 'sylwester_hat_cylinder',
    'wielkanoc_hat_uszy', 'primaaprilis_hat_blazen', 'dziendziecka_hat_smiglo', 'wakacje_hat_slomkowy', 'niepodleglosc_hat_kotylion')
    and position('mib-model'::bytea in decode(substr(texture, 23), 'base64')) > 0) = 10, 'dziesięć czapek z modelem 3D';
  assert (select texture from public.cosmetics where id = 'zima_hat_balwan') = 'data:image/png;base64,c3RhcmE=', 'zmiana z panelu admina została';
  assert exists (select 1 from private.migrations where id = 'czapki-0.33'), 'podmiana zapisana';
end $$;
-- nowe modele Plecaka-misia i Domku z piernika (0.35.0): podmienione raz, inne zmiany zostają
do $$ begin
  assert (select count(*) from public.cosmetics where id in ('back_mis', 'zima_back_piernik') and position('mib-model'::bytea in decode(substr(texture, 23), 'base64')) > 0) = 2, 'dwa nowe modele';
  assert (select texture from public.cosmetics where id = 'back_mib') = 'data:image/png;base64,c3RhcmE=', 'inny plecak bez zmian';
  assert exists (select 1 from private.migrations where id = 'tekstury-0.35'), 'podmiana zapisana';
end $$;
-- pety, ogony i plecaki (0.34.0): 114 nowych, po 9 w kolekcji każdego święta (bez powtórzeń po drugim uruchomieniu),
-- 4 tylko z kalendarza adwentowego (bez ceny), ceny całorocznych
do $$ begin
  assert (select count(*) from public.cosmetics where type in ('pet', 'tail', 'back') and id not in ('pet_t', 'tail_t', 'back_t')) = 114, '114 petów, ogonów i plecaków';
  -- (testy wyżej zmieniły kolekcje Halloween i Niepodległości)
  assert (select bool_and((select count(*) from unnest(t.items) x where x ~ '_(pet|tail|back)_') = 9) from public.themes t where t.id not in ('halloween', 'niepodleglosc')), 'po 9 w każdym święcie';
  assert (select bool_and(array_length(t.items, 1) = (select count(distinct x) from unnest(t.items) x)) from public.themes t), 'bez powtórzeń';
  assert (select array_agg(cosmetic_id order by day) from private.advent_days where day in (8, 12, 16, 18))
    = array['adwent_pet_pierniczek', 'adwent_tail_sople', 'adwent_back_prezenty', 'adwent_pet_sowa'], 'okienka kalendarza';
  assert (select bool_and(price is null) from public.cosmetics where id like 'adwent\_%' and type in ('pet', 'tail', 'back')), 'adwentowe nie na sprzedaż';
  assert (select price from public.cosmetics where id = 'pet_smok') = 1500 and (select price from public.cosmetics where id = 'tail_koci') = 800
    and (select price from public.cosmetics where id = 'back_mib') = 1000, 'ceny';
  assert not private.on_sale('zima_pet_pingwin', '2027-07-01') and private.on_sale('zima_pet_pingwin', '2026-12-20') and private.on_sale('pet_kotek', '2027-07-01'),
    'świąteczne tylko w czasie święta, całoroczne zawsze';
end $$;

-- wszystkie kosmetyki naraz (0.35.0)
insert into auth.users (id, email, raw_user_meta_data) values ('abcdef00-0000-0000-0000-000000000035', 'all@test.pl', '{"nick":"Wszystko"}');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$
declare n integer; u uuid := 'abcdef00-0000-0000-0000-000000000035';
begin
  perform public.admin_grant(u, 'cape_mib');
  n := public.admin_grant_all(u);
  assert n = (select count(*) from public.cosmetics) - 1, 'dane tylko brakujące';
  assert json_array_length(public.admin_player_cosmetics(u)) = (select count(*) from public.cosmetics), 'ma wszystkie';
  assert public.admin_grant_all(u) = 0, 'drugi raz nic';
end $$;
reset role;
update public.profiles set equipped = '{"cape": "cape_mib", "pet": "pet_t"}' where id = 'abcdef00-0000-0000-0000-000000000035';
set role authenticated;
do $$ begin
  assert public.admin_revoke_all('abcdef00-0000-0000-0000-000000000035') = (select count(*) from public.cosmetics), 'zabrane wszystkie';
  assert json_array_length(public.admin_player_cosmetics('abcdef00-0000-0000-0000-000000000035')) = 0, 'nic nie ma';
end $$;
select pg_temp.expect_error($q$select public.admin_grant_all('abcdef00-0000-0000-0000-0000000000ff')$q$, 'player_missing');
reset role;
do $$ begin assert (select equipped from public.profiles where id = 'abcdef00-0000-0000-0000-000000000035') = '{}', 'nic nie założone'; end $$;

-- wylogowanie wszystkich sesji admina raz (0.35.0): sesje innych graczy zostają
insert into auth.sessions (user_id) values ('aaaaaaaa-0000-0000-0000-0000000ad001'), ('aaaaaaaa-0000-0000-0000-0000000ad001'), (:'u2');
delete from private.migrations where id = 'sesje-admina-0.35';
\i ../../supabase/schema.sql
do $$ begin
  assert not exists (select 1 from auth.sessions where user_id = 'aaaaaaaa-0000-0000-0000-0000000ad001'), 'sesje admina usunięte';
  assert exists (select 1 from auth.sessions where user_id = '22222222-2222-2222-2222-222222222222'), 'sesje innych zostają';
  assert not exists (select 1 from private.admin_unlocks), 'odblokowania usunięte';
end $$;
insert into auth.sessions (user_id) values ('aaaaaaaa-0000-0000-0000-0000000ad001');
\i ../../supabase/schema.sql
do $$ begin assert exists (select 1 from auth.sessions where user_id = 'aaaaaaaa-0000-0000-0000-0000000ad001'), 'tylko raz'; end $$;

-- ===== Party (0.38.0) =====
insert into auth.users (id, email, raw_user_meta_data)
  select ('7a000000-0000-0000-0000-00000000000' || i)::uuid, 'party' || i || '@test.pl', json_build_object('nick', 'Party_' || i)::jsonb from generate_series(1, 9) i;
-- Party_1 przyjaźni się z 2..9, Party_2 z nikim więcej
insert into private.friends (from_id, to_id, accepted)
  select '7a000000-0000-0000-0000-000000000001', ('7a000000-0000-0000-0000-00000000000' || i)::uuid, true from generate_series(2, 9) i;
update public.profiles set mc_name = 'Party2_MC' where id = '7a000000-0000-0000-0000-000000000002';
set role authenticated;
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000001';
do $$
declare v bigint; st json;
begin
  assert public.party_state() is null, 'bez party';
  v := public.party_invite('7a000000-0000-0000-0000-000000000002');
  st := public.party_state();
  assert (st ->> 'id')::bigint = v and st ->> 'leader' = '7a000000-0000-0000-0000-000000000001', 'party założone przy pierwszym zaproszeniu';
  assert json_array_length(st -> 'members') = 1 and json_array_length(st -> 'invited') = 1, 'lider i zaproszony';
  assert public.party_invite('7a000000-0000-0000-0000-000000000002') = v, 'drugie zaproszenie tego samego nie psuje';
end $$;
select pg_temp.expect_error($q$select public.party_invite('11111111-1111-1111-1111-111111111111')$q$, 'party_not_friend');
select pg_temp.expect_error($q$select public.party_invite(auth.uid())$q$, 'party_not_friend');
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000002';
do $$
declare v bigint := (select party_id from public.party_invites());
begin
  assert (select leader_nick from public.party_invites()) = 'Party_1', 'zaproszenie od lidera';
  assert public.party_answer(v, true) = 'joined';
  assert json_array_length(public.party_state() -> 'members') = 2 and json_array_length(public.party_state() -> 'invited') = 0, 'w party';
  perform public.party_send('  Siema §cparty!  ');
  assert (select body from public.party_messages()) = 'Siema party!', 'czat party bez kodów kolorów';
  assert (select mine from public.party_messages()), 'moja wiadomość';
  assert (select mc_name from public.party_messages()) = 'Party2_MC', 'konto Minecraft nadawcy (główka skina)';
end $$;
-- zwykły członek nie zaprasza ani nie wyrzuca
select pg_temp.expect_error($q$select public.party_invite('7a000000-0000-0000-0000-000000000001')$q$, 'party_not_leader');
select pg_temp.expect_error($q$select public.party_kick('7a000000-0000-0000-0000-000000000001')$q$, 'party_not_leader');
select pg_temp.expect_error($q$select public.party_send(repeat('x', 301))$q$, 'message_long');
-- obecność członków: serwer widzą inni w party
select public.presence_ping(true, '1.21.11', 'play.mib.pl', false);
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000001';
do $$
declare m json;
begin
  select x into m from json_array_elements(public.party_state() -> 'members') x where x ->> 'nick' = 'Party_2';
  assert m ->> 'status' = 'game' and m ->> 'server' = 'play.mib.pl' and m ->> 'version' = '1.21.11', 'serwer członka party';
  assert (select nick from public.party_messages()) = 'Party_2', 'lider widzi czat';
  assert public.party_state() ->> 'me' = '7a000000-0000-0000-0000-000000000001', 'party_state zna mnie';
  assert (select mc_name from public.friends_list() where nick = 'Party_2') = 'Party2_MC', 'konto Minecraft znajomego (główka skina)';
  assert (select mc_name from public.friends_list() where nick = 'Party_3') is null, 'bez konta Minecraft';
  -- limit 8 razem z zaproszonymi
  for i in 3..8 loop perform public.party_invite(('7a000000-0000-0000-0000-00000000000' || i)::uuid); end loop;
end $$;
select pg_temp.expect_error($q$select public.party_invite('7a000000-0000-0000-0000-000000000009')$q$, 'party_full');
-- odrzucenie zwalnia miejsce
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000008';
do $$ begin assert public.party_answer((select party_id from public.party_invites()), false) = 'declined'; end $$;
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000001';
do $$ begin perform public.party_invite('7a000000-0000-0000-0000-000000000009'); end $$;
-- wyrzucenie i odejście lidera: party przechodzi na najdłużej obecnego
do $$ begin perform public.party_kick('7a000000-0000-0000-0000-000000000002'); assert json_array_length(public.party_state() -> 'members') = 1, 'wyrzucony'; end $$;
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000003';
do $$ begin perform public.party_answer((select party_id from public.party_invites()), true); end $$;
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000001';
do $$ begin perform public.party_leave(); assert public.party_state() is null, 'lider wyszedł'; end $$;
set request.jwt.claim.sub = '7a000000-0000-0000-0000-000000000003';
do $$ begin assert public.party_state() ->> 'leader' = '7a000000-0000-0000-0000-000000000003', 'nowy lider'; perform public.party_leave(); end $$;
reset role;
do $$ begin
  assert not exists (select 1 from private.parties p join private.party_members m on m.party_id = p.id where m.user_id::text like '7a000000%'), 'ostatni gasi światło';
end $$;
set role anon;
select pg_temp.expect_error($q$select public.party_state()$q$, 'permission denied');
reset role;

-- peleryna i plecak razem z dawnych wersji (0.38.0): raz zostaje sam plecak
update public.profiles set equipped = '{"cape": "cape_start", "back": "back_t", "hat": "hat_one"}' where id = '22222222-2222-2222-2222-222222222222';
delete from private.migrations where id = 'peleryna-plecak-0.38';
\i ../../supabase/schema.sql
do $$ begin
  assert (select equipped from public.profiles where id = '22222222-2222-2222-2222-222222222222') = '{"back": "back_t", "hat": "hat_one"}', 'peleryna zdjęta, plecak i czapka zostają';
end $$;

-- Peleryna 1000 graczy (0.38.0): bez cape_1k w bazie nic się nie dzieje i migracja czeka
do $$ begin
  assert not exists (select 1 from public.owned_cosmetics where cosmetic_id = 'cape_1k'), 'bez kosmetyku nikt nie ma';
  assert not exists (select 1 from private.migrations where id = 'peleryna-1k-0.38'), 'migracja czeka na kosmetyk';
end $$;
-- właściciel dodał ją w panelu admina: po uruchomieniu schematu mają ją wszyscy do MIB-001000
insert into public.cosmetics (id, name, type) values ('cape_1k', 'Peleryna 1000 graczy', 'cape');
\i ../../supabase/schema.sql
do $$ begin
  assert (select count(*) from public.owned_cosmetics o join public.profiles p on p.id = o.user_id where o.cosmetic_id = 'cape_1k' and o.source = 'founder')
    = (select count(*) from public.profiles where num <= 1000), 'każdy do MIB-001000';
  assert not exists (select 1 from public.owned_cosmetics o join public.profiles p on p.id = o.user_id where o.cosmetic_id = 'cape_1k' and p.num > 1000), 'MIB-001001 bez';
  assert exists (select 1 from private.migrations where id = 'peleryna-1k-0.38'), 'migracja zapisana';
end $$;
-- zabrana przez admina nie wraca przy kolejnym uruchomieniu schematu
delete from public.owned_cosmetics where cosmetic_id = 'cape_1k' and user_id = '22222222-2222-2222-2222-222222222222';
\i ../../supabase/schema.sql
do $$ begin
  assert not exists (select 1 from public.owned_cosmetics where cosmetic_id = 'cape_1k' and user_id = '22222222-2222-2222-2222-222222222222'), 'nie wraca';
end $$;
-- nowe profile: MIB-001000 dostaje od razu (e-mail i konto Minecraft), MIB-001001 już nie
select setval('public.profiles_num_seq', 999);
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ('1c000000-0000-0000-0000-000000001000', 'k1000@test.pl', 'x', '{"nick":"Gracz_1000"}');
insert into auth.users (id, email, raw_app_meta_data) values ('1c000000-0000-0000-0000-000000001001', 'k1001@test.pl', '{"mc_uuid":"1c000000-0000-4000-8000-000000001001","mc_name":"Gracz_1001"}');
do $$ begin
  assert (select num from public.profiles where id = '1c000000-0000-0000-0000-000000001000') = 1000, 'num 1000';
  assert exists (select 1 from public.owned_cosmetics where user_id = '1c000000-0000-0000-0000-000000001000' and cosmetic_id = 'cape_1k' and source = 'founder'), 'MIB-001000 ma pelerynę';
  assert (select num from public.profiles where id = '1c000000-0000-0000-0000-000000001001') = 1001, 'num 1001';
  assert not exists (select 1 from public.owned_cosmetics where user_id = '1c000000-0000-0000-0000-000000001001' and cosmetic_id = 'cape_1k'), 'MIB-001001 bez peleryny';
end $$;
select setval('public.profiles_num_seq', 998);
insert into auth.users (id, email, raw_app_meta_data) values ('1c000000-0000-0000-0000-000000000999', 'k999@test.pl', '{"mc_uuid":"1c000000-0000-4000-8000-000000000999","mc_name":"Gracz_999"}');
do $$ begin
  assert exists (select 1 from public.owned_cosmetics o join public.profiles p on p.id = o.user_id where p.num = 999 and o.cosmetic_id = 'cape_1k'), 'z kontem Minecraft też od razu';
end $$;

-- Wersja na telefon usunięta (0.45.0): baza z nagrodą za telefon (0.44.0) po ponownym uruchomieniu schematu jest czysta
create table if not exists private.mobile_players (mc_uuid uuid primary key, name text not null);
insert into public.cosmetics (id, name, type) values ('mobile_cape', 'Zasięg', 'cape'), ('mobile_pet', 'Telefonik', 'pet') on conflict do nothing;
insert into public.owned_cosmetics (user_id, cosmetic_id) values ('22222222-2222-2222-2222-222222222222', 'mobile_cape') on conflict do nothing;
insert into private.gifts (user_id, cosmetic_id, message) values ('22222222-2222-2222-2222-222222222222', 'mobile_pet', 'Nagroda za grę w MiB Client na telefonie');
update public.profiles set equipped = equipped || '{"cape":"mobile_cape"}' where id = '22222222-2222-2222-2222-222222222222';
\i ../../supabase/schema.sql
do $$ begin
  assert not exists (select 1 from public.cosmetics where id in ('mobile_cape', 'mobile_pet')), 'peleryna i pet za telefon usunięte';
  assert not exists (select 1 from public.owned_cosmetics where cosmetic_id in ('mobile_cape', 'mobile_pet')), 'nikt ich nie ma';
  assert not exists (select 1 from private.gifts where cosmetic_id in ('mobile_cape', 'mobile_pet')), 'bez czekających prezentów';
  assert (select equipped ->> 'cape' from public.profiles where id = '22222222-2222-2222-2222-222222222222') is null, 'zdjęta z gracza';
  assert to_regclass('private.mobile_players') is null, 'bez listy kont z telefonu';
  assert to_regprocedure('public.mobile_hello(text, text)') is null, 'bez funkcji mobile_hello';
end $$;

-- ===== Błędy launchera (0.47.3): zgłaszanie bez logowania, jeden wiersz na błąd, gracze, wersje, naprawione i powrót =====
reset role;
set role anon;
do $$ begin
  perform public.report_launcher_error('0123456789abcdef', 'ui', 'TypeError: x is null', 'at a (ui.js:1:2)', '0.47.2', 'darwin arm64 24.1.0', 'aaaaaaaaaaaaaaaa');
  perform public.report_launcher_error('0123456789abcdef', 'ui', 'TypeError: x is null', null, '0.47.3', 'win32 x64 10.0.22631', 'bbbbbbbbbbbbbbbb');
  perform public.report_launcher_error('0123456789abcdef', 'ui', 'TypeError: x is null', null, '0.47.3', 'win32 x64 10.0.22631', 'bbbbbbbbbbbbbbbb');
  perform public.report_launcher_error('fedcba9876543210', 'gl', 'Postać 3D straciła kontekst WebGL', null, 'zła', 'TempleOS', 'nie-hex');
end $$;
select pg_temp.expect_error($q$select public.report_launcher_error('zly', 'ui', 'x', null, '0.47.3', 'linux x64', 'aaaaaaaaaaaaaaaa')$q$, 'error_invalid');
select pg_temp.expect_error($q$select public.report_launcher_error('0123456789abcdef', 'inny', 'x', null, '0.47.3', 'linux x64', 'aaaaaaaaaaaaaaaa')$q$, 'error_invalid');
select pg_temp.expect_error($q$select public.admin_launcher_errors(false)$q$, 'permission denied');
select pg_temp.expect_error($q$select count(*) from private.launcher_errors$q$, 'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.admin_launcher_errors(false)$q$, 'not_admin');
-- admin: profil z kontem ban19910k, sesja potwierdzona przez Mojanga
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$ begin assert (public.admin_unlock('ban19910k', 'abababababababababababababababab') ->> 'ok')::boolean, 'panel odblokowany'; end $$;
do $$
declare r record;
begin
  select * into r from public.admin_launcher_errors(false) where message = 'TypeError: x is null';
  assert r.count = 3 and r.players = 2, 'jeden wiersz, 3 zgłoszenia, 2 graczy: ' || r.count || '/' || r.players;
  assert r.versions = array['0.47.2', '0.47.3'] and cardinality(r.systems) = 2 and r.stack = 'at a (ui.js:1:2)', 'wersje, systemy i stos';
  select * into r from public.admin_launcher_errors(false) where kind = 'gl';
  assert r.versions = '{}' and r.systems = '{}' and r.players = 1, 'złe wersje i systemy pominięte';
  assert public.admin_count_launcher_errors() = 2, 'licznik przy zakładce';
  perform public.admin_fix_launcher_error((select id from public.admin_launcher_errors(false) where message = 'TypeError: x is null'), true);
  assert (select fixed_ver from public.admin_launcher_errors(true) where message = 'TypeError: x is null') = '0.47.3', 'naprawiony w 0.47.3';
  assert public.admin_count_launcher_errors() = 1;
end $$;
reset role;
set role anon;
-- ta sama stara wersja: zostaje naprawiony; nowsza wersja: wraca do naprawy
select public.report_launcher_error('0123456789abcdef', 'ui', 'TypeError: x is null', null, '0.47.3', 'linux x64', 'cccccccccccccccc');
reset role;
do $$ begin
  assert (select fixed_at is not null from private.launcher_errors where hash = '0123456789abcdef'), 'ta sama wersja — dalej naprawiony';
end $$;
set role anon;
select public.report_launcher_error('0123456789abcdef', 'ui', 'TypeError: x is null', null, '0.47.10', 'linux x64', 'cccccccccccccccc');
reset role;
do $$ begin
  assert (select fixed_at is null and count = 5 and cardinality(installs) = 3 from private.launcher_errors where hash = '0123456789abcdef'), 'nowsza wersja (0.47.10 > 0.47.3) — wraca';
end $$;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$ begin
  perform public.admin_delete_launcher_error((select id from public.admin_launcher_errors(false) where kind = 'gl'));
  assert not exists (select 1 from public.admin_launcher_errors(false) where kind = 'gl'), 'usunięty';
end $$;
reset role;

-- ===== Zestawy kosmetyków (0.47.3): zapis założonych, zakładanie jednym kliknięciem, tylko posiadane, limit 10 =====
reset role;
insert into public.owned_cosmetics (user_id, cosmetic_id) values
  ('88888888-8888-8888-8888-888888888888', 'zima_hat_mikolaj'), ('88888888-8888-8888-8888-888888888888', 'back_mis'),
  ('88888888-8888-8888-8888-888888888888', 'halloween_hat_mummy')
  on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
do $$
declare v_a bigint; v_b bigint; r record; e jsonb;
begin
  perform public.equip_cosmetic('cape', null); perform public.equip_cosmetic('back', null);
  perform public.equip_cosmetic('aura', null); perform public.equip_cosmetic('wings', null);
  perform public.equip_cosmetic('mask', null); perform public.equip_cosmetic('pet', null); perform public.equip_cosmetic('tail', null);
  perform public.equip_cosmetic('hat', 'zima_hat_mikolaj');
  perform public.equip_cosmetic('back', 'back_mis');
  v_a := public.save_outfit('  Zima  ');
  perform public.equip_cosmetic('hat', 'halloween_hat_mummy');
  perform public.equip_cosmetic('back', null);
  v_b := public.save_outfit('Halloween');
  assert (select array_agg(name order by id) from public.my_outfits()) = array['Zima', 'Halloween'], 'dwa zestawy, nazwa bez spacji';
  e := public.wear_outfit(v_a);
  assert e = '{"hat": "zima_hat_mikolaj", "back": "back_mis"}'::jsonb, 'zestaw Zima założony: ' || e::text;
  assert (select equipped from public.profiles where id = auth.uid()) = e;
  e := public.wear_outfit(v_b);
  assert e = '{"hat": "halloween_hat_mummy"}'::jsonb, 'Halloween zdejmuje plecak';
  -- ta sama nazwa nadpisuje
  perform public.equip_cosmetic('back', 'back_mis');
  assert public.save_outfit('Halloween') = v_b, 'ta sama nazwa — ten sam zestaw';
  e := (select o.items from public.my_outfits() o where o.id = v_b);
  assert e = '{"hat": "halloween_hat_mummy", "back": "back_mis"}'::jsonb, 'nadpisany: ' || coalesce(e::text, 'null');
  assert (select missing from public.my_outfits() where id = v_a) = 0;
end $$;
-- przedmiot, którego gracz już nie ma, nie zakłada się
reset role;
delete from public.owned_cosmetics where user_id = '88888888-8888-8888-8888-888888888888' and cosmetic_id = 'back_mis';
set role authenticated;
do $$ begin
  assert (select missing from public.my_outfits() where name = 'Zima') = 1, 'brakuje plecaka';
  assert public.wear_outfit((select id from public.my_outfits() where name = 'Zima')) = '{"hat": "zima_hat_mikolaj"}'::jsonb, 'bez plecaka, którego nie ma';
end $$;
select pg_temp.expect_error($q$select public.save_outfit('')$q$, 'outfit_name_invalid');
select pg_temp.expect_error($q$select public.save_outfit(repeat('x', 25))$q$, 'outfit_name_invalid');
do $$ begin for i in 1..8 loop perform public.save_outfit('Zestaw ' || i); end loop; end $$;
select pg_temp.expect_error($q$select public.save_outfit('Jedenasty')$q$, 'outfit_limit');
do $$ begin perform public.save_outfit('Zestaw 1'); end $$; -- nadpisanie przy limicie działa
do $$ begin perform public.equip_cosmetic('hat', null); end $$;
select pg_temp.expect_error($q$select public.save_outfit('Pusty')$q$, 'outfit_empty');
-- cudzego zestawu nie da się założyć ani usunąć
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select pg_temp.expect_error($q$select public.wear_outfit((select id from private.outfits limit 1))$q$, 'permission denied');
do $$ declare v bigint; begin
  assert not exists (select 1 from public.my_outfits()), 'cudzych zestawów nie widać';
end $$;
reset role;
do $$ declare v bigint := (select id from private.outfits where name = 'Zima'); begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '99999999-9999-9999-9999-999999999999', true);
  begin perform public.wear_outfit(v); raise exception 'powinno odmówić'; exception when others then assert sqlerrm = 'outfit_missing', sqlerrm; end;
  perform public.delete_outfit(v);
end $$;
reset role;
do $$ begin assert exists (select 1 from private.outfits where name = 'Zima'), 'cudzy zestaw nie usunięty'; end $$;
set role authenticated;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
do $$ begin
  perform public.delete_outfit((select id from public.my_outfits() where name = 'Zima'));
  assert not exists (select 1 from public.my_outfits() where name = 'Zima'), 'usunięty';
end $$;
reset role;

-- ===== Kody na MiB Coins (0.47.4): same coinsy albo przedmiot z coinsami; przedmiot posiadany pominięty, coinsy i tak =====
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$
declare v json; r record;
begin
  v := public.admin_create_codes(null, 1, 10, null, null, 'coins500', 500);
  assert v::text = '["COINS500"]', 'kod tylko na coinsy';
  perform public.admin_create_codes('zima_hat_mikolaj', 1, 10, null, null, 'CZAPKA-COINS', 100);
  perform public.admin_create_codes('back_mis', 1, 10, null, null, 'MIS-COINS', 50);
  select * into r from public.admin_list_codes() where code = 'COINS500';
  assert r.coins = 500 and r.cosmetic_id is null and r.cosmetic_name is null, 'na liście: coinsy bez przedmiotu';
  assert (select coins from public.admin_list_codes() where code = 'TURNIEJ2026') = 0, 'stare kody bez coinsów';
  assert (select count(*) from json_array_elements_text(public.admin_create_codes(null, 3, 1, 30, null, null, 50))) = 3, 'losowe kody na coinsy';
end $$;
select pg_temp.expect_error($q$select public.admin_create_codes(null, 1, 1, null, null, null, 0)$q$, 'code_empty');
select pg_temp.expect_error($q$select public.admin_create_codes('', 1, 1, null, null, null, null)$q$, 'code_empty');
select pg_temp.expect_error($q$select public.admin_create_codes(null, 1, 1, null, null, null, 2000000)$q$, 'codes_invalid');
select pg_temp.expect_error($q$select public.admin_create_codes(null, 1, 1, null, null, null, -5)$q$, 'codes_invalid');
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.admin_create_codes(null, 1, 1, null, null, null, 100)$q$, 'not_admin');
do $$
declare r json; b integer;
begin
  r := public.redeem_code(' coins500 ');
  assert (r ->> 'coins')::int = 500 and (r ->> 'cosmetic_id') is null, 'same coinsy: ' || r::text;
  b := (r ->> 'balance')::int;
  assert (select delta from public.my_coin_log() order by id desc limit 1) = 500 and (select kind from public.my_coin_log() order by id desc limit 1) = 'code'
    and (select balance from public.my_coin_log() order by id desc limit 1) = b, 'w historii coinsów jako kod';
  r := public.redeem_code('CZAPKA-COINS');
  assert (r ->> 'cosmetic_id') is null and (r ->> 'coins')::int = 100 and (r ->> 'balance')::int = b + 100, 'czapka już jest, coinsy i tak: ' || r::text;
  r := public.redeem_code('MIS-COINS');
  assert (r ->> 'cosmetic_id') = 'back_mis' and (r ->> 'coins')::int = 50 and (r ->> 'balance')::int = b + 150, 'przedmiot i coinsy';
  assert exists (select 1 from public.owned_cosmetics where user_id = auth.uid() and cosmetic_id = 'back_mis'), 'plecak dodany';
end $$;
select pg_temp.expect_error($q$select public.redeem_code('COINS500')$q$, 'code_already_used');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$ begin
  assert (public.admin_shop_stats(30) ->> 'codes')::int >= 650, 'statystyki: coinsy z kodów';
  assert (select used_count from public.admin_list_codes() where code = 'COINS500') = 1;
end $$;
reset role;

-- okres próbny z wersji roboczej 1.1.0 wycofany: tabela i funkcja usunięte
do $$ begin
  assert to_regclass('private.trials') is null, 'bez tabeli okresu próbnego';
  assert not exists (select 1 from pg_proc where proname = 'trial_start'), 'bez funkcji trial_start';
end $$;

-- ===== Powroty graczy i używane funkcje (1.1.0): admin_retention, admin_features =====
reset role;
update public.profiles set created_at = now() - interval '40 days' where id = '88888888-8888-8888-8888-888888888888';
update public.profiles set created_at = now() - interval '10 days' where id = '99999999-9999-9999-9999-999999999999';
delete from private.activity where user_id in ('88888888-8888-8888-8888-888888888888', '99999999-9999-9999-9999-999999999999');
insert into private.activity (day, user_id, played) values
  (private.today() - 39, '88888888-8888-8888-8888-888888888888', true),
  (private.today() - 32, '88888888-8888-8888-8888-888888888888', false),
  (private.today() - 9, '88888888-8888-8888-8888-888888888888', true);
update public.profiles set settings = '{"style":{"p":"ocean"},"parts":{"bs":"outline"}}'::jsonb where id = '88888888-8888-8888-8888-888888888888';
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$
declare r json := public.admin_retention(); f json := public.admin_features(30);
begin
  -- dwa profile starsze niż dzień: sprzed 40 dni wracał (dzień, 8 i 31 dni później), sprzed 10 dni nie wrócił
  assert (r -> 'd1')::text = '{"base" : 2, "back" : 1}' and (r -> 'd7')::text = '{"base" : 2, "back" : 1}', 'powroty po 1 i 7 dniach: ' || r::text;
  assert (r -> 'd30')::text = '{"base" : 1, "back" : 1}', 'po 30 dniach liczy tylko profil sprzed 40 dni';
  assert (select (w ->> 'back7')::int from json_array_elements(r -> 'weeks') w where (w ->> 'week')::date <= current_date - 39 and (w ->> 'week')::date > current_date - 48) = 1, 'grupa tygodnia sprzed 40 dni';
  assert json_array_length(r -> 'weeks') between 1 and 8, 'grupy tygodniowe';
  assert (select bool_and((w ->> 'new')::int >= (w ->> 'back1')::int and (w ->> 'back1')::int >= (w ->> 'back7')::int) from json_array_elements(r -> 'weeks') w), 'wrócili ≤ nowi';
  assert (r -> 'active' ->> 'month')::int >= 1 and (r -> 'active' ->> 'week')::int <= (r -> 'active' ->> 'month')::int, 'aktywni';
  assert (f ->> 'days')::int = 30 and json_array_length(f -> 'rows') = 14, 'funkcje: ' || f::text;
  assert (select (x ->> 'users')::int from json_array_elements(f -> 'rows') x where x ->> 'id' = 'style') >= 1, 'własny motyw u aktywnego gracza';
  assert (select (x ->> 'users')::int from json_array_elements(f -> 'rows') x where x ->> 'id' = 'parts') >= 1, 'wygląd elementów';
  assert (select (x ->> 'users')::int from json_array_elements(f -> 'rows') x where x ->> 'id' = 'codes') >= 1, 'kody odebrane';
  assert (public.admin_features(1000) ->> 'days')::int = 90 and (public.admin_features(null) ->> 'days')::int = 30, 'okres 7–90 dni';
end $$;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$select public.admin_retention()$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_features(30)$q$, 'not_admin');
reset role;

-- ===== Wizytówka profilu (1.1.0): opis i ulubiony serwer, widoczne u znajomych, admin może wyczyścić =====
set role authenticated;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$
declare r json;
begin
  r := public.set_profile_card('  Gram PvP   co   wieczór  ', ' Play.Example.PL:25565 ');
  assert r ->> 'bio' = 'Gram PvP co wieczór' and r ->> 'fav_server' = 'play.example.pl:25565', 'wizytówka zapisana: ' || r::text;
  assert public.profile_card() ->> 'bio' = 'Gram PvP co wieczór', 'na własnej karcie';
  r := public.set_profile_card('', '');
  assert r ->> 'bio' is null and r ->> 'fav_server' is null, 'puste = bez opisu';
  perform public.set_profile_card('Gram PvP', 'mc.hypixel.net');
end $$;
select pg_temp.expect_error($q$select public.set_profile_card(repeat('x', 121), null)$q$, 'bio_invalid');
select pg_temp.expect_error($q$select public.set_profile_card(null, 'nie serwer!')$q$, 'server_invalid');
select pg_temp.expect_error($q$select public.set_profile_card(null, 'localhost')$q$, 'server_invalid');
select pg_temp.expect_error($q$select public.admin_clear_card('99999999-9999-9999-9999-999999999999')$q$, 'not_admin');
reset role;
select set_config('test.mib9', (select 'MIB-' || num from public.profiles where id = '99999999-9999-9999-9999-999999999999'), false);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$ begin
  assert (select bio from public.admin_find_players(current_setting('test.mib9'))) = 'Gram PvP', 'admin widzi opis';
  perform public.admin_clear_card('99999999-9999-9999-9999-999999999999');
  assert (select bio is null and fav_server is null from public.admin_find_players(current_setting('test.mib9'))), 'admin wyczyścił';
end $$;
reset role;

-- ===== Ankiety (1.1.0): admin dodaje, gracz głosuje (i zmienia głos), wyniki po głosie, koniec i usunięcie =====
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
do $$
declare id bigint;
begin
  id := public.admin_save_poll(null, ' Jaki tryb dodać? ', array['BedWars', '  ', 'SkyWars', 'Duels '], null);
  assert (select (x ->> 'options')::text from json_array_elements(public.admin_polls()) x where (x ->> 'id')::bigint = id) = '["BedWars","SkyWars","Duels"]', 'puste odpowiedzi pominięte';
  perform set_config('test.poll', id::text, false);
end $$;
select pg_temp.expect_error($q$select public.admin_save_poll(null, 'Pyt', array['a', 'b'], null)$q$, 'poll_question_invalid');
select pg_temp.expect_error($q$select public.admin_save_poll(null, 'Pytanie?', array['tylko jedna'], null)$q$, 'poll_options_invalid');
select pg_temp.expect_error($q$select public.admin_save_poll(null, 'Pytanie?', array['a', 'b'], now() - interval '1 hour')$q$, 'poll_end_past');
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select pg_temp.expect_error($q$select public.admin_save_poll(null, 'Pytanie?', array['a', 'b'], null)$q$, 'not_admin');
do $$
declare pid bigint := current_setting('test.poll')::bigint; l json; r json;
begin
  l := public.polls();
  assert (select x -> 'counts' from json_array_elements(l) x where (x ->> 'id')::bigint = pid)::text = 'null', 'wyniki dopiero po głosie';
  r := public.poll_vote(pid, 1);
  assert (r ->> 'my')::int = 1 and (r -> 'counts')::text = '[0, 1, 0]' and (r ->> 'total')::int = 1, 'głos: ' || r::text;
  r := public.poll_vote(pid, 2);
  assert (r -> 'counts')::text = '[0, 0, 1]' and (r ->> 'total')::int = 1, 'zmiana głosu';
end $$;
select pg_temp.expect_error($q$select public.poll_vote(current_setting('test.poll')::bigint, 3)$q$, 'poll_option_invalid');
select pg_temp.expect_error($q$select public.poll_vote(99999999, 0)$q$, 'poll_missing');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
select pg_temp.expect_error($q$select public.admin_save_poll(current_setting('test.poll')::bigint, 'Jaki tryb dodać?', array['A', 'B'], null)$q$, 'poll_has_votes');
do $$ begin
  perform public.admin_save_poll(current_setting('test.poll')::bigint, 'Jaki tryb dodać najpierw?', array['BedWars', 'SkyWars', 'Duels'], null);
  perform public.admin_close_poll(current_setting('test.poll')::bigint);
  assert not (select (x ->> 'active')::boolean from json_array_elements(public.admin_polls()) x where (x ->> 'id')::bigint = current_setting('test.poll')::bigint), 'zakończona';
end $$;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$ begin
  assert not exists (select 1 from json_array_elements(public.polls()) x where (x ->> 'id')::bigint = current_setting('test.poll')::bigint), 'zakończonej nie widać';
end $$;
select pg_temp.expect_error($q$select public.poll_vote(current_setting('test.poll')::bigint, 0)$q$, 'poll_closed');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
select public.admin_delete_poll(current_setting('test.poll')::bigint);
select pg_temp.expect_error($q$select public.admin_delete_poll(current_setting('test.poll')::bigint)$q$, 'poll_missing');
reset role;

-- 1.2.0: aktywne sesje profilu, znaczek „Zweryfikowany”, zgłoszenie podszywania się pod admina
reset role;
insert into auth.sessions (id, user_id) values ('5e5e5e5e-0000-0000-0000-000000000001', '55555555-5555-5555-5555-555555555555'),
  ('5e5e5e5e-0000-0000-0000-000000000002', '55555555-5555-5555-5555-555555555555'), ('5e5e5e5e-0000-0000-0000-000000000003', '66666666-6666-6666-6666-666666666666');
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
set request.jwt.claim.session_id = '5e5e5e5e-0000-0000-0000-000000000001';
select public.session_hello('Windows · MiB Client 1.2.0');
do $$ begin
  assert (select count(*) from public.my_sessions()) = 2, 'dwie sesje, cudzej nie widać';
  assert (select label from public.my_sessions() where current) = 'Windows · MiB Client 1.2.0', 'ten komputer z nazwą';
  assert (select label from public.my_sessions() where not current) = 'Inne urządzenie', 'druga bez nazwy';
  assert public.end_other_sessions() = 1, 'wylogowanie innych';
  assert (select count(*) from public.my_sessions()) = 1;
end $$;
select public.end_session('5e5e5e5e-0000-0000-0000-000000000003');
reset role;
do $$ begin assert exists (select 1 from auth.sessions where id = '5e5e5e5e-0000-0000-0000-000000000003'), 'cudzej sesji nie da się zakończyć'; end $$;
set request.jwt.claim.session_id = '';
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select pg_temp.expect_error($q$select public.admin_set_creator('66666666-6666-6666-6666-666666666666', true)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.report_user('22222222-2222-2222-2222-222222222222', null, 'kłamie', null)$q$, 'report_reason');
do $$ begin assert public.report_user('77777777-7777-7777-7777-777777777777', null, 'impersonation', 'Pisze, że jest adminem MiB') > 0, 'zgłoszenie podszywania'; end $$;
reset role;
do $$ begin
  assert private.verified('aaaaaaaa-0000-0000-0000-0000000ad001') = 'admin', 'admin zweryfikowany (właściciel)';
  assert private.verified('55555555-5555-5555-5555-555555555555') is null;
end $$;
update public.profiles set creator = true where id = '55555555-5555-5555-5555-555555555555';
do $$ begin assert private.verified('55555555-5555-5555-5555-555555555555') = 'creator', 'twórca'; end $$;
update public.profiles set creator = false where id = '55555555-5555-5555-5555-555555555555';
set role anon;
select pg_temp.expect_error($q$select public.my_sessions()$q$, 'permission denied');
reset role;

-- 1.2.0 panel admina: role, ochrona kont, ban czasowy, wyciszenie, odwołania, wiadomość od administracji, komunikat,
-- nazwy, wersje launchera, zwrot zakupu, rabat na rodzaj
reset role;
insert into private.admin_unlocks (session_id, user_id, until) values ('5e550000-0000-0000-0000-0000000000ad', 'aaaaaaaa-0000-0000-0000-0000000ad001', now() + interval '1 hour')
  on conflict (session_id) do update set user_id = excluded.user_id, until = excluded.until;
insert into private.admin_unlocks (session_id, user_id, until) values ('5e550000-0000-0000-0000-0000000000c1', '55555555-5555-5555-5555-555555555555', now() + interval '1 hour')
  on conflict (session_id) do update set user_id = excluded.user_id, until = excluded.until;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
select public.admin_set_staff('55555555-5555-5555-5555-555555555555', 'helper');
select pg_temp.expect_error($q$select public.admin_set_staff('aaaaaaaa-0000-0000-0000-0000000ad001', 'helper')$q$, 'cannot_ban_admin');
select pg_temp.expect_error($q$select public.admin_set_staff('55555555-5555-5555-5555-555555555555', 'szef')$q$, 'role_invalid');
do $$ begin
  assert (select role from public.admin_list_staff() where nick = 'Zapraszam') = 'helper', 'lista ról';
  perform public.admin_set_creator('77777777-7777-7777-7777-777777777777', true);
end $$;
-- pomocnik: zgłoszenia, ostrzeżenia i wyciszenie do 24 h; bez banów, e-maili i coinsów
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000c1';
do $$ begin
  assert (public.admin_status() ->> 'role') = 'helper' and (public.admin_status() ->> 'unlocked')::boolean, 'pomocnik odblokowany';
  assert public.admin_count_new_reports() >= 0, 'pomocnik widzi zgłoszenia';
  assert (select email is null and coins is null from public.admin_find_players('MIB-000007')), 'pomocnik bez e-maila i coinsów';
  assert public.admin_mute('77777777-7777-7777-7777-777777777777', 60) > now(), 'wyciszenie na godzinę';
end $$;
select pg_temp.expect_error($q$select public.admin_mute('77777777-7777-7777-7777-777777777777', 2000)$q$, 'mute_minutes');
select pg_temp.expect_error($q$select public.admin_ban('77777777-7777-7777-7777-777777777777', 'x', null, 1)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_give_coins('77777777-7777-7777-7777-777777777777', 5, null)$q$, 'not_admin');
select pg_temp.expect_error($q$select public.admin_warn('aaaaaaaa-0000-0000-0000-0000000ad001', 'x', null)$q$, 'cannot_ban_admin');
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select pg_temp.expect_error($q$select public.party_send('hej')$q$, 'muted');
-- ban czasowy i odwołanie
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
set request.jwt.claim.session_id = '5e550000-0000-0000-0000-0000000000ad';
select pg_temp.expect_error($q$select public.admin_warn('55555555-5555-5555-5555-555555555555', 'x', null)$q$, 'cannot_ban_admin');
select public.admin_mute('77777777-7777-7777-7777-777777777777', 0);
select public.admin_ban('77777777-7777-7777-7777-777777777777', 'Spam w czacie', null, 7);
select pg_temp.expect_error($q$select public.admin_ban('77777777-7777-7777-7777-777777777777', 'x', null, 400)$q$, 'ban_days');
do $$ begin
  assert (select ban_reason like 'Spam w czacie (do %' from public.admin_list_banned() where id = '77777777-7777-7777-7777-777777777777'), 'ban czasowy z datą';
  assert (public.admin_player_view('77777777-7777-7777-7777-777777777777') ->> 'creator')::boolean, 'twórca w podglądzie';
end $$;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select pg_temp.expect_error($q$select public.ban_appeal('krótko')$q$, 'appeal_length');
do $$ begin perform set_config('test.appeal', public.ban_appeal('To był mój brat, przepraszam i obiecuję poprawę.')::text, false); end $$;
select pg_temp.expect_error($q$select public.ban_appeal('Jeszcze jedno odwołanie od razu.')$q$, 'appeal_open');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$ begin
  assert exists (select 1 from public.admin_appeals(true) where id = current_setting('test.appeal')::bigint), 'odwołanie w panelu';
  perform public.admin_answer_appeal(current_setting('test.appeal')::bigint, true, 'Dajemy szansę.');
end $$;
reset role;
do $$ begin assert not private.is_banned('77777777-7777-7777-7777-777777777777'), 'przyjęte odwołanie zdejmuje bana'; end $$;
update public.profiles set banned_at = now() - interval '10 days', banned_until = now() - interval '1 day' where id = '66666666-6666-6666-6666-666666666666';
do $$ begin assert not private.is_banned('66666666-6666-6666-6666-666666666666'), 'ban czasowy wygasa sam'; end $$;
update public.profiles set banned_at = null, banned_until = null where id = '66666666-6666-6666-6666-666666666666';
-- wiadomość od administracji i komunikat do grających
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$ begin
  perform public.admin_message('77777777-7777-7777-7777-777777777777', 'Witaj ponownie', 'Pamiętaj o zasadach czatu.');
  perform public.admin_broadcast('Prace na serwerze MiB za 5 minut', 15);
end $$;
select pg_temp.expect_error($q$select public.admin_broadcast('x', 5000)$q$, 'broadcast_minutes');
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$
declare m bigint;
begin
  select id into m from public.my_staff_messages() where title = 'Witaj ponownie';
  assert m is not null, 'gracz widzi wiadomość od administracji';
  perform public.staff_message_read(m);
  assert not exists (select 1 from public.my_staff_messages()), 'przeczytana';
end $$;
set role anon;
do $$ begin assert (public.live_broadcast() ->> 'body') = 'Prace na serwerze MiB za 5 minut', 'komunikat widać bez logowania'; end $$;
select public.launcher_hello('0123456789abcdef', '1.2.0', 'win32');
select public.launcher_hello('zle', '1.2.0', 'win32');
select pg_temp.expect_error($q$select public.my_staff_messages()$q$, 'permission denied');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$
declare s json := public.admin_launcher_stats();
begin
  assert (s ->> 'total')::int = 1 and (s -> 'versions' -> 0 ->> 'version') = '1.2.0' and (s -> 'systems' -> 0 ->> 'os') = 'win32', 'wersje i systemy: ' || s::text;
  perform public.admin_end_broadcast();
end $$;
-- rabat na rodzaj i zwrot zakupu
do $$ begin
  perform public.admin_save_discount('cape', 50, now() + interval '1 day');
  perform public.admin_give_coins('77777777-7777-7777-7777-777777777777', 1000, 'test');
end $$;
select pg_temp.expect_error($q$select public.admin_save_discount('cape', 95, now() + interval '1 day')$q$, 'discount_invalid');
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$
declare s json := public.shop(); r json; c0 integer;
begin
  assert (select (x ->> 'sale')::int from json_array_elements(s -> 'items') x where x ->> 'id' = 't12_cape_e') = 50, 'rabat −50% na peleryny';
  assert (select (x ->> 'price')::int from json_array_elements(s -> 'items') x where x ->> 'id' = 't12_cape_e') = 200, 'cena po rabacie';
  c0 := (s ->> 'coins')::int;
  r := public.buy_cosmetic('t12_cape_e');
  assert (r ->> 'coins')::int = c0 - 200, 'zakup po rabacie';
end $$;
reset role;
select set_config('test.refund', id::text, false) from private.coin_log where user_id = '77777777-7777-7777-7777-777777777777' and kind = 'buy' and item = 't12_cape_e' order by id desc limit 1;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$
declare l bigint := current_setting('test.refund')::bigint; v integer;
begin
  v := public.admin_refund(l);
  assert v > 0, 'saldo po zwrocie';
  perform public.admin_set_staff('55555555-5555-5555-5555-555555555555', null);
  perform public.admin_set_creator('77777777-7777-7777-7777-777777777777', false);
end $$;
select pg_temp.expect_error($q$select public.admin_refund(current_setting('test.refund')::bigint)$q$, 'refund_done');
reset role;
delete from private.discounts;
do $$ begin assert not exists (select 1 from public.owned_cosmetics where user_id = '77777777-7777-7777-7777-777777777777' and cosmetic_id = 't12_cape_e'), 'zwrot zabiera przedmiot'; end $$;

-- ===== Mody i launcher (od 1.2.0): minimalna wersja, lista złych modów, oceny i popularne mody =====
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
do $$
declare b bigint;
begin
  perform public.admin_set_config('min_version', '1.2.0');
  assert (select value from public.app_config where key = 'min_version') = '1.2.0', 'minimalna wersja zapisana';
  b := public.admin_save_bad_mod(null, 'ZlyMod', '1.21', '2.0.0', 'Wysypuje grę przy starcie');
  assert (select mod_id from public.bad_mods where id = b) = 'zlymod', 'id moda małymi literami';
  perform public.admin_save_bad_mod(b, 'zlymod', null, null, 'Niebezpieczny — kradnie konta');
  assert (select game is null and below is null from public.bad_mods where id = b), 'zmiana wpisu';
end $$;
select pg_temp.expect_error($q$select public.admin_set_config('min_version', '1.2')$q$, 'min_version_invalid');
select pg_temp.expect_error($q$select public.admin_set_config('cokolwiek', '1')$q$, 'config_key');
select pg_temp.expect_error($q$select public.admin_save_bad_mod(null, 'zly mod!', null, null, 'Powód')$q$, 'bad_mod_invalid');
select pg_temp.expect_error($q$select public.admin_save_bad_mod(null, 'mod', null, null, 'x')$q$, 'bad_mod_invalid');
-- oceny: gracz 7 i 5 oceniają sodium, banowany się nie liczy
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select public.rate_mod('sodium', 5);
select public.rate_mod('sodium', 4);
select public.rate_mod('iris', 3);
select pg_temp.expect_error($q$select public.rate_mod('sodium', 6)$q$, 'stars_invalid');
select pg_temp.expect_error($q$select public.rate_mod('zły/mod', 3)$q$, 'mod_invalid');
select public.mod_installed('sodium', '1.21.11');
select public.mod_installed('iris', '1.21.11');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select public.rate_mod('sodium', 2);
select public.mod_installed('sodium', 'zle');
do $$
declare r record;
begin
  select * into r from public.mod_ratings(array['sodium', 'iris', 'brak']) where project = 'sodium';
  assert r.n = 2 and r.avg = 3.0 and r.mine = 2 and r.players = 2, 'średnia sodium: ' || r::text;
  select * into r from public.mod_ratings(array['sodium', 'iris', 'brak']) where project = 'brak';
  assert r.n = 0 and r.avg is null and r.players = 0, 'mod bez ocen: ' || r::text;
  assert (select count(*) from public.mod_ratings(array['sodium', 'iris', 'brak', 'zły/mod'])) = 3, 'zły adres pominięty';
  assert (select n from public.popular_mods(10) where project = 'sodium') = 2, 'sodium popularne';
  assert not exists (select 1 from public.popular_mods(10) where project = 'iris'), 'jedna osoba to za mało';
  perform public.rate_mod('sodium', 0);
  assert (select n from public.mod_ratings(array['sodium'])) = 1, 'ocena usunięta';
end $$;
set role anon;
do $$ begin
  assert (select mine from public.mod_ratings(array['sodium'])) is null, 'bez logowania bez własnej oceny';
  assert exists (select 1 from public.bad_mods where mod_id = 'zlymod'), 'lista złych modów bez logowania';
  assert (select value from public.app_config where key = 'min_version') = '1.2.0', 'minimalna wersja bez logowania';
end $$;
select pg_temp.expect_error($q$select public.rate_mod('sodium', 5)$q$, 'permission denied');
select pg_temp.expect_error($q$select public.mod_installed('sodium', null)$q$, 'permission denied');
select pg_temp.expect_error($q$insert into public.bad_mods (mod_id, reason) values ('x', 'yyy')$q$, 'permission denied');
reset role;
delete from public.bad_mods; delete from public.app_config where key = 'min_version';

-- ===== Emotki ze sklepu widoczne w grze (od 1.2.0) =====
reset role;
insert into private.mib_players (uuid, name, user_id, token_hash) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'Tancerz', '77777777-7777-7777-7777-777777777777', encode(extensions.digest('tokA', 'sha256'), 'hex')),
  ('b2b2b2b2-0000-4000-8000-000000000002', 'Widz', null, encode(extensions.digest('tokB', 'sha256'), 'hex'))
  on conflict (uuid) do update set token_hash = excluded.token_hash, user_id = excluded.user_id;
set role anon;
do $$
declare r record;
begin
  assert public.mib_emote('a1a1a1a1-0000-4000-8000-000000000001', 'tokA', 'wave', 3000), 'darmowa emotka';
  assert not public.mib_emote('a1a1a1a1-0000-4000-8000-000000000001', 'tokA', 'dance', 3000), 'najwyżej jedna na sekundę';
  assert not public.mib_emote('a1a1a1a1-0000-4000-8000-000000000001', 'zly', 'wave', 3000), 'zły token';
  assert not public.mib_emote('b2b2b2b2-0000-4000-8000-000000000002', 'tokB', 'heart', 3000), 'emotka ze sklepu tylko kupiona';
  assert not public.mib_emote('b2b2b2b2-0000-4000-8000-000000000002', 'tokB', 'nieznana', 3000), 'nieznana emotka';
  select * into r from public.mib_emotes('b2b2b2b2-0000-4000-8000-000000000002', 'tokB', array['a1a1a1a1-0000-4000-8000-000000000001']::uuid[], null);
  assert r.emote = 'wave' and r.len = 3000 and r.age between 0 and 2000 and r.name = 'Tancerz', 'emotka gracza obok: ' || r::text;
  assert (select count(*) from public.mib_emotes('b2b2b2b2-0000-4000-8000-000000000002', 'tokB', null, array['TANCERZ'])) = 1, 'po nicku';
  assert (select count(*) from public.mib_emotes('b2b2b2b2-0000-4000-8000-000000000002', 'zly', null, array['Tancerz'])) = 0, 'zły token: nic';
  assert (select count(*) from public.mib_emotes('a1a1a1a1-0000-4000-8000-000000000001', 'tokA', null, array['Tancerz'])) = 0, 'bez własnej';
end $$;
reset role;
-- kupiona emotka ze sklepu; po czasie emotki już jej nie widać
insert into public.owned_cosmetics (user_id, cosmetic_id, source) values ('77777777-7777-7777-7777-777777777777', 'emote_heart', 'shop') on conflict do nothing;
update private.mib_players set emote_at = now() - interval '5 seconds' where uuid = 'a1a1a1a1-0000-4000-8000-000000000001';
set role anon;
do $$ begin
  assert (select count(*) from public.mib_emotes('b2b2b2b2-0000-4000-8000-000000000002', 'tokB', null, array['Tancerz'])) = 0, 'po czasie emotki';
  assert public.mib_emote('a1a1a1a1-0000-4000-8000-000000000001', 'tokA', 'heart', 99999), 'kupiona emotka';
  assert (select len from public.mib_emotes('b2b2b2b2-0000-4000-8000-000000000002', 'tokB', null, array['Tancerz'])) = 15000, 'czas najwyżej 15 s';
end $$;
set role authenticated;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$
declare s json := public.shop();
begin
  assert (select x ->> 'type' from json_array_elements(s -> 'items') x where x ->> 'id' = 'emote_robot') = 'emote', 'emotki w sklepie';
  assert (select (x ->> 'rarity') from json_array_elements(s -> 'items') x where x ->> 'id' = 'emote_robot') = 'epic';
end $$;
select pg_temp.expect_error($q$select public.equip_cosmetic('emote', 'emote_heart')$q$, 'cosmetic_type_invalid');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000ad001';
select public.admin_save_cosmetic('emote_heart', 'Serduszko', 'emote', null);
select pg_temp.expect_error($q$select public.admin_save_cosmetic('emote_nowa', 'Nowa', 'emote', null)$q$, 'emote_new');
select pg_temp.expect_error($q$select public.admin_save_cosmetic('emote_heart', 'Peleryna', 'cape', null)$q$, 'emote_new');
do $$ begin assert (select name from public.cosmetics where id = 'emote_heart') = 'Serduszko', 'nazwa emotki zmieniona'; end $$;
reset role;
delete from private.mib_players where uuid in ('a1a1a1a1-0000-4000-8000-000000000001', 'b2b2b2b2-0000-4000-8000-000000000002');

-- ===== Kod serwera dla znajomych (od 1.2.2): MiBClient#1234 — otwarcie, ten sam adres = ten sam kod, dołączenie, blokada,
-- wygaśnięcie, zamknięcie, limit sprawdzeń, tylko publiczne adresy, bez anon =====
-- gospodarz: profil 77777777 (Tancerz z testu emotek), gość: 99999999 (z testu ankiet)
reset role;
select set_config('test.srvhost', (select nick from public.profiles where id = '77777777-7777-7777-7777-777777777777'), false);
set role authenticated;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select pg_temp.expect_error($q$select public.server_code_open('http://zly.example.com', '1.21.11')$q$, 'server_address_invalid');
select pg_temp.expect_error($q$select public.server_code_open('zly.example.com', '1.21.11')$q$, 'server_address_invalid');
select pg_temp.expect_error($q$select public.server_code_open('192.168.1.5:25565', '1.21.11')$q$, 'server_address_invalid');
select pg_temp.expect_error($q$select public.server_code_open('100.72.1.9', '1.8.9')$q$, 'server_address_invalid');
select pg_temp.expect_error($q$select public.server_code_open('127.0.0.1', '1.8.9')$q$, 'server_address_invalid');
select pg_temp.expect_error($q$select public.server_code_open('83.10.20.30:99999', '1.8.9')$q$, 'server_address_invalid');
select pg_temp.expect_error($q$select public.server_code_open('kot.eu.e4mc.link', 'abc')$q$, 'version_invalid');
do $$
declare c1 integer; c2 integer;
begin
  c1 := public.server_code_open('Kot.EU.e4mc.link', '1.21.11');
  assert c1 between 1000 and 9999, 'kod 4 cyfry: ' || c1;
  c2 := public.server_code_open('kot.eu.e4mc.link', '1.21.11');
  assert c1 = c2, 'ten sam adres — ten sam kod';
  perform set_config('test.srvcode', c1::text, false);
  c2 := public.server_code_open('83.10.20.30', '1.8.9');
end $$;
reset role;
do $$ begin assert (select count(*) from private.server_codes where owner = '77777777-7777-7777-7777-777777777777') = 1, 'jeden kod na gracza'; end $$;
set role authenticated;
do $$
declare c1 integer;
begin
  perform public.server_code_close();
  c1 := public.server_code_open('kot.eu.e4mc.link', '1.21.11');
  perform set_config('test.srvcode', c1::text, false);
  assert public.server_code_ping(), 'odświeżenie';
end $$;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$
declare r json := public.server_code_join(current_setting('test.srvcode')::integer);
begin
  assert r ->> 'address' = 'kot.eu.e4mc.link' and r ->> 'version' = '1.21.11' and r ->> 'host' = current_setting('test.srvhost') and not (r ->> 'mine')::boolean, 'dołączenie: ' || r::text;
  assert not public.server_code_ping(), 'gość nie ma serwera';
end $$;
select pg_temp.expect_error($q$select public.server_code_join(case when current_setting('test.srvcode')::integer = 1000 then 1001 else 1000 end)$q$, 'server_code_missing');
reset role;
insert into private.blocks (user_id, blocked_id) values ('77777777-7777-7777-7777-777777777777', '99999999-9999-9999-9999-999999999999');
set role authenticated;
select pg_temp.expect_error($q$select public.server_code_join(current_setting('test.srvcode')::integer)$q$, 'server_code_missing');
reset role;
delete from private.blocks where user_id = '77777777-7777-7777-7777-777777777777';
update private.server_codes set seen_at = now() - interval '6 minutes' where owner = '77777777-7777-7777-7777-777777777777';
set role authenticated;
select pg_temp.expect_error($q$select public.server_code_join(current_setting('test.srvcode')::integer)$q$, 'server_code_missing');
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$ begin assert public.server_code_ping(), 'gospodarz odświeża'; end $$;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$ begin assert public.server_code_join(current_setting('test.srvcode')::integer) ->> 'host' = current_setting('test.srvhost'), 'po odświeżeniu znowu działa'; end $$;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select public.server_code_close();
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select pg_temp.expect_error($q$select public.server_code_join(current_setting('test.srvcode')::integer)$q$, 'server_code_missing');
reset role;
insert into private.server_code_lookups (user_id) select '99999999-9999-9999-9999-999999999999' from generate_series(1, 15);
set role authenticated;
select pg_temp.expect_error($q$select public.server_code_join(1234)$q$, 'rate_limited');
reset role;
update public.profiles set banned_at = now() where id = '77777777-7777-7777-7777-777777777777';
set role authenticated;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select pg_temp.expect_error($q$select public.server_code_open('kot.eu.e4mc.link', '1.21.11')$q$, 'banned');
set role anon;
select pg_temp.expect_error($q$select public.server_code_join(1234)$q$, 'permission denied');
reset role;
update public.profiles set banned_at = null where id = '77777777-7777-7777-7777-777777777777';
delete from private.server_code_lookups where user_id = '99999999-9999-9999-9999-999999999999';

-- ===== Test bezpieczeństwa bazy (od 1.2.0; w CI zadanie „sql” w desktop.yml) =====
-- Nowa tabela albo funkcja widoczna z zewnątrz musi trafić na jedną z list poniżej — świadomie, a nie przez przypadek.
reset role;
do $$
declare x text;
begin
  -- każda tabela w public ma RLS
  select string_agg(c.relname, ', ') into x from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  assert x is null, 'tabele bez RLS: ' || x;
  -- schemat private zamknięty: bez USAGE, bez praw do tabel i funkcji
  assert not has_schema_privilege('anon', 'private', 'usage') and not has_schema_privilege('authenticated', 'private', 'usage'), 'schemat private otwarty';
  select string_agg(c.relname || ' (' || r || ')', ', ') into x from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon', 'authenticated']) r
    where n.nspname = 'private' and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r, c.oid, 'select,insert,update,delete');
  assert x is null, 'tabele private dostępne: ' || x;
  select string_agg(p.oid::regprocedure::text || ' (' || r || ')', ', ') into x from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
    where n.nspname = 'private' and has_function_privilege(r, p.oid, 'execute');
  assert x is null, 'funkcje private dostępne: ' || x;
  -- funkcje security definer zawsze ze stałym search_path
  select string_agg(p.oid::regprocedure::text, ', ') into x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  assert x is null, 'security definer bez search_path: ' || x;
  -- panel admina tylko dla zalogowanych (i tak każda funkcja sprawdza admina)
  select string_agg(p.oid::regprocedure::text, ', ') into x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'admin\_%' and has_function_privilege('anon', p.oid, 'execute');
  assert x is null, 'funkcje admina dla anon: ' || x;
  -- zapis do tabel public tylko tam, gdzie gracz ma swoje wiersze (zasady RLS z auth.uid())
  select string_agg(c.relname || ' (' || r || ')', ', ') into x from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon', 'authenticated']) r
    where n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege(r, c.oid, 'insert,update,delete,truncate')
      and not (r = 'authenticated' and c.relname in ('mod_backups'));
  assert x is null, 'zapis do tabel public: ' || x;
  assert (select bool_and(coalesce(pol.qual, '') like '%auth.uid()%' and coalesce(pol.with_check, pol.qual, '') like '%auth.uid()%')
          from pg_policies pol where pol.schemaname = 'public' and pol.tablename = 'mod_backups'), 'mod_backups tylko własne wiersze';
  -- bez logowania czytać można tylko te tabele
  select string_agg(c.relname, ', ') into x from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege('anon', c.oid, 'select')
      and c.relname not in ('announcements', 'app_config', 'themes', 'cosmetics', 'cosmetic_colors', 'bad_mods');
  assert x is null, 'nowe tabele czytelne bez logowania: ' || x;
  -- bez logowania wywołać można tylko te funkcje
  select string_agg(p.oid::regprocedure::text, ', ') into x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('nick_available', 'reset_password_with_code', 'mib_hello', 'mib_ping', 'mib_who', 'mib_online', 'report_launcher_error',
                            'color_textures', 'live_broadcast', 'launcher_hello', 'mod_ratings', 'popular_mods', 'mib_emote', 'mib_emotes');
  assert x is null, 'nowe funkcje dla anon: ' || x;
end $$;
