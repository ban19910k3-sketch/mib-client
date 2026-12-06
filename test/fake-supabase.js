// Atrapa Supabase (Auth + PostgREST) w pamięci — do testów interfejsu bez prawdziwej bazy.
// Uruchomienie: node test/fake-supabase.js 54321
const http = require('http');
const crypto = require('crypto');
const P = require('../lib/profile');
const THEME_SEED = { niepodleglosc: ['Święto Niepodległości', 50], boze: ['Boże Narodzenie', 0], sylwester: ['Sylwester', 100], walentynki: ['Walentynki', 50], wielkanoc: ['Wielkanoc', 50],
  primaaprilis: ['Prima Aprilis', 1], urodzinymc: ['Urodziny Minecrafta', 50], dziendziecka: ['Dzień Dziecka', 100], wakacje: ['Wakacje', 100], urodzinymib: ['Urodziny MiB Client', 200], halloween: ['Halloween', 50] };

function createFake() {
  const st = { outfits: [], outfitId: 0, launcherErrors: [], errId: 0, today: null, themes: P.DEFAULT_THEMES.map(t => ({ ...t, name: THEME_SEED[t.id][0], gift_coins: THEME_SEED[t.id][1], gift_cosmetic: null, daily_bonus: 0, items: [] })),
    themeClaims: [], advent: Array.from({ length: 24 }, (_, i) => ({ day: i + 1, coins: i + 1 >= 20 ? 0 : 20, cosmetic_id: null })), adventClaims: [], offers: [], offerId: 0, coinLog: [], logId: 0, daily: {}, config: {}, votes: [], blocks: [], reports: [], reportId: 0, warnings: [], warnId: 0, activity: {}, parties: [], partyId: 0, friends: [], presence: {}, invites: [], messages: [], msgId: 0, gifts: [], giftId: 0, ann: [], annId: 0, ideas: [], ideaId: 0, users: [], sessions: {}, refresh: {}, owned: [], backups: [], codes: { START: { cosmetic: 'cape_start', max: 100, used: 0 } }, redemptions: [], polls: [], pollId: 0, recovery: {}, num: 0, calls: [] };
  const cosmetics = { cape_start: { id: 'cape_start', name: 'Peleryna Start', type: 'cape', image_url: null } };
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const newSession = u => {
    const at = crypto.randomUUID(), rt = crypto.randomUUID();
    st.sessions[at] = u.id; st.refresh[rt] = u.id;
    return { access_token: at, refresh_token: rt, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: u.id, email: u.email } };
  };
  const norm = c => String(c || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  // Peleryna 1000 graczy (0.38.0): jak private.make_profile — profile do MIB-001000, gdy cape_1k jest w bazie
  const founderCape = u => { if (u.num <= 1000 && cosmetics.cape_1k) st.owned.push({ user: u.id, cosmetic: 'cape_1k', source: 'founder', at: new Date().toISOString() }); };
  const profileRow = u => ({ id: u.id, nick: u.nick, num: u.num, founder: u.num <= 1000, created_at: u.created, settings: u.settings || null, settings_updated_at: u.settingsAt || null, playtime_min: u.playtime || 0, launches: u.launches || 0, version_stats: u.vs || {}, equipped: u.equipped || {}, pet: u.pet || { mode: 'fly', side: 'left', name: '' }, coins: u.coins || 0, bugs_found: u.bugs || 0, warnings: u.warnings || 0, banned_at: u.banned || null, ban_reason: u.banReason || null, mc_name: u.mcName || null, mc_uuid: u.mcUuid || null, colors: u.colors || {}, banned_until: u.bannedUntil || null });
  const banned = u => !!(u && u.banned);
  // Motywy: tak jak private.theme_season, on_sale i advent_today w schema.sql (st.today podmienia dzień)
  const today = () => (st.today ? new Date(st.today + 'T12:00:00') : new Date());
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const themeUntil = t => { const sp = P.themeSpan(t, today()); return t.enabled && sp && P.themeSeason({ ...t, forced: false }, today()) != null ? iso(sp.to) : null; };
  const onSale = id => !st.themes.some(t => t.items.includes(id)) || st.themes.some(t => t.items.includes(id) && P.themeSeason(t, today()) != null);
  const adventToday = () => { const d = today(), b = st.themes.find(t => t.id === 'boze'); return d.getMonth() === 11 && d.getDate() <= 26 && b.enabled ? Math.min(24, d.getDate()) : 0; };
  const cosOut = c => (c ? { id: c.id, name: c.name, type: c.type, texture: c.texture || c.image_url || null } : null);
  // Sklep: tak jak has_cosmetic, offer_price i my_coin_log w schema.sql
  const has = (uid, id) => st.owned.some(o => o.user === uid && o.cosmetic === id) || st.gifts.some(g => g.user === uid && g.cosmetic === id && !g.claimed);
  const fullPrice = o => o.items.reduce((a, i) => a + ((cosmetics[i] || {}).price || 0), 0);
  const offerPrice = (o, uid) => {
    const it = o.items.filter(i => cosmetics[i]), miss = it.filter(i => !has(uid, i)), full = fullPrice(o), mp = miss.reduce((a, i) => a + (cosmetics[i].price || 0), 0);
    if (!miss.length) return 0;
    if (miss.length === it.length) return o.price;
    return Math.max(1, Math.ceil(full > 0 ? o.price * mp / full : o.price * miss.length / it.length));
  };
  const live = o => !o.ends_at || new Date(o.ends_at) > new Date();
  const pollJson = (p, uid, results) => { const v = Object.values(p.votes); return { id: p.id, question: p.question, options: p.options, ends_at: p.ends_at, active: !p.closed,
    my: uid && p.votes[uid] != null ? p.votes[uid] : null, total: v.length, counts: results ? p.options.map((_, i) => v.filter(x => x === i).length) : null }; };
  const coinLog = (uid, before) => st.coinLog.filter(l => l.user === uid && (!before || l.id < before)).sort((a, b) => b.id - a.id).slice(0, 50)
    .map(l => ({ id: l.id, delta: l.delta, balance: l.balance, kind: l.kind, item: l.item, label: l.label, friend: l.to ? (st.users.find(u => u.id === l.to) || {}).nick || null : null, created_at: l.at }));

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x'), body = raw ? JSON.parse(raw) : {};
      const tok = (req.headers.authorization || '').replace('Bearer ', ''), uid = st.sessions[tok], user = st.users.find(u => u.id === uid);
      st.calls.push({ method: req.method, path: url.pathname, body });
      const p = url.pathname;
      if (p === '/auth/v1/signup' && st.confirm) return json(res, 200, { id: crypto.randomUUID(), email: body.email, confirmation_sent_at: new Date().toISOString() });
      if (p === '/auth/v1/token' && st.confirm && url.searchParams.get('grant_type') === 'password') return json(res, 400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
      if (p === '/auth/v1/signup') {
        const nick = body.data && body.data.nick;
        if (!/^[A-Za-z0-9_]{3,16}$/.test(nick || '') || st.users.some(u => u.nick.toLowerCase() === nick.toLowerCase())) return json(res, 500, { msg: 'Database error saving new user' });
        if (st.users.some(u => u.email === body.email.toLowerCase())) return json(res, 422, { error_code: 'user_already_exists' });
        const u = { id: crypto.randomUUID(), email: body.email.toLowerCase(), password: body.password, nick, num: ++st.num, created: new Date().toISOString() };
        st.users.push(u);
        founderCape(u);
        return json(res, 200, newSession(u));
      }
      if (p === '/auth/v1/token') {
        if (url.searchParams.get('grant_type') === 'password') {
          const u = st.users.find(x => x.email === String(body.email).toLowerCase() && x.password === body.password);
          return u ? json(res, 200, newSession(u)) : json(res, 400, { error_code: 'invalid_credentials' });
        }
        const id = st.refresh[body.refresh_token], u = st.users.find(x => x.id === id);
        delete st.refresh[body.refresh_token];
        return u ? json(res, 200, newSession(u)) : json(res, 400, { error_code: 'refresh_token_not_found' });
      }
      if (p === '/auth/v1/logout') { delete st.sessions[tok]; return json(res, 204); }
      // Funkcja mc-login (supabase/functions/mc-login): Mojanga udaje test (st.mojang: nazwa → uuid), profil z nickiem z Minecrafta
      if (p === '/functions/v1/mc-login') {
        if (st.mcLoginFail) return json(res, st.mcLoginFail.status, { error: st.mcLoginFail.error });
        if (!/^[A-Za-z0-9_]{1,16}$/.test(body.name || '') || !/^[0-9a-f]{32}$/.test(body.serverId || '')) return json(res, 400, { error: 'bad_request' });
        let u = st.users.find(x => x.mc === body.name), created = false;
        if (!u) {
          const hex = String((st.mojang || {})[body.name] || crypto.createHash('md5').update(body.name).digest('hex')).replace(/-/g, '');
          u = { id: crypto.randomUUID(), email: 'mc-' + body.name.toLowerCase() + '@mc.mibclient.invalid', nick: body.name, mc: body.name, mcName: body.name,
            mcUuid: hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), num: ++st.num, created: new Date().toISOString() };
          st.users.push(u); founderCape(u); created = true;
        }
        return json(res, 200, { ...newSession(u), created });
      }
      if (p.startsWith('/rest/v1/rpc/')) {
        const fn = p.slice(13);
        // 1.2.0: komunikat do grających i wersja launchera — bez logowania
        if (fn === 'live_broadcast') return json(res, 200, st.bcast && new Date(st.bcast.until) > new Date() ? st.bcast : null);
        if (fn === 'launcher_hello') { st.installs = st.installs || []; if (!st.installs.includes(body.p_install)) st.installs.push(body.p_install); return json(res, 204); }
        // gracze MiB online (1.2.0): bez logowania, obecność z ostatnich 5 minut
        if (fn === 'mib_online') { const t = Date.now() - 300000, l = Object.values(st.presence).filter(p => (p.at || 0) > t); return json(res, 200, { online: l.length, playing: l.filter(p => p.playing).length }); }
        if (fn === 'nick_available') return json(res, 200, !st.users.some(u => u.nick.toLowerCase() === String(body.p_nick).toLowerCase()));
        if (fn === 'reset_password_with_code') {
          const u = st.users.find(x => x.email === String(body.p_email).trim().toLowerCase());
          if (!u || st.recovery[u.id] !== norm(body.p_code)) return json(res, 200, false);
          u.password = body.p_new_password; delete st.recovery[u.id];
          return json(res, 200, true);
        }
        // 1.2.0: oceny modów i popularne wśród graczy MiB (jak mod_ratings, popular_mods w schema.sql) — także bez logowania
        if (fn === 'mod_ratings') {
          const R = st.modRatings || [], I = st.modInstalls || [], me = user && user.id;
          return json(res, 200, [...new Set((body.p_projects || []).slice(0, 40))].filter(x => /^[A-Za-z0-9_.-]{1,64}$/.test(x)).map(x => {
            const r = R.filter(y => y.project === x), avg = r.length ? Math.round(r.reduce((a, y) => a + y.stars, 0) / r.length * 10) / 10 : null;
            return { project: x, avg, n: r.length, mine: (r.find(y => y.user === me) || {}).stars || null, players: I.filter(y => y.project === x).length };
          }));
        }
        if (fn === 'popular_mods') {
          const c = {}; for (const i of st.modInstalls || []) c[i.project] = (c[i.project] || 0) + 1;
          return json(res, 200, Object.entries(c).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, body.p_limit || 30).map(([project, n]) => ({ project, n })));
        }
        // błędy launchera (0.47.3): bez logowania, jak report_launcher_error w schema.sql
        if (fn === 'report_launcher_error') {
          if (!/^[0-9a-f]{16}$/.test(body.p_hash || '') || !['ui', 'promise', 'main', 'gl'].includes(body.p_kind) || !String(body.p_message || '').trim()) return json(res, 400, { code: 'P0001', message: 'error_invalid' });
          let e = st.launcherErrors.find(x => x.hash === body.p_hash);
          if (!e) st.launcherErrors.push(e = { id: ++st.errId, hash: body.p_hash, kind: body.p_kind, message: String(body.p_message).slice(0, 500), stack: body.p_stack || null, versions: [], systems: [], installs: [], count: 0, first_at: new Date().toISOString(), fixed_at: null, fixed_ver: null });
          e.count++; e.last_at = new Date().toISOString();
          for (const [k, v] of [['versions', body.p_version], ['systems', body.p_system], ['installs', body.p_install]]) if (v && !e[k].includes(v)) e[k].push(v);
          return json(res, 204);
        }
        if (!user) return json(res, 401, { code: '42501', message: 'permission denied' });
        if (fn === 'rate_mod') {
          const stars = body.p_stars | 0;
          if (!/^[A-Za-z0-9_.-]{1,64}$/.test(body.p_project || '')) return json(res, 400, { code: 'P0001', message: 'mod_invalid' });
          if (stars < 0 || stars > 5) return json(res, 400, { code: 'P0001', message: 'stars_invalid' });
          st.modRatings = (st.modRatings || []).filter(r => !(r.user === user.id && r.project === body.p_project));
          if (stars) st.modRatings.push({ user: user.id, project: body.p_project, stars });
          return json(res, 204);
        }
        if (fn === 'mod_installed') {
          st.modInstalls = (st.modInstalls || []).filter(r => !(r.user === user.id && r.project === body.p_project));
          if (/^[A-Za-z0-9_.-]{1,64}$/.test(body.p_project || '')) st.modInstalls.push({ user: user.id, project: body.p_project, game: body.p_game || null });
          return json(res, 204);
        }
        if (fn === 'set_recovery_code') { st.recovery[user.id] = norm(body.p_code); return json(res, 204); }
        if (fn === 'add_play_session') {
          const m = Math.min(1440, Math.max(0, body.p_minutes)); user.playtime = (user.playtime || 0) + m; user.launches = (user.launches || 0) + 1;
          user.vs = user.vs || {}; const v = user.vs[body.p_version] || { min: 0, runs: 0 }; user.vs[body.p_version] = { min: v.min + m, runs: v.runs + 1 };
          return json(res, 204);
        }
        if (fn === 'redeem_code') {
          const code = st.codes[String(body.p_code).trim().toUpperCase()];
          const err = m => json(res, 400, { code: 'P0001', message: m });
          if (!code) return err('code_invalid');
          if (st.redemptions.some(r => r.code === body.p_code && r.user === user.id)) return err('code_already_used');
          // od 0.47.4 kod może dawać też (albo tylko) MiB Coins; przedmiot, który gracz już ma, jest pomijany, gdy kod daje coinsy
          const coins = code.coins || 0, has = code.cosmetic && st.owned.some(o => o.user === user.id && o.cosmetic === code.cosmetic);
          if (has && !coins) return err('already_owned');
          st.redemptions.push({ code: body.p_code, user: user.id }); code.used++;
          if (code.cosmetic && !has) st.owned.push({ user: user.id, cosmetic: code.cosmetic, at: new Date().toISOString() });
          if (coins) { user.coins = (user.coins || 0) + coins; const k = String(body.p_code).trim().toUpperCase(); st.coinLog.push({ id: ++st.logId, user: user.id, delta: coins, balance: user.coins, kind: 'code', item: k, label: k, to: null, at: new Date().toISOString() }); }
          const c = code.cosmetic && !has ? cosmetics[code.cosmetic] : {};
          return json(res, 200, { cosmetic_id: c.id || null, name: c.name || null, type: c.type || null, image_url: c.image_url || null, coins, balance: user.coins || 0 });
        }
        if (fn === 'is_admin') return json(res, 200, user.num === 2);
        // Raport awarii: tak jak submit_crash w schema.sql
        if (fn === 'submit_crash') {
          if (banned(user)) return json(res, 400, { code: 'P0001', message: 'banned' });
          const b = String(body.p_body || '').trim();
          if (b.length < 10) return json(res, 400, { code: 'P0001', message: 'idea_short' });
          st.ideas.push({ id: ++st.ideaId, user: user.id, category: 'bug', body: b, details: body.p_details || null, status: 'new', created_at: new Date().toISOString() });
          return json(res, 200, st.ideaId);
        }
        if (fn === 'submit_idea') {
          const b = String(body.p_body || '').trim(), err = m => json(res, 400, { code: 'P0001', message: m });
          if (banned(user)) return err('banned');
          if (!['feature', 'cosmetic', 'bug', 'other'].includes(body.p_category)) return err('idea_category');
          if (b.length < 10) return err('idea_short');
          if (b.length > 1000) return err('idea_long');
          if (st.ideas.filter(i => i.user === user.id).length >= 5) return err('idea_limit');
          st.ideas.push({ id: ++st.ideaId, user: user.id, category: body.p_category, body: b, status: 'new', created_at: new Date().toISOString() });
          return json(res, 200, st.ideaId);
        }
        if (fn.startsWith('admin_')) {
          if (user.num !== 2) return json(res, 400, { code: 'P0001', message: 'not_admin' });
          const A = {
            admin_list_announcements: () => st.ann,
            admin_save_announcement: () => {
              const a = { id: body.p_id || ++st.annId, title: body.p_title.trim(), body: body.p_body || '', pinned: !!body.p_pinned, visible_until: body.p_until, popup: !!body.p_popup, created_at: new Date().toISOString() };
              st.ann = [...st.ann.filter(x => x.id !== a.id), a]; return a.id;
            },
            admin_delete_announcement: () => { st.ann = st.ann.filter(x => x.id !== body.p_id); return null; },
            admin_stats: () => ({ profiles: st.users.length, new7: st.users.length, active7: 0, foundersLeft: 1000 - st.num, cosmetics: Object.keys(cosmetics).length, owned: st.owned.length, versions: [], nowGame: 2, nowLauncher: 1, nowMod: 3, nowServers: [{ server: 'play.mib.pl', players: 2 }], nowVersions: [{ version: '1.21.11', players: 2 }] }),
            admin_create_codes: () => {
              const coins = body.p_coins || 0, item = body.p_cosmetic || null;
              if (!Number.isInteger(coins) || coins < 0 || coins > 1000000) throw Object.assign(new Error('codes_invalid'), { pg: true });
              if (!item && !coins) throw Object.assign(new Error('code_empty'), { pg: true });
              if (item && !cosmetics[item]) throw Object.assign(new Error('cosmetic_missing'), { pg: true });
              if (body.p_code) {
                const c = String(body.p_code).trim().toUpperCase();
                if (!/^[A-Z0-9-]{4,24}$/.test(c)) throw Object.assign(new Error('code_name_invalid'), { pg: true });
                if (st.codes[c]) throw Object.assign(new Error('code_exists'), { pg: true });
                st.codes[c] = { cosmetic: item, coins, max: body.p_max_uses, used: 0, until: body.p_until || null };
                return [c];
              }
              return Array.from({ length: body.p_count }, (_, i) => { const c = 'MIB-TEST-' + String(Object.keys(st.codes).length + 1).padStart(4, '0'); st.codes[c] = { cosmetic: item, coins, max: body.p_max_uses, used: 0, until: body.p_until || null }; return c; });
            },
            admin_list_codes: () => Object.entries(st.codes).map(([code, c]) => ({ code, cosmetic_id: c.cosmetic || null, cosmetic_name: c.cosmetic ? cosmetics[c.cosmetic].name : null, coins: c.coins || 0, used_count: c.used, max_uses: c.max, expires_at: c.until || null, created_at: new Date().toISOString() })),
            admin_delete_code: () => { delete st.codes[body.p_code]; return null; },
            admin_find_players: () => st.users.filter(u => !u.noProfile && (!body.p_q || !/^MIB-\d+$/i.test(body.p_q) || u.num === +body.p_q.replace(/\D/g, '')))
              .map(u => ({ id: u.id, num: u.num, nick: u.nick, email: u.email, created_at: u.created, founder: u.num <= 1000, playtime_min: u.playtime || 0, launches: u.launches || 0,
                warnings: u.warnings || 0, banned: banned(u), ban_reason: u.banReason || null, coins: u.coins || 0, bio: u.bio || null, fav_server: u.favServer || null })),
            // ankiety (1.1.0): jak admin_save_poll / admin_polls / admin_close_poll / admin_delete_poll w schema.sql
            admin_save_poll: () => {
              const q = String(body.p_question || '').trim(), o = (body.p_options || []).map(x => String(x).trim()).filter(Boolean);
              if (q.length < 5 || q.length > 200) throw Object.assign(new Error('poll_question_invalid'), { pg: true });
              if (o.length < 2 || o.length > 6) throw Object.assign(new Error('poll_options_invalid'), { pg: true });
              st.polls = st.polls || []; const p = { id: ++st.pollId, question: q, options: o, ends_at: body.p_ends || null, closed: false, votes: {} };
              st.polls.push(p); return p.id;
            },
            admin_polls: () => (st.polls || []).slice().reverse().map(p => pollJson(p, null, true)),
            admin_close_poll: () => { const p = (st.polls || []).find(x => x.id === body.p_id); if (!p) throw Object.assign(new Error('poll_missing'), { pg: true }); p.closed = true; return null; },
            admin_delete_poll: () => { st.polls = (st.polls || []).filter(x => x.id !== body.p_id); return null; },
            admin_clear_card: () => { const u = st.users.find(x => x.id === body.p_user); if (!u) throw Object.assign(new Error('player_missing'), { pg: true }); u.bio = null; u.favServer = null; return null; },
            // MiB Coins i link do sklepu: tak jak admin_give_coins i admin_set_config w schema.sql
            admin_give_coins: () => {
              const u = st.users.find(x => x.id === body.p_user), n = body.p_amount;
              if (!Number.isInteger(n) || !n || Math.abs(n) > 1000000) throw Object.assign(new Error('coins_amount'), { pg: true });
              if (!u) throw Object.assign(new Error('player_missing'), { pg: true });
              if ((u.coins || 0) + n < 0) throw Object.assign(new Error('coins_not_enough'), { pg: true });
              u.coins = (u.coins || 0) + n;
              st.coinLog.push({ id: ++st.logId, user: u.id, delta: n, balance: u.coins, kind: 'admin', item: null, label: String(body.p_reason || '').trim() || null, to: null, at: new Date().toISOString() });
              return u.coins;
            },
            admin_set_config: () => {
              const v = String(body.p_value || '').trim();
              if (!['shop_url', 'min_version'].includes(body.p_key)) throw Object.assign(new Error('config_key'), { pg: true });
              if (!v) { delete st.config[body.p_key]; return null; }
              if (body.p_key === 'min_version') { if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v)) throw Object.assign(new Error('min_version_invalid'), { pg: true }); st.config.min_version = v; return null; }
              if (v.length > 300 || !/^https:\/\/[^\s<>"'\/]+\.[^\s<>"']+$/.test(v)) throw Object.assign(new Error('shop_url_invalid'), { pg: true });
              st.config.shop_url = v;
              return null;
            },
            // 1.2.0: lista złych modów (jak admin_save_bad_mod, admin_delete_bad_mod w schema.sql)
            admin_save_bad_mod: () => {
              const m = String(body.p_mod || '').trim().toLowerCase(), g = String(body.p_game || '').trim() || null, b = String(body.p_below || '').trim() || null, why = String(body.p_reason || '').trim();
              if (!/^[a-z0-9_.-]{1,64}$/.test(m) || (g && !/^\d+(\.\d+){0,2}$/.test(g)) || why.length < 3 || why.length > 200) throw Object.assign(new Error('bad_mod_invalid'), { pg: true });
              st.badMods = st.badMods || [];
              const row = { id: body.p_id || (st.badId = (st.badId || 0) + 1), mod_id: m, game: g, below: b, reason: why, created_at: new Date().toISOString() };
              st.badMods = [row, ...st.badMods.filter(x => x.id !== row.id)];
              return row.id;
            },
            admin_delete_bad_mod: () => { st.badMods = (st.badMods || []).filter(x => x.id !== body.p_id); return null; },
            // 1.2.0: rzadkość i kolory (jak admin_set_rarity, admin_save_colors w schema.sql)
            admin_set_rarity: () => {
              const c = cosmetics[body.p_id];
              if (body.p_rarity != null && !['common', 'rare', 'epic', 'legendary'].includes(body.p_rarity)) throw Object.assign(new Error('rarity_invalid'), { pg: true });
              if (!c) throw Object.assign(new Error('cosmetic_missing'), { pg: true });
              c.rarity = body.p_rarity || null; return null;
            },
            admin_save_colors: () => {
              if (!cosmetics[body.p_id]) throw Object.assign(new Error('cosmetic_missing'), { pg: true });
              const l = Array.isArray(body.p_colors) ? body.p_colors.slice(0, 8) : [];
              st.colors = (st.colors || []).filter(c => c.cosmetic_id !== body.p_id).concat(l.map((c, i) => ({ cosmetic_id: body.p_id, idx: i + 1, name: String(c.name).slice(0, 24), texture: c.texture })));
              return l.length;
            },
            // Sklep (od 0.24.0): tak jak admin_set_price, admin_*_offer(s), admin_coin_log w schema.sql
            admin_set_price: () => {
              const c = cosmetics[body.p_id], v = body.p_price;
              if (v != null && !(Number.isInteger(v) && v >= 1 && v <= 1000000)) throw Object.assign(new Error('price_invalid'), { pg: true });
              if (!c) throw Object.assign(new Error('cosmetic_missing'), { pg: true });
              c.price = v == null ? null : v;
              return null;
            },
            admin_list_offers: () => st.offers.map(o => ({ id: o.id, name: o.name, items: o.items, price: o.price, full_price: fullPrice(o), ends_at: o.ends_at,
              sold: st.coinLog.filter(l => l.kind === 'offer' && l.item === String(o.id)).length })).sort((a, b) => b.id - a.id),
            admin_save_offer: () => {
              const items = [...new Set((body.p_items || []).filter(Boolean))], name = String(body.p_name || '').trim(), fail = m => { throw Object.assign(new Error(m), { pg: true }); };
              if (!name || name.length > 40) fail('offer_name_invalid');
              if (!items.length || items.length > 20 || items.some(i => !cosmetics[i])) fail('offer_items_invalid');
              if (!(Number.isInteger(body.p_price) && body.p_price >= 1 && body.p_price <= 1000000)) fail('price_invalid');
              if (body.p_ends && new Date(body.p_ends) <= new Date()) fail('offer_end_past');
              const o = body.p_id ? st.offers.find(x => x.id === body.p_id) : { id: ++st.offerId };
              if (!o) fail('offer_missing');
              Object.assign(o, { name, items, price: body.p_price, ends_at: body.p_ends || null });
              if (!body.p_id) st.offers.push(o);
              return o.id;
            },
            admin_delete_offer: () => { st.offers = st.offers.filter(o => o.id !== body.p_id); return null; },
            admin_coin_log: () => coinLog(body.p_user),
            admin_launcher_errors: () => st.launcherErrors.filter(e => !!e.fixed_at === !!body.p_fixed).map(({ installs, hash, ...e }) => ({ ...e, players: Math.max(1, installs.length) })),
            admin_count_launcher_errors: () => st.launcherErrors.filter(e => !e.fixed_at).length,
            admin_fix_launcher_error: () => { const e = st.launcherErrors.find(x => x.id === body.p_id); if (e) { e.fixed_at = body.p_fixed ? new Date().toISOString() : null; e.fixed_ver = body.p_fixed ? e.versions[e.versions.length - 1] || null : null; } return null; },
            admin_delete_launcher_error: () => { st.launcherErrors = st.launcherErrors.filter(x => x.id !== body.p_id); return null; },
            // statystyki sklepu (0.47.3): jak admin_shop_stats w schema.sql
            // powroty i używane funkcje (1.1.0): proste liczby jak admin_retention / admin_features w schema.sql
            admin_retention: () => ({ d1: { base: 10, back: 6 }, d7: { base: 8, back: 3 }, d30: { base: 4, back: 1 }, active: { day: 3, week: 7, month: 12 },
              weeks: [{ week: '2026-11-23', new: 4, back1: 1, back7: 0, ready1: true, ready7: false }, { week: '2026-11-16', new: 6, back1: 5, back7: 3, ready1: true, ready7: true }] }),
            admin_features: () => ({ days: Math.min(Math.max(body.p_days || 30, 7), 90), active: 12, rows: [
              { id: 'game', users: 9 }, { id: 'friends', users: st.friends.length ? 2 : 0 }, { id: 'messages', users: 2, count: st.messages.length }, { id: 'party', users: 1 },
              { id: 'invites', users: 0 }, { id: 'daily', users: 5 }, { id: 'shop', users: new Set(st.coinLog.filter(l => ['buy', 'gift', 'offer'].includes(l.kind)).map(l => l.user)).size },
              { id: 'codes', users: st.redemptions.length }, { id: 'outfits', users: 1 }, { id: 'ideas', users: 1 }, { id: 'bugs', users: 0 }, { id: 'cosmetics', users: 4 },
              { id: 'style', users: 3 }, { id: 'parts', users: 1 }] }),
            admin_shop_stats: () => {
              const from = body.p_days == null ? 0 : Date.now() - body.p_days * 864e5, L = st.coinLog.filter(l => Date.parse(l.at) >= from);
              const sold = L.filter(l => ['buy', 'gift', 'offer'].includes(l.kind)), sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
              const group = (a, name) => Object.values(a.reduce((m, l) => { const r = m[l.item] = m[l.item] || { ...name(l), sales: 0, coins: 0 }; r.sales++; r.coins -= l.delta; return m; }, {}))
                .sort((x, y) => y.sales - x.sales || y.coins - x.coins).slice(0, 10);
              const nd = Math.min(Math.max(body.p_days || 90, 7), 90), day = t => new Date(t).toISOString().slice(0, 10);
              return { spent: -sum(sold, l => l.delta), sales: sold.length, buyers: new Set(sold.map(l => l.user)).size, gifts: sold.filter(l => l.kind === 'gift').length,
                added: sum(L.filter(l => l.kind === 'admin' && l.delta > 0), l => l.delta), free: sum(L.filter(l => ['daily', 'theme', 'advent'].includes(l.kind)), l => l.delta), codes: sum(L.filter(l => l.kind === 'code'), l => l.delta),
                held: sum(st.users, u => u.coins || 0),
                top: group(sold.filter(l => l.kind !== 'offer'), l => ({ id: l.item, name: (cosmetics[l.item] || {}).name || l.label, type: (cosmetics[l.item] || {}).type || null })),
                offers: group(sold.filter(l => l.kind === 'offer'), l => ({ name: l.label })),
                themes: st.themes.map(t => { const a = sold.filter(l => l.kind !== 'offer' && t.items.includes(l.item)); return { id: t.id, name: t.name, sales: a.length, coins: -sum(a, l => l.delta) }; }).filter(t => t.sales),
                days: Array.from({ length: nd }, (_, i) => { const d = day(Date.now() - (nd - 1 - i) * 864e5), a = sold.filter(l => day(l.at) === d); return { day: d, spent: -sum(a, l => l.delta), sales: a.length }; }) };
            },
            admin_list_themes: () => st.themes.map(t => { const sp = P.themeSpan(t, today()), season = P.themeSeason(t, today()), c = cosmetics[t.gift_cosmetic];
              return { id: t.id, name: t.name, starts: t.starts, ends: t.ends, enabled: t.enabled, forced: t.forced, gift_coins: t.gift_coins, gift_cosmetic: t.gift_cosmetic, gift_name: c ? c.name : null,
                daily_bonus: t.daily_bonus, items: t.items, active: season != null, d_from: iso(sp.from), d_to: iso(sp.to), claims: st.themeClaims.filter(k => k.theme === t.id && k.season === sp.season).length }; }),
            admin_save_theme: () => {
              const t = st.themes.find(x => x.id === body.p_id), fail = m => { throw Object.assign(new Error(m), { pg: true }); };
              if (!t) fail('theme_missing');
              if (!P.validThemeDate(body.p_starts) || !P.validThemeDate(body.p_ends) || [body.p_starts, body.p_ends].some(x => x[0] !== 'E' && isNaN(new Date('2028-' + x + 'T00:00:00')))) fail('theme_date_invalid');
              if ((body.p_items || []).some(i => !cosmetics[i])) fail('theme_items_invalid');
              if (body.p_gift_cosmetic && !cosmetics[body.p_gift_cosmetic]) fail('cosmetic_missing');
              if (!(body.p_daily_bonus >= 0 && body.p_daily_bonus <= 1000)) fail('theme_bonus_invalid');
              if (body.p_forced) for (const x of st.themes) x.forced = false;
              Object.assign(t, { starts: body.p_starts, ends: body.p_ends, enabled: !!body.p_enabled || !!body.p_forced, forced: !!body.p_forced, gift_coins: body.p_gift_coins || 0,
                gift_cosmetic: body.p_gift_cosmetic || null, daily_bonus: body.p_daily_bonus || 0, items: [...new Set(body.p_items || [])] });
              return null;
            },
            admin_advent: () => st.advent.map(a => ({ day: a.day, coins: a.coins, cosmetic_id: a.cosmetic_id, cosmetic_name: a.cosmetic_id ? cosmetics[a.cosmetic_id].name : null,
              cosmetic_type: a.cosmetic_id ? cosmetics[a.cosmetic_id].type : null, opened: st.adventClaims.filter(k => k.day === a.day && k.year === today().getFullYear()).length })),
            admin_set_advent_day: () => {
              const a = st.advent.find(x => x.day === body.p_day), fail = m => { throw Object.assign(new Error(m), { pg: true }); };
              if (!a) fail('advent_day_invalid');
              if (body.p_cosmetic && !cosmetics[body.p_cosmetic]) fail('cosmetic_missing');
              if (!body.p_coins && !body.p_cosmetic) fail('advent_empty');
              a.coins = body.p_coins || 0; a.cosmetic_id = body.p_cosmetic || null;
              return null;
            },
            // Zgłoszenia, ostrzeżenia i ban: tak jak admin_* w schema.sql
            admin_list_reports: () => st.reports.map(r => { const u = st.users.find(x => x.id === r.user), rp = st.users.find(x => x.id === r.reporter);
              return { id: r.id, reporter: rp ? rp.nick : null, user_id: r.user, nick: u.nick, num: u.num, warnings: u.warnings || 0, banned: banned(u), reason: r.reason, note: r.note, messages: r.messages, status: r.status, created_at: r.at }; })
              .sort((a, b) => (b.status === 'new') - (a.status === 'new') || b.id - a.id),
            admin_count_new_reports: () => st.reports.filter(r => r.status === 'new').length,
            admin_warn: () => {
              const u = st.users.find(x => x.id === body.p_user), why = String(body.p_reason || '').trim();
              if (!why) throw Object.assign(new Error('warn_reason'), { pg: true });
              if (u.num === 2) throw Object.assign(new Error('cannot_ban_admin'), { pg: true });
              if (banned(u)) throw Object.assign(new Error('already_banned'), { pg: true });
              u.warnings = (u.warnings || 0) + 1;
              st.warnings.push({ id: ++st.warnId, user: u.id, num: u.warnings, reason: why, at: new Date().toISOString(), seen: false });
              if (u.warnings >= 4) { u.banned = new Date().toISOString(); u.banReason = why; }
              const r = st.reports.find(x => x.id === body.p_report); if (r) r.status = u.warnings >= 4 ? 'banned' : 'warned';
              return { warnings: u.warnings, banned: u.warnings >= 4 };
            },
            admin_ban: () => { const u = st.users.find(x => x.id === body.p_user); u.banned = new Date().toISOString(); u.banReason = body.p_reason; u.bannedUntil = body.p_days ? new Date(Date.now() + body.p_days * 864e5).toISOString() : null; const r = st.reports.find(x => x.id === body.p_report); if (r) r.status = 'banned'; return null; },
            // 1.2.0: jak w schema.sql (bez ról — w atrapie zawsze admin)
            admin_mute: () => { const u = st.users.find(x => x.id === body.p_user); if (!u) throw Object.assign(new Error('player_missing'), { pg: true }); u.mutedUntil = body.p_minutes ? Date.now() + body.p_minutes * 60000 : null; return u.mutedUntil ? new Date(u.mutedUntil).toISOString() : null; },
            admin_player_view: () => { const u = st.users.find(x => x.id === body.p_user); if (!u) throw Object.assign(new Error('player_missing'), { pg: true });
              return { nick: u.nick, num: u.num, role: u.role || null, creator: !!u.creator, muted_until: u.mutedUntil && u.mutedUntil > Date.now() ? new Date(u.mutedUntil).toISOString() : null, banned: !!u.banned, banned_until: u.bannedUntil || null,
                warnings: u.warnings || 0, coins: u.coins || 0, owned: st.owned.filter(o => o.user === u.id).length, friends: st.friends.filter(f => f.accepted && (f.from === u.id || f.to === u.id)).length,
                wishlist: (st.wishlist || []).filter(w => w.user === u.id).map(w => (cosmetics[w.cosmetic] || {}).name).filter(Boolean), sessions: 1, appeal: null, bio: u.bio || null, fav_server: u.favServer || null }; },
            admin_set_staff: () => { const u = st.users.find(x => x.id === body.p_user); u.role = body.p_role || null; return null; },
            admin_set_creator: () => { const u = st.users.find(x => x.id === body.p_user); u.creator = !!body.p_on; u.verified = u.creator ? 'creator' : null; return null; },
            admin_message: () => { st.staffMsgs = st.staffMsgs || []; const m = { id: st.staffMsgs.length + 1, user: body.p_user, title: body.p_title, body: body.p_body, created_at: new Date().toISOString(), read: false }; st.staffMsgs.push(m); return m.id; },
            admin_broadcast: () => { st.bcast = { id: (st.bcast ? st.bcast.id : 0) + 1, body: body.p_body, until: new Date(Date.now() + body.p_minutes * 60000).toISOString() }; return st.bcast.id; },
            admin_end_broadcast: () => { if (st.bcast) st.bcast.until = new Date().toISOString(); return null; },
            admin_appeals: () => (st.appeals || []).filter(a => body.p_open === false || a.status === 'open').map(a => { const u = st.users.find(x => x.id === a.user); return { id: a.id, user_id: a.user, nick: u.nick, num: u.num, ban_reason: u.banReason || null, body: a.body, status: a.status, answer: a.answer || null, created_at: a.at }; }),
            admin_answer_appeal: () => { const a = (st.appeals || []).find(x => x.id === body.p_id && x.status === 'open'); if (!a) throw Object.assign(new Error('appeal_missing'), { pg: true }); a.status = body.p_accept ? 'accepted' : 'rejected'; a.answer = body.p_answer || null; if (body.p_accept) { const u = st.users.find(x => x.id === a.user); u.banned = null; u.banReason = null; u.warnings = 0; } return null; },
            admin_names: () => st.users.filter(u => u.pet && u.pet.name).map(u => ({ kind: 'pet', id: u.id, user_id: u.id, nick: u.nick, name: u.pet.name })),
            admin_clear_name: () => { const u = st.users.find(x => x.id === body.p_id); if (!u) throw Object.assign(new Error('name_missing'), { pg: true }); u.pet = { ...u.pet, name: '' }; return null; },
            admin_launcher_stats: () => ({ total: (st.installs || []).length, versions: [], systems: [] }),
            admin_discounts: () => (st.discounts || []).map(d => ({ ...d, active: new Date(d.ends_at) > new Date() })),
            admin_save_discount: () => { st.discounts = st.discounts || []; const d = { id: st.discounts.length + 1, kind: body.p_kind, percent: body.p_percent, ends_at: body.p_ends }; if (!(d.percent >= 5 && d.percent <= 90)) throw Object.assign(new Error('discount_invalid'), { pg: true }); st.discounts.push(d); return d.id; },
            admin_delete_discount: () => { st.discounts = (st.discounts || []).filter(d => d.id !== body.p_id); return null; },
            admin_refund: () => { throw Object.assign(new Error('refund_invalid'), { pg: true }); },
            admin_list_staff: () => st.users.filter(u => u.role).map(u => ({ id: u.id, nick: u.nick, num: u.num, role: u.role, added_at: u.created })),
            admin_list_banned: () => st.users.filter(u => u.banned).map(u => ({ id: u.id, nick: u.nick, num: u.num, banned_at: u.banned, ban_reason: u.banReason || null, warnings: u.warnings || 0 })),
            admin_unban: () => { const u = st.users.find(x => x.id === body.p_user); u.banned = null; u.banReason = null; u.warnings = 0; st.warnings.forEach(w => { if (w.user === u.id) w.seen = true; }); return null; },
            admin_dismiss_report: () => { const r = st.reports.find(x => x.id === body.p_id); if (!r) throw new Error('report_missing'); r.status = 'dismissed'; return null; },
            admin_gift_all: () => {
              let n = 0;
              for (const u of st.users) if (!u.noProfile && !banned(u) && !st.owned.some(o => o.user === u.id && o.cosmetic === body.p_cosmetic) && !st.gifts.some(g => g.user === u.id && g.cosmetic === body.p_cosmetic && !g.claimed)) {
                st.gifts.push({ id: ++st.giftId, user: u.id, cosmetic: body.p_cosmetic, message: String(body.p_message || '').trim() || null, bug: false, claimed: false }); n++;
              }
              return n;
            },
            admin_activity: () => Array.from({ length: body.p_days || 30 }, (_, i) => {
              const d = new Date(Date.now() - (body.p_days - 1 - i) * 86400000).toISOString().slice(0, 10), a = st.activity[d] || {};
              return { day: d, players: Object.keys(a).length || (i % 5) + 2, played: Object.values(a).filter(Boolean).length || (i % 3) + 1, new_profiles: i % 4 === 0 ? 1 : 0 };
            }),
            admin_idea_details: () => (st.ideas.find(i => i.id === body.p_id) || {}).details || null,
            admin_player_cosmetics: () => st.owned.filter(o => o.user === body.p_user).map(o => ({ id: o.cosmetic, name: cosmetics[o.cosmetic].name, source: o.source || 'code', acquired_at: o.at })),
            admin_grant: () => { st.owned.push({ user: body.p_user, cosmetic: body.p_cosmetic, at: new Date().toISOString() }); return null; },
            admin_revoke: () => { st.owned = st.owned.filter(o => !(o.user === body.p_user && o.cosmetic === body.p_cosmetic)); return null; },
            admin_grant_all: () => { let n = 0; for (const id of Object.keys(cosmetics)) if (!st.owned.some(o => o.user === body.p_user && o.cosmetic === id)) { st.owned.push({ user: body.p_user, cosmetic: id, source: 'admin', at: new Date().toISOString() }); n++; } return n; },
            admin_revoke_all: () => { const n = st.owned.filter(o => o.user === body.p_user).length; st.owned = st.owned.filter(o => o.user !== body.p_user); const u = st.users.find(x => x.id === body.p_user); if (u) u.equipped = {}; return n; },
            admin_delete_player: () => { if (st.users.find(u => u.id === body.p_user)?.num === 2) throw Object.assign(new Error('cannot_delete_admin'), { pg: true }); st.users = st.users.filter(u => u.id !== body.p_user); return null; },
            admin_save_cosmetic: () => { cosmetics[body.p_id] = { id: body.p_id, name: body.p_name, type: body.p_type, image_url: null, texture: body.p_texture || (cosmetics[body.p_id] || {}).texture || null }; return null; },
            admin_delete_cosmetic: () => { delete cosmetics[body.p_id]; return null; },
            admin_list_ideas: () => st.ideas.map(i => { const u = st.users.find(x => x.id === i.user); return { id: i.id, user_id: u ? u.id : null, nick: u ? u.nick : null, num: u ? u.num : null, category: i.category, body: i.body, status: i.status, reply: i.reply || null, rewarded: !!i.rewarded, has_details: !!i.details, votes: st.votes.filter(v => v.idea === i.id).length, created_at: i.created_at }; })
              .sort((a, b) => (b.status === 'new') - (a.status === 'new') || b.id - a.id),
            admin_count_new_ideas: () => st.ideas.filter(i => i.status === 'new').length,
            admin_set_idea_status: () => { const i = st.ideas.find(x => x.id === body.p_id); if (!i) throw new Error('idea_missing'); if (i.status !== body.p_status && body.p_status !== 'new') i.updated = Date.now(); i.status = body.p_status; return null; },
            admin_answer_idea: () => { const i = st.ideas.find(x => x.id === body.p_id); if (!i) throw new Error('idea_missing'); i.status = body.p_status; i.reply = String(body.p_reply || '').trim() || null; i.updated = Date.now(); return null; },
            admin_gift: () => {
              const i = body.p_idea ? st.ideas.find(x => x.id === body.p_idea && x.user === body.p_user && !x.rewarded) : null;
              if (body.p_idea && !i) throw Object.assign(new Error('idea_rewarded'), { pg: true });
              if (i) { i.rewarded = true; i.status = 'done'; i.updated = Date.now(); if (i.category === 'bug') { const u = st.users.find(x => x.id === body.p_user); u.bugs = (u.bugs || 0) + 1; } }
              st.gifts.push({ id: ++st.giftId, user: body.p_user, cosmetic: body.p_cosmetic, message: String(body.p_message || '').trim() || null, bug: !!(i && i.category === 'bug'), claimed: false });
              return st.giftId;
            },
            admin_delete_idea: () => { st.ideas = st.ideas.filter(x => x.id !== body.p_id); return null; },
          };
          if (!A[fn]) return json(res, 404, { code: 'PGRST202', message: 'no function ' + fn });
          try { return json(res, 200, A[fn]()); } catch (e) { return json(res, 400, { code: 'P0001', message: e.message }); }
        }
        if (fn === 'create_my_profile') {
          if (!user.noProfile) return json(res, 400, { code: 'P0001', message: 'profile_exists' });
          if (st.users.some(u => !u.noProfile && u.nick.toLowerCase() === String(body.p_nick).toLowerCase())) return json(res, 400, { code: 'P0001', message: 'nick_taken' });
          user.nick = body.p_nick; user.noProfile = false; user.num = ++st.num;
          founderCape(user);
          return json(res, 204);
        }
        // ustawienia peta (0.34.0): jak set_pet w schema.sql
        if (fn === 'set_pet') {
          const name = String(body.p_name || '').trim();
          if (!['fly', 'shoulder', 'walk'].includes(body.p_mode)) return json(res, 400, { code: 'P0001', message: 'pet_mode_invalid' });
          if (!['left', 'right'].includes(body.p_side)) return json(res, 400, { code: 'P0001', message: 'pet_side_invalid' });
          if (name.length > 16) return json(res, 400, { code: 'P0001', message: 'pet_name_invalid' });
          user.pet = { mode: body.p_mode, side: body.p_side, name };
          return json(res, 200, user.pet);
        }
        // zestawy kosmetyków (0.47.3): jak my_outfits, save_outfit, wear_outfit, delete_outfit w schema.sql
        if (['my_outfits', 'save_outfit', 'wear_outfit', 'delete_outfit'].includes(fn)) {
          const err = m => json(res, 400, { code: 'P0001', message: m }), mine = st.outfits.filter(o => o.user === user.id);
          const owned = items => Object.fromEntries(Object.entries(items || {}).filter(([k, v]) => cosmetics[v] && cosmetics[v].type === k && st.owned.some(o => o.user === user.id && o.cosmetic === v)));
          if (fn === 'my_outfits') return json(res, 200, mine.map(o => ({ id: o.id, name: o.name, items: o.items, missing: Object.keys(o.items).length - Object.keys(owned(o.items)).length })));
          if (fn === 'save_outfit') {
            const name = String(body.p_name || '').trim(), items = owned(user.equipped);
            if (!name || name.length > 24) return err('outfit_name_invalid');
            if (!Object.keys(items).length) return err('outfit_empty');
            let o = mine.find(x => x.name === name);
            if (!o && mine.length >= 10) return err('outfit_limit');
            if (!o) st.outfits.push(o = { id: ++st.outfitId, user: user.id, name });
            o.items = items;
            return json(res, 200, o.id);
          }
          const o = mine.find(x => x.id === body.p_id);
          if (fn === 'delete_outfit') { st.outfits = st.outfits.filter(x => x !== o); return json(res, 204); }
          if (!o) return err('outfit_missing');
          user.equipped = owned(o.items);
          return json(res, 200, user.equipped);
        }
        if (fn === 'equip_cosmetic') {
          const c = cosmetics[body.p_id];
          if (body.p_id && (!c || c.type !== body.p_type || !st.owned.some(o => o.user === user.id && o.cosmetic === body.p_id))) return json(res, 400, { code: 'P0001', message: 'not_owned' });
          user.equipped = { ...(user.equipped || {}) };
          if (body.p_id) user.equipped[body.p_type] = body.p_id; else delete user.equipped[body.p_type];
          if (body.p_id && (body.p_type === 'cape' || body.p_type === 'back')) delete user.equipped[body.p_type === 'cape' ? 'back' : 'cape']; // jak equip_cosmetic
          return json(res, 200, user.equipped);
        }
        // Znajomi: tak jak friend_* i friends_list w schema.sql (bez limitów)
        if (fn.startsWith('friend') || fn.startsWith('presence') || fn.startsWith('game_invite') || fn.startsWith('message') || fn.startsWith('party_')
          || ['typing_ping', 'is_typing', 'session_hello', 'my_sessions', 'end_session', 'end_other_sessions'].includes(fn)) {
          const err = m => json(res, 400, { code: 'P0001', message: m });
          const pair = (a, b) => st.friends.find(f => (f.from === a && f.to === b) || (f.from === b && f.to === a));
          if (fn === 'friend_request') {
            if (banned(user)) return err('banned');
            const w = String(body.p_who || '').trim(), n = /^(mib-?)?\d{1,12}$/i.test(w) ? +w.replace(/\D/g, '') : null;
            const t = st.users.find(u => !u.noProfile && u.nick.toLowerCase() === w.toLowerCase()) || st.users.find(u => !u.noProfile && u.num === n);
            if (!t) return err('friend_not_found');
            if (t.id === user.id) return err('friend_self');
            if (st.blocks.some(b => (b.user === user.id && b.blocked === t.id) || (b.user === t.id && b.blocked === user.id))) return err('friend_blocked');
            const f = pair(user.id, t.id);
            if (f && !f.accepted && f.from === t.id) { f.accepted = true; return json(res, 200, 'accepted'); }
            if (f) return err('friend_exists');
            st.friends.push({ from: user.id, to: t.id, accepted: false });
            return json(res, 200, 'sent');
          }
          if (fn === 'friend_answer') {
            const f = st.friends.find(x => x.from === body.p_from && x.to === user.id && !x.accepted);
            if (!f) return err('friend_missing');
            if (body.p_accept) f.accepted = true; else st.friends = st.friends.filter(x => x !== f);
            return json(res, 204);
          }
          if (fn === 'friend_remove') {
            st.friends = st.friends.filter(f => !((f.from === user.id && f.to === body.p_user) || (f.from === body.p_user && f.to === user.id && f.accepted)));
            st.messages = st.messages.filter(m => !((m.from === user.id && m.to === body.p_user) || (m.from === body.p_user && m.to === user.id)));
            return json(res, 204);
          }
          // Wiadomości: tak jak message_send, messages_with, messages_read, messages_unread w schema.sql (bez limitów)
          const friends = (a, b) => !!(pair(a, b) || {}).accepted;
          if (fn === 'message_send') {
            if (banned(user)) return err('banned');
            if (!friends(user.id, body.p_to)) return err('message_not_friend');
            const b = String(body.p_body || '').replace(/§./g, '').replace(/[\u0000-\u001f]+/g, ' ').trim();
            if (!b) return err('message_empty');
            if (b.length > 500) return err('message_long');
            if (user.mutedUntil && user.mutedUntil > Date.now()) return err('muted');
            const rp = body.p_reply != null ? st.messages.find(x => x.id === body.p_reply && ((x.from === user.id && x.to === body.p_to) || (x.from === body.p_to && x.to === user.id))) : null;
            if (body.p_reply != null && !rp) return err('message_missing');
            if (st.typing) delete st.typing[user.id + '>' + body.p_to];
            const m = { id: ++st.msgId, from: user.id, to: body.p_to, body: b, at: new Date().toISOString(), read: false, reply: rp ? rp.id : null };
            st.messages.push(m);
            return json(res, 200, { id: m.id, created_at: m.at });
          }
          if (fn === 'messages_with') {
            if (!friends(user.id, body.p_user)) return json(res, 200, []);
            return json(res, 200, st.messages.filter(m => (m.from === user.id && m.to === body.p_user) || (m.from === body.p_user && m.to === user.id))
              .filter(m => !body.p_before || m.id < body.p_before).slice(-50)
              .map(m => { const q = m.reply ? st.messages.find(x => x.id === m.reply) : null, rs = (st.reactions || []).filter(r => r.msg === m.id), by = {};
                for (const r of rs) { by[r.emoji] = by[r.emoji] || { emoji: r.emoji, n: 0, mine: false }; by[r.emoji].n++; if (r.user === user.id) by[r.emoji].mine = true; }
                return { id: m.id, mine: m.from === user.id, body: m.body, created_at: m.at, read: m.read, reply_to: m.reply || null, reply_body: q ? q.body.slice(0, 120) : null, reply_mine: q ? q.from === user.id : null, reactions: Object.values(by) }; }));
          }
          // 1.2.0: reakcje, „pisze…”, aktywne sesje (jak w schema.sql)
          if (fn === 'message_react') {
            const m = st.messages.find(x => x.id === body.p_id && (x.from === user.id || x.to === user.id));
            if (!m) return err('message_missing');
            st.reactions = (st.reactions || []);
            const i = st.reactions.findIndex(r => r.msg === m.id && r.user === user.id);
            if (body.p_emoji == null || (i >= 0 && st.reactions[i].emoji === body.p_emoji)) { if (i >= 0) st.reactions.splice(i, 1); return json(res, 204); }
            if (!['👍', '❤️', '😂', '😮', '😢', '🔥'].includes(body.p_emoji)) return err('reaction_invalid');
            if (i >= 0) st.reactions[i].emoji = body.p_emoji; else st.reactions.push({ msg: m.id, user: user.id, emoji: body.p_emoji });
            return json(res, 204);
          }
          if (fn === 'typing_ping') { st.typing = st.typing || {}; if (friends(user.id, body.p_to)) st.typing[user.id + '>' + body.p_to] = Date.now(); return json(res, 204); }
          if (fn === 'is_typing') return json(res, 200, !!(st.typing && Date.now() - (st.typing[body.p_user + '>' + user.id] || 0) < 6000));
          if (fn === 'session_hello') { st.sessLabels = st.sessLabels || {}; st.sessLabels[user.id] = String(body.p_label || '').slice(0, 60); return json(res, 204); }
          if (fn === 'my_sessions') {
            const extra = (st.otherSessions || {})[user.id] || [];
            return json(res, 200, [{ id: 'sess-cur', label: (st.sessLabels || {})[user.id] || 'Inne urządzenie', created_at: user.created, last_at: new Date().toISOString(), current: true },
              ...extra.map(x => ({ ...x, current: false }))]);
          }
          if (fn === 'end_session') { if (st.otherSessions && st.otherSessions[user.id]) st.otherSessions[user.id] = st.otherSessions[user.id].filter(x => x.id !== body.p_id); return json(res, 204); }
          if (fn === 'end_other_sessions') { const n = ((st.otherSessions || {})[user.id] || []).length; if (st.otherSessions) st.otherSessions[user.id] = []; return json(res, 200, n); }
          if (fn === 'messages_read') { for (const m of st.messages) if (m.to === user.id && m.from === body.p_user) m.read = true; return json(res, 204); }
          if (fn === 'messages_unread') {
            const by = {};
            for (const m of st.messages) if (m.to === user.id && !m.read && friends(m.from, m.to)) (by[m.from] = by[m.from] || []).push(m);
            return json(res, 200, Object.entries(by).map(([from, l]) => ({ from_id: from, nick: st.users.find(u => u.id === from).nick, unread: l.length,
              last_id: l[l.length - 1].id, last_body: l[l.length - 1].body, last_at: l[l.length - 1].at })));
          }
          // Party (0.38.0): jak party_* w schema.sql (bez limitu wiadomości na minutę)
          if (fn.startsWith('party_')) {
            const fresh = pr => pr && Date.now() - pr.at < 5 * 60000;
            const mine = () => st.parties.find(x => x.members.some(m => m.user === user.id)) || null;
            const nick = id => (st.users.find(u => u.id === id) || {}).nick;
            const isFriend = id => st.friends.some(f => f.accepted && ((f.from === user.id && f.to === id) || (f.to === user.id && f.from === id)));
            const drop = uid => { const x = st.parties.find(q => q.members.some(m => m.user === uid)); if (!x) return;
              x.members = x.members.filter(m => m.user !== uid);
              if (!x.members.length) st.parties = st.parties.filter(q => q !== x); else if (x.leader === uid) x.leader = x.members[0].user; };
            const err = m => json(res, 400, { code: 'P0001', message: m });
            if (fn === 'party_state') {
              const x = mine(); if (!x) return json(res, 200, null);
              return json(res, 200, { id: x.id, leader: x.leader, me: user.id, members: x.members.map(m => { const u = st.users.find(q => q.id === m.user), pr = st.presence[m.user], live = fresh(pr);
                return { id: u.id, nick: u.nick, num: u.num, mc_name: u.mcName || null, status: live ? (pr.playing ? 'game' : 'launcher') : 'offline', version: live && pr.playing ? pr.version : null, server: live && pr.playing ? pr.server : null }; }),
                invited: x.invites.map(i => ({ id: i.to, nick: nick(i.to) })), last_message: x.messages.length ? x.messages[x.messages.length - 1].id : null });
            }
            if (fn === 'party_invite') {
              if (!isFriend(body.p_user)) return err('party_not_friend');
              let x = mine();
              if (x && x.leader !== user.id) return err('party_not_leader');
              if (x && (x.members.some(m => m.user === body.p_user) || x.invites.some(i => i.to === body.p_user))) return err('party_already');
              if (x && x.members.length + x.invites.length >= 8) return err('party_full');
              if (!x) { x = { id: ++st.partyId, leader: user.id, members: [{ user: user.id, at: Date.now() }], invites: [], messages: [] }; st.parties.push(x); }
              x.invites.push({ to: body.p_user, from: user.id, at: new Date().toISOString() });
              return json(res, 200, x.id);
            }
            if (fn === 'party_invites') return json(res, 200, st.parties.flatMap(x => x.invites.filter(i => i.to === user.id).map(i => ({ party_id: x.id, from_nick: nick(i.from), leader_nick: nick(x.leader), members: x.members.length, created_at: i.at }))));
            if (fn === 'party_answer') {
              const x = st.parties.find(q => q.id === Number(body.p_party) && q.invites.some(i => i.to === user.id));
              if (!x) return err('party_invite_missing');
              x.invites = x.invites.filter(i => i.to !== user.id);
              if (!body.p_accept) return json(res, 200, 'declined');
              drop(user.id); x.members.push({ user: user.id, at: Date.now() });
              return json(res, 200, 'joined');
            }
            if (fn === 'party_leave') { drop(user.id); return json(res, 204); }
            if (fn === 'party_kick') {
              const x = mine(); if (!x || x.leader !== user.id) return err('party_not_leader');
              if (!x.members.some(m => m.user === body.p_user)) return err('party_not_member');
              drop(body.p_user); return json(res, 204);
            }
            if (fn === 'party_send') {
              const x = mine(); if (!x) return err('party_none');
              const b = String(body.p_body || '').trim(); if (!b) return err('message_empty');
              const m = { id: ++st.msgId, from: user.id, body: b, at: new Date().toISOString() }; x.messages.push(m);
              return json(res, 200, { id: m.id, created_at: m.at });
            }
            if (fn === 'party_messages') {
              const x = mine(); if (!x) return json(res, 200, []);
              return json(res, 200, x.messages.filter(m => m.id > (Number(body.p_after) || 0)).slice(-50).map(m => ({ id: m.id, from_id: m.from, nick: nick(m.from), mine: m.from === user.id, body: m.body, created_at: m.at, mc_name: (st.users.find(u => u.id === m.from) || {}).mcName || null })));
            }
          }
          if (fn === 'friends_list') {
            const fresh = pr => pr && Date.now() - pr.at < 5 * 60000;
            return json(res, 200, st.friends.filter(f => f.from === user.id || f.to === user.id).map(f => {
              const o = st.users.find(u => u.id === (f.from === user.id ? f.to : f.from)), pr = st.presence[o.id];
              const live = f.accepted && fresh(pr);
              return { id: o.id, nick: o.nick, num: o.num, state: f.accepted ? 'friend' : f.from === user.id ? 'outgoing' : 'incoming',
                status: !f.accepted ? null : live ? (pr.playing ? 'game' : 'launcher') : 'offline',
                version: live && pr.playing ? pr.version : null, server: live && pr.playing ? pr.server : null, seen_at: f.accepted && pr ? new Date(pr.at).toISOString() : null, mc_name: f.accepted ? o.mcName || null : null, verified: o.verified || null };
            }));
          }
          if (fn === 'presence_ping') {
            const d = new Date().toISOString().slice(0, 10); st.activity[d] = { ...(st.activity[d] || {}), [user.id]: !!(st.activity[d] || {})[user.id] || !!body.p_playing };
            if (body.p_hidden || banned(user)) { delete st.presence[user.id]; return json(res, 204); }
            st.presence[user.id] = { at: Date.now(), playing: !!body.p_playing, version: body.p_version, server: body.p_playing ? body.p_server : null }; return json(res, 204);
          }
          if (fn === 'presence_leave') { delete st.presence[user.id]; return json(res, 204); }
          // Zaproszenia do gry: tak jak game_invite* w schema.sql (bez limitu)
          if (fn === 'game_invite') {
            const f = pair(user.id, body.p_user);
            if (!f || !f.accepted) return err('invite_not_friend');
            const pr = st.presence[user.id];
            if (!pr || !pr.playing || !pr.server || Date.now() - pr.at > 5 * 60000) return err('invite_no_server');
            st.invites = st.invites.filter(i => !(i.from === user.id && i.to === body.p_user));
            st.invites.push({ from: user.id, to: body.p_user, server: pr.server, version: pr.version, at: Date.now() });
            return json(res, 200, { server: pr.server, version: pr.version });
          }
          if (fn === 'game_invites_list') {
            return json(res, 200, st.invites.filter(i => i.to === user.id && Date.now() - i.at < 10 * 60000 && pair(i.from, i.to)?.accepted).map(i => ({
              from_id: i.from, nick: st.users.find(u => u.id === i.from).nick, server: i.server, version: i.version, created_at: new Date(i.at).toISOString() })));
          }
          if (fn === 'game_invite_dismiss') { st.invites = st.invites.filter(i => !(i.to === user.id && i.from === body.p_from)); return json(res, 204); }
        }
        // Motywy: nagroda świąteczna i kalendarz adwentowy, tak jak w schema.sql
        if (['my_theme_gifts', 'claim_theme_gift', 'advent', 'claim_advent'].includes(fn)) {
          const err = m => json(res, 400, { code: 'P0001', message: m }), y = today().getFullYear();
          if (fn === 'my_theme_gifts') return json(res, 200, banned(user) ? [] : st.themes.filter(t => (t.gift_coins || t.gift_cosmetic) && P.themeSeason(t, today()) != null
            && !st.themeClaims.some(k => k.user === user.id && k.theme === t.id && k.season === P.themeSeason(t, today())))
            .map(t => { const c = cosmetics[t.gift_cosmetic]; return { id: t.id, name: t.name, coins: t.gift_coins, cosmetic_id: c ? c.id : null, cosmetic_name: c ? c.name : null, type: c ? c.type : null, texture: c ? c.texture || null : null, until: themeUntil(t) }; }));
          if (fn === 'advent') return json(res, 200, { open: adventToday() > 0, today: adventToday(), year: y, days: st.advent.map(a => {
            const k = st.adventClaims.some(x => x.user === user.id && x.year === y && x.day === a.day);
            return { day: a.day, kind: a.cosmetic_id ? 'cosmetic' : 'coins', opened: k, coins: k ? a.coins : null, cosmetic: k && a.cosmetic_id ? cosOut(cosmetics[a.cosmetic_id]) : null }; }) });
          if (banned(user)) return err('banned');
          const give = (coins, cosId, source, kind, item, label) => {
            if (coins > 0) { user.coins = (user.coins || 0) + coins; st.coinLog.push({ id: ++st.logId, user: user.id, delta: coins, balance: user.coins, kind, item, label, to: null, at: new Date().toISOString() }); }
            let isNew = false;
            if (cosId && !st.owned.some(o => o.user === user.id && o.cosmetic === cosId)) { st.owned.push({ user: user.id, cosmetic: cosId, source, at: new Date().toISOString() }); isNew = true; }
            return { coins: user.coins || 0, amount: coins, cosmetic: cosId ? { ...cosOut(cosmetics[cosId]), new: isNew } : null };
          };
          if (fn === 'claim_theme_gift') {
            const t = st.themes.find(x => x.id === body.p_theme);
            if (!t) return err('theme_missing');
            const season = P.themeSeason(t, today());
            if (season == null || (!t.gift_coins && !t.gift_cosmetic)) return err('theme_gift_missing');
            if (st.themeClaims.some(k => k.user === user.id && k.theme === t.id && k.season === season)) return err('theme_gift_claimed');
            st.themeClaims.push({ user: user.id, theme: t.id, season });
            return json(res, 200, give(t.gift_coins, t.gift_cosmetic, 'theme', 'theme', t.id, t.name));
          }
          if (fn === 'claim_advent') {
            if (!adventToday()) return err('advent_closed');
            if (!(body.p_day >= 1 && body.p_day <= adventToday())) return err('advent_locked');
            if (st.adventClaims.some(k => k.user === user.id && k.year === y && k.day === body.p_day)) return err('advent_opened');
            st.adventClaims.push({ user: user.id, year: y, day: body.p_day });
            const a = st.advent.find(x => x.day === body.p_day);
            return json(res, 200, { day: a.day, ...give(a.coins, a.cosmetic_id, 'advent', 'advent', String(a.day), 'Kalendarz adwentowy') });
          }
        }
        // 1.2.0: odwołanie od bana i wiadomości od administracji
        if (fn === 'ban_appeal') {
          if (!banned(user)) return json(res, 400, { code: 'P0001', message: 'not_banned' });
          const b = String(body.p_body || '').trim();
          if (b.length < 10) return json(res, 400, { code: 'P0001', message: 'appeal_length' });
          st.appeals = st.appeals || [];
          if (st.appeals.some(a => a.user === user.id && a.status === 'open')) return json(res, 400, { code: 'P0001', message: 'appeal_open' });
          const a = { id: st.appeals.length + 1, user: user.id, body: b, status: 'open', at: new Date().toISOString() }; st.appeals.push(a); return json(res, 200, a.id);
        }
        if (fn === 'my_appeal') { const a = (st.appeals || []).filter(x => x.user === user.id).pop(); return json(res, 200, a ? { id: a.id, status: a.status, answer: a.answer || null, created_at: a.at, answered_at: a.status === 'open' ? null : new Date().toISOString() } : null); }
        if (fn === 'my_staff_messages') return json(res, 200, (st.staffMsgs || []).filter(m => m.user === user.id && !m.read).map(m => ({ id: m.id, title: m.title, body: m.body, created_at: m.created_at })));
        if (fn === 'staff_message_read') { for (const m of st.staffMsgs || []) if (m.user === user.id && m.id === body.p_id) m.read = true; return json(res, 204); }
        // 1.2.0: lista życzeń i kolor kosmetyku (jak wish_toggle, friend_wishlist, set_cosmetic_color, color_textures)
        if (fn === 'wish_toggle') {
          st.wishlist = st.wishlist || [];
          const i = st.wishlist.findIndex(w => w.user === user.id && w.cosmetic === body.p_cosmetic);
          if (i >= 0) { st.wishlist.splice(i, 1); return json(res, 200, false); }
          if (!cosmetics[body.p_cosmetic] || cosmetics[body.p_cosmetic].price == null) return json(res, 400, { code: 'P0001', message: 'not_for_sale' });
          st.wishlist.push({ user: user.id, cosmetic: body.p_cosmetic }); return json(res, 200, true);
        }
        if (fn === 'friend_wishlist') {
          const fr = st.friends.some(f => f.accepted && ((f.from === user.id && f.to === body.p_user) || (f.from === body.p_user && f.to === user.id)));
          return json(res, 200, !fr ? [] : (st.wishlist || []).filter(w => w.user === body.p_user && cosmetics[w.cosmetic] && !has(body.p_user, w.cosmetic))
            .map(w => { const c = cosmetics[w.cosmetic]; return { id: c.id, name: c.name, type: c.type, texture: c.texture || null, price: c.price, rarity: c.rarity || null }; }));
        }
        if (fn === 'set_cosmetic_color') {
          if (!has(user.id, body.p_cosmetic)) return json(res, 400, { code: 'P0001', message: 'not_owned' });
          user.colors = { ...(user.colors || {}) };
          if (!body.p_idx) delete user.colors[body.p_cosmetic]; else user.colors[body.p_cosmetic] = body.p_idx;
          return json(res, 204);
        }
        // Sklep za MiB Coins: tak jak shop, buy_cosmetic, buy_offer, my_coin_log, claim_daily w schema.sql
        if (['shop', 'buy_cosmetic', 'buy_offer', 'my_coin_log', 'claim_daily'].includes(fn)) {
          const err = m => json(res, 400, { code: 'P0001', message: m });
          const log = (delta, kind, item, label, to) => st.coinLog.push({ id: ++st.logId, user: user.id, delta, balance: user.coins, kind, item, label, to: to || null, at: new Date().toISOString() });
          if (fn === 'shop') {
            const offers = st.offers.filter(live);
            return json(res, 200, { coins: user.coins || 0,
              items: Object.values(cosmetics).filter(c => (c.price != null && onSale(c.id)) || offers.some(o => o.items.includes(c.id))).sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9) || a.name.localeCompare(b.name))
                .map(c => ({ id: c.id, name: c.name, type: c.type, texture: c.texture || c.image_url || null, price: onSale(c.id) ? c.price ?? null : null, full: onSale(c.id) ? c.price ?? null : null, deal: false, rarity: c.rarity || null,
                  colors: (st.colors || []).filter(k => k.cosmetic_id === c.id).length, wish: (st.wishlist || []).some(w => w.user === user.id && w.cosmetic === c.id), owned: has(user.id, c.id) })),
              themes: st.themes.filter(t => t.items.length && P.themeSeason(t, today()) != null).map(t => ({ id: t.id, name: t.name, until: themeUntil(t), items: t.items })),
              offers: offers.map(o => ({ id: o.id, name: o.name, items: o.items, price: o.price, full: fullPrice(o), mine: offerPrice(o, user.id), ends_at: o.ends_at })) });
          }
          if (fn === 'my_coin_log') return json(res, 200, coinLog(user.id, body.p_before));
          if (fn === 'claim_daily') {
            if (banned(user)) return json(res, 200, { claimed: false });
            const day = new Date().toISOString().slice(0, 10), d = st.daily[user.id];
            if (d && d.day === day) return json(res, 200, { claimed: false, streak: d.streak });
            const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10), streak = d && d.day === y ? d.streak + 1 : 1;
            const bonus = Math.max(0, ...st.themes.filter(t => P.themeSeason(t, today()) != null).map(t => t.daily_bonus || 0)), amount = 10 + (streak % 7 === 0 ? 50 : 0) + bonus;
            st.daily[user.id] = { day, streak };
            user.coins = (user.coins || 0) + amount;
            log(amount, 'daily', String(streak), null);
            return json(res, 200, { claimed: true, amount, streak, coins: user.coins, bonus });
          }
          if (banned(user)) return err('banned');
          if (fn === 'buy_cosmetic') {
            const c = cosmetics[body.p_cosmetic], to = body.p_for || user.id;
            if (!c || c.price == null || !onSale(c.id)) return err('not_for_sale');
            if (to !== user.id && !st.friends.some(f => f.accepted && ((f.from === user.id && f.to === to) || (f.from === to && f.to === user.id)))) return err('gift_not_friend');
            if (has(to, c.id)) return err(to === user.id ? 'already_owned' : 'friend_has_it');
            if ((user.coins || 0) < c.price) return err('coins_not_enough');
            user.coins -= c.price;
            let gift = null;
            if (to === user.id) st.owned.push({ user: user.id, cosmetic: c.id, source: 'shop', at: new Date().toISOString() });
            else { st.gifts.push({ id: (gift = ++st.giftId), user: to, cosmetic: c.id, message: String(body.p_message || '').replace(/§./g, '').trim() || null, bug: false, claimed: false, from: user.id }); }
            log(-c.price, to === user.id ? 'buy' : 'gift', c.id, c.name, to === user.id ? null : to);
            return json(res, 200, { coins: user.coins, id: c.id, name: c.name, type: c.type, gift });
          }
          if (fn === 'buy_offer') {
            const o = st.offers.find(x => x.id === body.p_offer && live(x));
            if (!o) return err('offer_missing');
            const price = offerPrice(o, user.id), items = o.items.filter(i => cosmetics[i] && !has(user.id, i));
            if (!price) return err('already_owned');
            if ((user.coins || 0) < price) return err('coins_not_enough');
            user.coins -= price;
            for (const i of items) st.owned.push({ user: user.id, cosmetic: i, source: 'shop', at: new Date().toISOString() });
            log(-price, 'offer', String(o.id), o.name);
            return json(res, 200, { coins: user.coins, price, items });
          }
        }
        // Prezenty i zmiany w pomysłach: tak jak my_gifts, claim_gift, ideas_updates, ideas_seen w schema.sql
        if (fn === 'my_gifts') return json(res, 200, st.gifts.filter(g => g.user === user.id && !g.claimed).map(g => ({ id: g.id, cosmetic_id: g.cosmetic,
          name: cosmetics[g.cosmetic].name, type: cosmetics[g.cosmetic].type, texture: cosmetics[g.cosmetic].texture || null, message: g.message, bug: g.bug, created_at: new Date().toISOString(), from_nick: g.from ? (st.users.find(u => u.id === g.from) || {}).nick || null : null })));
        if (fn === 'claim_gift') {
          const g = st.gifts.find(x => x.id === body.p_id && x.user === user.id && !x.claimed);
          if (!g) return json(res, 400, { code: 'P0001', message: 'gift_missing' });
          g.claimed = true;
          if (!st.owned.some(o => o.user === user.id && o.cosmetic === g.cosmetic)) st.owned.push({ user: user.id, cosmetic: g.cosmetic, at: new Date().toISOString() });
          return json(res, 200, g.cosmetic);
        }
        if (fn === 'ideas_updates') return json(res, 200, st.ideas.filter(i => i.user === user.id && i.updated && !(i.seen >= i.updated))
          .map(i => ({ id: i.id, body: i.body, status: i.status, reply: i.reply || null, updated_at: new Date(i.updated).toISOString() })));
        if (fn === 'ideas_seen') { for (const i of st.ideas) if (i.user === user.id && i.updated) i.seen = Date.now(); return json(res, 204); }
        // Bezpieczeństwo i karta profilu: tak jak w schema.sql
        if (fn === 'block_user') {
          if (!st.blocks.some(b => b.user === user.id && b.blocked === body.p_user)) st.blocks.push({ user: user.id, blocked: body.p_user, at: new Date().toISOString() });
          const pairOf = x => (x.from === user.id && x.to === body.p_user) || (x.from === body.p_user && x.to === user.id);
          st.friends = st.friends.filter(f => !pairOf(f)); st.invites = st.invites.filter(i => !pairOf(i)); st.messages = st.messages.filter(m => !pairOf(m));
          return json(res, 204);
        }
        if (fn === 'unblock_user') { st.blocks = st.blocks.filter(b => !(b.user === user.id && b.blocked === body.p_user)); return json(res, 204); }
        if (fn === 'blocked_list') return json(res, 200, st.blocks.filter(b => b.user === user.id).map(b => { const u = st.users.find(x => x.id === b.blocked); return { id: u.id, nick: u.nick, num: u.num, created_at: b.at }; }));
        if (fn === 'report_user') {
          const m = body.p_message ? st.messages.find(x => x.id === body.p_message && x.from === body.p_user && x.to === user.id) : null;
          if (body.p_message && !m) return json(res, 400, { code: 'P0001', message: 'report_message_missing' });
          if (m && st.reports.some(r => r.reporter === user.id && r.message === m.id)) return json(res, 400, { code: 'P0001', message: 'report_exists' });
          const log = m ? st.messages.filter(x => ((x.from === user.id && x.to === body.p_user) || (x.from === body.p_user && x.to === user.id)) && x.id <= m.id).slice(-10)
            .map(x => ({ from: st.users.find(u => u.id === x.from).nick, body: x.body, at: x.at, reported: x.id === m.id })) : [];
          st.reports.push({ id: ++st.reportId, reporter: user.id, user: body.p_user, message: m ? m.id : null, reason: body.p_reason, note: body.p_note || null, messages: log, status: 'new', at: new Date().toISOString() });
          return json(res, 200, st.reportId);
        }
        // Głosowanie na pomysły: tak jak ideas_public i idea_vote w schema.sql
        const isPublic = i => i && i.category !== 'bug' && i.status !== 'rejected' && !banned(st.users.find(u => u.id === i.user));
        if (fn === 'ideas_public') {
          const n = i => st.votes.filter(v => v.idea === i.id).length;
          return json(res, 200, st.ideas.filter(i => isPublic(i) && st.users.some(u => u.id === i.user))
            .sort((a, b) => (body.p_sort === 'new' ? 0 : n(b) - n(a)) || b.id - a.id)
            .map(i => ({ id: i.id, nick: st.users.find(u => u.id === i.user).nick, category: i.category, body: i.body, status: i.status, reply: i.reply || null,
              votes: n(i), voted: st.votes.some(v => v.idea === i.id && v.user === user.id), mine: i.user === user.id, created_at: i.created_at })));
        }
        if (fn === 'idea_vote') {
          const i = st.ideas.find(x => x.id === body.p_id);
          if (!isPublic(i)) return json(res, 400, { code: 'P0001', message: 'idea_missing' });
          if (i.user === user.id) return json(res, 400, { code: 'P0001', message: 'idea_own' });
          st.votes = st.votes.filter(v => !(v.idea === i.id && v.user === user.id));
          if (body.p_on !== false) st.votes.push({ idea: i.id, user: user.id });
          return json(res, 200, st.votes.filter(v => v.idea === i.id).length);
        }
        if (fn === 'my_warnings') return json(res, 200, st.warnings.filter(w => w.user === user.id && !w.seen).map(w => ({ id: w.id, num: w.num, reason: w.reason, created_at: w.at })));
        if (fn === 'warnings_seen') { st.warnings.forEach(w => { if (w.user === user.id) w.seen = true; }); return json(res, 204); }
        // kod serwera dla znajomych (1.2.2): jak server_code_open / _ping / _close / _join w schema.sql (bez limitu i blokad)
        if (fn === 'server_code_open') {
          const a = String(body.p_address || '').toLowerCase();
          if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.e4mc\.link$/.test(a) && !/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/.test(a)) return json(res, 400, { code: 'P0001', message: 'server_address_invalid' });
          st.srvCodes = (st.srvCodes || []).filter(c => c.owner !== user.id || c.address === a);
          let c = st.srvCodes.find(x => x.owner === user.id);
          if (!c) { c = { code: 1000 + Math.floor(Math.random() * 9000), owner: user.id, address: a }; st.srvCodes.push(c); }
          c.version = body.p_version;
          return json(res, 200, c.code);
        }
        if (fn === 'server_code_ping') return json(res, 200, (st.srvCodes || []).some(c => c.owner === user.id));
        if (fn === 'server_code_close') { st.srvCodes = (st.srvCodes || []).filter(c => c.owner !== user.id); return json(res, 204); }
        if (fn === 'server_code_join') {
          const c = (st.srvCodes || []).find(x => x.code === body.p_code);
          if (!c) return json(res, 400, { code: 'P0001', message: 'server_code_missing' });
          const host = st.users.find(u => u.id === c.owner);
          return json(res, 200, { address: c.address, version: c.version, host: host ? host.nick : '?', mine: c.owner === user.id });
        }
        if (fn === 'polls') return json(res, 200, (st.polls || []).filter(p => !p.closed).slice().reverse().map(p => pollJson(p, user.id, p.votes[user.id] != null)));
        if (fn === 'poll_vote') {
          const p = (st.polls || []).find(x => x.id === body.p_poll);
          if (!p) return json(res, 400, { code: 'P0001', message: 'poll_missing' });
          if (p.closed) return json(res, 400, { code: 'P0001', message: 'poll_closed' });
          if (!(body.p_option >= 0 && body.p_option < p.options.length)) return json(res, 400, { code: 'P0001', message: 'poll_option_invalid' });
          p.votes[user.id] = body.p_option;
          return json(res, 200, pollJson(p, user.id, true));
        }
        // wizytówka (1.1.0): jak set_profile_card w schema.sql
        if (fn === 'set_profile_card') {
          const b = String(body.p_bio || '').trim().replace(/\s+/g, ' ') || null, s = String(body.p_server || '').trim().toLowerCase() || null;
          if (banned(user)) return json(res, 400, { code: 'P0001', message: 'banned' });
          if (b && b.length > 120) return json(res, 400, { code: 'P0001', message: 'bio_invalid' });
          if (s && (s.length > 60 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$/.test(s))) return json(res, 400, { code: 'P0001', message: 'server_invalid' });
          user.bio = b; user.favServer = s;
          return json(res, 200, { bio: b, fav_server: s });
        }
        if (fn === 'profile_card') {
          const id = body.p_user || user.id, u = st.users.find(x => x.id === id);
          const fr = (a, b) => st.friends.some(f => f.accepted && ((f.from === a && f.to === b) || (f.from === b && f.to === a)));
          if (id !== user.id && !fr(user.id, id)) return json(res, 400, { code: 'P0001', message: 'not_friend' });
          return json(res, 200, { verified: u.verified || null, id: u.id, nick: u.nick, num: u.num, founder: u.num <= 1000, created_at: u.created, bugs_found: u.bugs || 0, playtime_min: u.playtime || 0, launches: u.launches || 0,
            versions: Object.keys(u.vs || {}).length, friends: st.friends.filter(f => f.accepted && (f.from === id || f.to === id)).length, ideas: st.ideas.filter(i => i.user === id).length,
            ideas_done: st.ideas.filter(i => i.user === id && i.status === 'done').length, owned: st.owned.filter(o => o.user === id).length, mc_name: id === user.id ? null : u.mc || null,
            bio: banned(u) ? null : u.bio || null, fav_server: banned(u) ? null : u.favServer || null,
            equipped: id === user.id ? [] : Object.entries(u.equipped || {}).map(([t, c]) => ({ type: t, id: c, name: cosmetics[c].name, texture: cosmetics[c].texture || null })) });
        }
        if (fn === 'delete_my_profile') { st.users = st.users.filter(u => u.id !== user.id); return json(res, 204); }
        return json(res, 404, { message: 'no function ' + fn });
      }
      if (p === '/rest/v1/announcements') return json(res, 200, st.ann.filter(a => !a.visible_until || new Date(a.visible_until) > new Date()).sort((a, b) => b.pinned - a.pinned || b.id - a.id));
      if (p === '/rest/v1/cosmetics') return json(res, 200, Object.values(cosmetics));
      if (p === '/rest/v1/themes') return json(res, 200, st.themes.map(({ id, starts, ends, enabled, forced, sort, items }) => ({ id, starts, ends, enabled, forced, sort, ...(/items/.test(url.search) ? { items: items || [] } : {}) })));
      if (p === '/rest/v1/cosmetic_colors') {
        const m = /cosmetic_id=(eq|in)\.\(?([^&)]*)\)?/.exec(decodeURIComponent(url.search)), ids = m ? m[2].split(',') : [];
        return json(res, 200, (st.colors || []).filter(c => ids.includes(c.cosmetic_id)).map(c => ({ ...c })));
      }
      if (p === '/rest/v1/app_config') { const k = (/key=eq\.([\w]+)/.exec(url.search) || [])[1]; return json(res, 200, Object.entries(st.config).filter(([x]) => !k || x === k).map(([key, value]) => ({ key, value }))); }
      if (p === '/rest/v1/bad_mods') return json(res, 200, (st.badMods || []).map(x => ({ ...x })));
      if (!user) return json(res, 401, { code: '42501', message: 'permission denied' });
      if (p === '/rest/v1/profiles') {
        if (req.method === 'PATCH') { user.settings = body.settings; user.settingsAt = body.settings_updated_at; return json(res, 204); }
        return json(res, 200, user.noProfile ? [] : [profileRow(user)]);
      }
      if (p === '/rest/v1/ideas') return json(res, 200, st.ideas.filter(i => i.user === user.id).sort((a, b) => b.id - a.id).map(({ user: _, ...i }) => i));
      if (p === '/rest/v1/owned_cosmetics') return json(res, 200, st.owned.filter(o => o.user === user.id).map(o => ({ source: o.source || 'code', acquired_at: o.at, cosmetics: cosmetics[o.cosmetic] })));
      if (p === '/rest/v1/mod_backups') {
        if (req.method === 'POST') { st.backups = st.backups.filter(b => !(b.user === user.id && b.game_version === body.game_version)); st.backups.push({ ...body, user: user.id }); return json(res, 201); }
        const gv = decodeURIComponent((url.searchParams.get('game_version') || '').replace(/^eq\./, ''));
        return json(res, 200, st.backups.filter(b => b.user === user.id && b.game_version === gv));
      }
      return json(res, 404, { message: 'not found ' + p });
    });
  });
  return { server, st, cosmetics };
}

if (require.main === module) {
  const port = +process.argv[2] || 54321;
  createFake().server.listen(port, () => console.log('fake supabase on http://127.0.0.1:' + port));
}
module.exports = { createFake };
