// Profil MiB w procesie głównym: sesja, konto, kosmetyki, ustawienia, statystyki, kopia modów.
// Wszystko, co dostaje interfejs, to zwykłe obiekty; błąd to {error: kod}, nigdy wyjątek.
const P = require('./lib/profile');

const SESSION = 'mib-session.json', QUEUE = 'mib-stats-queue.json', REVIEW = 'mib-mod-review.json';
const QUEUE_MAX = 200;
// Funkcje panelu admina; baza i tak sprawdza, czy wywołuje je admin
const ADMIN_FNS = new Set(['admin_save_bad_mod', 'admin_delete_bad_mod', 'admin_set_staff', 'admin_list_staff', 'admin_mute', 'admin_player_view', 'admin_appeals', 'admin_answer_appeal', 'admin_message', 'admin_broadcast', 'admin_end_broadcast', 'admin_names', 'admin_clear_name', 'admin_launcher_stats', 'admin_refund', 'admin_save_discount', 'admin_discounts', 'admin_delete_discount', 'admin_set_creator', 'admin_set_rarity', 'admin_save_colors', 'admin_stats', 'admin_find_players', 'admin_player_cosmetics', 'admin_grant', 'admin_revoke', 'admin_grant_all', 'admin_revoke_all', 'admin_list_banned', 'admin_delete_player',
  'admin_save_cosmetic', 'admin_delete_cosmetic', 'admin_create_codes', 'admin_list_codes', 'admin_delete_code',
  'admin_list_announcements', 'admin_save_announcement', 'admin_delete_announcement',
  'admin_list_ideas', 'admin_count_new_ideas', 'admin_set_idea_status', 'admin_delete_idea', 'admin_answer_idea', 'admin_gift', 'admin_gift_all',
  'admin_idea_details', 'admin_list_reports', 'admin_count_new_reports', 'admin_warn', 'admin_ban', 'admin_unban', 'admin_dismiss_report', 'admin_activity',
  'admin_give_coins', 'admin_set_config', 'admin_set_price', 'admin_list_offers', 'admin_save_offer', 'admin_delete_offer', 'admin_coin_log', 'admin_shop_stats', 'admin_retention', 'admin_features', 'admin_clear_card', 'admin_save_poll', 'admin_polls', 'admin_close_poll', 'admin_delete_poll', 'admin_launcher_errors', 'admin_count_launcher_errors', 'admin_fix_launcher_error', 'admin_delete_launcher_error',
  'admin_list_themes', 'admin_save_theme', 'admin_advent', 'admin_set_advent_day']);
const CRASH_MAX = 20000;

// hidden(): tryb niewidoczny (znajomi widzą offline); openExternal(url): strona w przeglądarce (sklep);
// mcProof(): {name, serverId} po zgłoszeniu aktywnego konta Minecraft w sesji Mojanga (main.js) albo null bez konta
function createProfile({ supa, store, safeStorage, randomBytes, now = Date.now, mods, hidden = () => false, openExternal = async () => {}, mcProof = async () => null }) {
  let sess = null, restored = false, game = null, flushing = null, seq = 0, server = null, shareServer = true, lastPing = 0;
  let loggedInNow = false; // zalogowany w tym uruchomieniu launchera (a nie sesją zapisaną na dysku)
  let remember = true; // „Nie zapamiętuj mnie na tym komputerze” (od 0.35.0): sesja tylko w pamięci, bez pliku
  const modLocks = {};

  function saveSession(s) {
    sess = s;
    restored = true; // sesja w pamięci jest ważniejsza niż plik z dysku
    if (!s || !remember) return store.remove(SESSION);
    // Hasła nie zapisujemy nigdy; refresh token tylko zaszyfrowany przez system. ID profilu nie jest tajne.
    // błąd systemowego schowka haseł (Mac: pęk kluczy) nie psuje logowania: sesja zostaje w pamięci
    try { if (safeStorage.isEncryptionAvailable()) store.write(SESSION, { t: safeStorage.encryptString(s.refreshToken).toString('base64'), u: s.userId }); } catch {}
  }
  function restore() {
    if (restored) return;
    restored = true;
    const f = store.read(SESSION, null);
    if (f && f.t && safeStorage.isEncryptionAvailable()) {
      try { sess = { refreshToken: safeStorage.decryptString(Buffer.from(f.t, 'base64')), expiresAt: 0, userId: f.u }; } catch { store.remove(SESSION); }
    }
  }
  // Link do sklepu z bazy (tylko https) albo null; stara baza bez tabeli app_config = brak sklepu
  async function shopUrl() {
    const rows = await supa.select('app_config', 'select=value&key=eq.shop_url').catch(e => (e.code === 'schema_outdated' ? [] : Promise.reject(e)));
    const u = Array.isArray(rows) && rows[0] ? rows[0].value : null;
    return typeof u === 'string' && P.validShopUrl(u) ? u : null;
  }
  // Ważny access token albo null (brak profilu). Brak sieci rzuca dalej ('offline').
  // Jedno odświeżenie naraz (od 0.47.0): przy starcie launchera stan, obecność i profil z konta Minecraft pytają równocześnie,
  // a refresh token działa raz — drugie odświeżenie tym samym tokenem kończyło się wylogowaniem z profilu MiB
  let refreshing = null;
  async function token() {
    restore();
    if (!sess) return null;
    if (sess.accessToken && sess.expiresAt - now() > 60000) return sess.accessToken;
    const was = sess;
    if (!refreshing || refreshing.rt !== was.refreshToken) {
      const p = (async () => {
        try {
          const s = await supa.refresh(was.refreshToken);
          if (sess === was) saveSession(s); // w międzyczasie nowa sesja (np. logowanie kontem Minecraft) wygrywa
        } catch (e) {
          if (e.code !== 'bad_login') throw e;
          if (sess === was) saveSession(null);
        }
      })();
      refreshing = { rt: was.refreshToken, p };
      const done = () => { if (refreshing && refreshing.p === p) refreshing = null; };
      p.then(done, done);
    }
    await refreshing.p;
    return sess ? sess.accessToken : null;
  }
  async function need() {
    const t = await token();
    if (!t) throw Object.assign(new Error('not_logged_in'), { code: 'not_logged_in' });
    return t;
  }
  // Wywołanie z tokenem; gdy serwer uzna token za wygasły, odświeżamy raz i ponawiamy
  async function authed(fn) {
    try {
      return await fn(await need());
    } catch (e) {
      if (e.code !== 'auth_expired' || !sess) throw e;
      sess.accessToken = null;
      return fn(await need());
    }
  }

  // ===== Statystyki =====
  // Kolejka sesji gry: każda ma id i profil; plik czytamy na nowo przed każdym zapisem, żeby nic nie zgubić ani nie policzyć dwa razy
  function flushStats() {
    if (flushing) return flushing;
    flushing = (async () => {
      for (;;) {
        const uid = sess && sess.userId;
        const next = uid && store.read(QUEUE, []).find(e => e.u === uid);
        if (!next) return;
        await authed(t => supa.rpc('add_play_session', { p_version: next.v, p_minutes: next.min }, t));
        store.write(QUEUE, store.read(QUEUE, []).filter(e => e.id !== next.id));
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  // Panel admina (od 0.35.0): baza otwiera go tylko w sesji potwierdzonej kontem Minecraft właściciela (admin_unlock,
  // Mojang; token Minecrafta tylko do Mojanga). Sama sesja profilu admina, np. pozostawiona na cudzym komputerze, nie wystarcza.
  let unlocking = null;
  function adminUnlock() {
    if (!unlocking) unlocking = (async () => {
      const p = await mcProof().catch(() => null);
      if (!p) return false;
      const r = await authed(t => supa.rpc('admin_unlock', { p_name: p.name, p_server_id: p.serverId }, t)).catch(() => null);
      return !!(r && r.ok);
    })().finally(() => { unlocking = null; });
    return unlocking;
  }
  async function adminCheck() {
    const s = await authed(t => supa.rpc('admin_status', {}, t)).catch(e => (e.code === 'schema_outdated' ? 'old' : null));
    // baza bez schema.sql z 0.35.0
    if (s === 'old') return authed(t => supa.rpc('is_admin', {}, t)).then(Boolean, () => false);
    if (!s || !s.admin) return false;
    // rola od 1.2.0: admin, moderator albo pomocnik (stara baza: admin)
    const role = s.role || 'admin';
    return (s.unlocked || (await adminUnlock())) ? role : false;
  }

  async function state() {
    let t;
    try { t = await token(); } catch { return { offline: true }; }
    if (!t) return { loggedIn: false };
    await flushStats().catch(() => {});
    try {
      const sel = cols => authed(t2 => supa.select('profiles', 'select=' + cols + '&id=eq.' + sess.userId, t2)), base = 'nick,num,founder,created_at,playtime_min,launches,version_stats,bugs_found';
      // ostrzeżenia i ban od 0.20.0, konto Minecraft od 0.26.0; baza bez nowego schema.sql: profil działa bez nich
      // ban czasowy od 1.2.0 (banned_until); starsza baza bez niego
      const [p] = await sel(base + ',warnings,banned_at,banned_until,ban_reason,mc_name,mc_uuid')
        .catch(e => (e.code === 'schema_outdated' ? sel(base + ',warnings,banned_at,ban_reason,mc_name,mc_uuid') : Promise.reject(e)))
        .catch(e => (e.code === 'schema_outdated' ? sel(base + ',warnings,banned_at,ban_reason') : Promise.reject(e)))
        .catch(e => (e.code === 'schema_outdated' ? sel(base) : Promise.reject(e)));
      if (!p) return { needsProfile: true }; // konto bez profilu: gracz wybiera nick i dokańcza profil
      const admin = await adminCheck();
      safe.presence({ soft: true }); // znajomi od razu widzą, że launcher działa (nie częściej niż co minutę)
      return {
        admin: !!admin, staffRole: admin === true ? 'admin' : admin || null,
        loggedIn: true, nick: p.nick, mibId: P.formatMibId(p.num), founder: p.founder, createdAt: p.created_at, bugsFound: p.bugs_found || 0,
        warnings: p.warnings || 0, banned: !!p.banned_at && !(p.banned_until && new Date(p.banned_until) <= new Date(now())), bannedUntil: p.banned_until || null, banReason: p.ban_reason || null,
        playtimeMin: p.playtime_min, launches: p.launches, versionStats: p.version_stats || {}, mcName: p.mc_name || null, mcUuid: p.mc_uuid || null,
      };
    } catch (e) {
      if (e.code === 'not_logged_in') return { loggedIn: false };
      // Inne błędy są chwilowe: nie wylogowujemy gracza
      return { offline: true, error: e.code || 'unknown' };
    }
  }

  // ===== Kopia modów =====
  // „Przejrzana” kopia: ten profil na tym komputerze i w tym katalogu gry ją przywrócił, zastąpił albo sam utworzył
  const reviewKey = gv => [sess && sess.userId, mods.root(), gv].join('|');
  const reviewed = gv => !!store.read(REVIEW, {})[reviewKey(gv)];
  const markReviewed = gv => store.write(REVIEW, { ...store.read(REVIEW, {}), [reviewKey(gv)]: true });
  const remoteBackup = async gv => (await authed(t => supa.select('mod_backups', 'select=game_version,loader,mods,skipped&game_version=eq.' + encodeURIComponent(gv), t)))[0] || null;
  async function pushMods(gv) {
    const files = mods.scan(gv), ids = files.length ? await mods.identify(files.map(f => f.sha1)) : {};
    const list = files.filter(f => ids[f.sha1]).map(f => ({ project: ids[f.sha1].project_id, version: ids[f.sha1].id, file: f.file.replace(/\.disabled$/, ''), on: f.on }));
    await authed(t => supa.upsert('mod_backups', { user_id: sess.userId, game_version: gv, loader: mods.loader(gv), mods: list, skipped: files.length - list.length, updated_at: new Date(now()).toISOString() }, t));
    markReviewed(gv);
  }
  // Zmiany modów jednej wersji obsługujemy po kolei, żeby starsza kopia nie nadpisała nowszej
  const serial = (gv, fn) => (modLocks[gv] = (modLocks[gv] || Promise.resolve()).catch(() => {}).then(fn));

  const api = {
    state,
    modsChanged: gv => serial(gv, async () => {
      restore();
      if (!sess || !(await token())) return;
      const r = await remoteBackup(gv);
      if (P.backupDecision({ hasRemote: !!(r && r.mods && r.mods.length), reviewed: reviewed(gv) }) === 'push') await pushMods(gv);
    }),
    async modInfo({ gv }) {
      const r = await remoteBackup(gv);
      return r ? { count: (r.mods || []).length, skipped: r.skipped || 0, reviewed: reviewed(gv) } : null;
    },
    modReplace: ({ gv }) => serial(gv, async () => { await pushMods(gv); return { ok: true }; }),
    async modRestore({ gv }) {
      const r = await remoteBackup(gv);
      if (!r) return { added: 0, skipped: 0, failed: 0 };
      const local = mods.loader(gv);
      if (local && r.loader && local !== r.loader) return { error: 'loader_mismatch' };
      if (!local && r.loader) mods.setLoader(gv, r.loader);
      const out = { added: 0, skipped: 0, failed: 0 };
      for (const m of r.mods || []) {
        if (mods.exists(gv, m.file)) { out.skipped++; continue; }
        try { await mods.download(gv, m.version, m.on); out.added++; } catch { out.failed++; }
      }
      markReviewed(gv);
      return out;
    },
    async signup({ email, password, nick }) {
      const bad = P.validateNick(nick);
      if (bad) return { error: bad };
      if (String(password || '').length < 8) return { error: 'weak_password' };
      saveSession(await supa.signUp(String(email).trim(), password, nick));
      loggedInNow = true;
      const st = await state();
      // Gdy baza nie utworzyła profilu sama (np. brak triggera), dokańczamy go tym samym nickiem
      return st.needsProfile ? api.createProfile({ nick }) : st;
    },
    async login({ email, password }) {
      saveSession(await supa.signIn(String(email).trim(), password));
      loggedInNow = true;
      return state();
    },
    // Wylogowanie z profilu (od 0.27.0 bez przycisku: razem z kontem Microsoft albo przy zmianie konta, main.js)
    async logout() {
      try { const t = await token(); if (t) await supa.signOut(t); } catch {}
      saveSession(null);
      loggedInNow = false;
      return { loggedIn: false };
    },
    // Konto Microsoft „nie zapamiętuj mnie” (main.js): sesja profilu tylko w pamięci, plik z dysku znika od razu
    setRemember({ on }) {
      remember = on !== false;
      if (!remember) store.remove(SESSION);
      else if (sess) saveSession(sess);
      return { remember };
    },
    // Sklep do oglądania bez logowania (od 0.35.0): kosmetyki na sprzedaż dziś (tabele czytają wszyscy)
    async catalog() {
      const [list, th] = await Promise.all([api.allCosmetics(),
        supa.select('themes', 'select=id,starts,ends,enabled,forced,items').catch(e => (e.code === 'schema_outdated' ? [] : Promise.reject(e)))]);
      return P.browseCatalog(list, th, new Date(now()));
    },
    // Start launchera bez aktywnego konta Microsoft (od 0.35.0, main.js): profil idzie za kontem Microsoft, więc sesja
    // zapisana przy poprzednim uruchomieniu się wylogowuje (nie zostaje np. na szkolnym komputerze). Logowania e-mailem
    // w tym uruchomieniu to nie dotyczy.
    async dropSaved() {
      restore();
      if (!sess || loggedInNow) return { was: false };
      await api.logout();
      return { was: true };
    },
    // ===== Profil MiB z konta Minecraft (od 0.26.0) =====
    // Launcher potwierdza konto u Mojanga (main.js: join z losowym serverId), a funkcja mc-login w Supabase loguje do
    // profilu połączonego z tym kontem albo zakłada nowy; profil z e-mailem łączy się z kontem Minecraft (link_minecraft)
    async mcLogin({ name, serverId }) {
      const s = await supa.mcLogin(name, serverId);
      // przełączenie z innego profilu: stara sesja wylogowana także na serwerze (gdy się da)
      restore();
      const old = sess && sess.accessToken;
      if (old) { try { await supa.signOut(old); } catch {} }
      saveSession(s);
      loggedInNow = true;
      return { ...(await state()), created: s.created };
    },
    mcLink: ({ name, serverId }) => authed(t => supa.rpc('link_minecraft', { p_name: name, p_server_id: serverId }, t)),
    async remove() {
      const uid = sess && sess.userId;
      await authed(t => supa.rpc('delete_my_profile', {}, t));
      saveSession(null);
      store.write(QUEUE, store.read(QUEUE, []).filter(e => e.u !== uid));
      return { loggedIn: false };
    },
    async createProfile({ nick }) {
      const bad = P.validateNick(nick);
      if (bad) return { error: bad };
      await authed(t => supa.rpc('create_my_profile', { p_nick: nick }, t));
      return state();
    },
    // Ogłoszenia widzą wszyscy, także bez profilu (baza pokazuje tylko aktualne)
    // gracze MiB online na stronie głównej (od 1.2.0): same liczby, bez logowania
    online: () => supa.rpc('mib_online', {}),
    announcements: () => supa.select('announcements', 'select=id,title,body,pinned,popup,created_at&order=pinned.desc,created_at.desc&limit=10')
      .catch(e => (e.code === 'schema_outdated' ? supa.select('announcements', 'select=id,title,body,pinned,created_at&order=pinned.desc,created_at.desc&limit=10') : Promise.reject(e))),
    // lite: bez tekstur (do list wyboru), żeby nie pobierać ich niepotrzebnie
    // (cena od 0.24.0; stara baza jej nie ma)
    allCosmetics: ({ lite } = {}) => {
      const q = cols => supa.select('cosmetics', 'select=' + cols + (lite ? '' : ',texture') + '&order=created_at.desc');
      return q('id,name,type,price,rarity').catch(e => (e.code === 'schema_outdated' ? q('id,name,type,price').catch(e2 => (e2.code === 'schema_outdated' ? q('id,name,type') : Promise.reject(e2))) : Promise.reject(e)));
    },
    // kolory kosmetyku do panelu admina (od 1.2.0; tabela czytają wszyscy)
    cosColors: ({ id }) => (/^[a-z0-9_]{1,64}$/.test(String(id || '')) ? supa.select('cosmetic_colors', 'select=idx,name,texture&cosmetic_id=eq.' + id + '&order=idx') : Promise.resolve([])),
    async admin({ fn, args }) {
      if (!ADMIN_FNS.has(fn)) return { error: 'not_admin_fn' };
      const call = () => authed(t => supa.rpc(fn, args || {}, t));
      // potwierdzenie sesji wygasło (12 godzin): potwierdzamy jeszcze raz i ponawiamy
      try { return await call(); } catch (e) {
        if (e.code !== 'admin_locked' || !(await adminUnlock())) throw e;
        return call();
      }
    },
    async nickFree({ nick }) {
      const bad = P.validateNick(nick);
      if (bad) return { error: bad };
      return { free: !!(await supa.rpc('nick_available', { p_nick: nick })) };
    },
    async cosmetics() {
      // rzadkość i kolory od 1.2.0 (stara baza: bez nich)
      const owned = cols => authed(t => supa.select('owned_cosmetics', 'select=source,acquired_at,cosmetics(' + cols + ')&order=acquired_at.desc', t));
      const [rows, [p]] = await Promise.all([
        owned('id,name,type,image_url,texture,rarity').catch(e => (e.code === 'schema_outdated' ? owned('id,name,type,image_url,texture') : Promise.reject(e))),
        authed(t => supa.select('profiles', 'select=equipped,colors&id=eq.' + sess.userId, t)).catch(() => authed(t => supa.select('profiles', 'select=equipped&id=eq.' + sess.userId, t))).catch(() => [])]);
      const eq = (p && p.equipped) || {}, chosen = (p && p.colors) || {};
      const ids = rows.filter(r => r.cosmetics && /^[a-z0-9_]{1,64}$/.test(r.cosmetics.id)).map(r => r.cosmetics.id);
      let cl = [];
      if (ids.length) cl = await supa.select('cosmetic_colors', 'select=cosmetic_id,idx,name,texture&cosmetic_id=in.(' + ids.join(',') + ')&order=idx').catch(() => []);
      const byId = {};
      for (const c of Array.isArray(cl) ? cl : []) (byId[c.cosmetic_id] = byId[c.cosmetic_id] || []).push({ idx: c.idx, name: c.name, texture: c.texture });
      // tekstura z panelu admina ma pierwszeństwo przed zewnętrznym obrazkiem; wybrany kolor zastępuje teksturę (też w grze)
      return rows.filter(r => r.cosmetics).map(r => P.withColor({ id: r.cosmetics.id, name: r.cosmetics.name, type: r.cosmetics.type, imageUrl: r.cosmetics.texture || r.cosmetics.image_url,
        texture: r.cosmetics.texture || null, rarity: r.cosmetics.rarity || null, acquiredAt: r.acquired_at, source: r.source, equipped: eq[r.cosmetics.type] === r.cosmetics.id,
        colors: (byId[r.cosmetics.id] || []).map(c => ({ idx: c.idx, name: c.name })) }, byId[r.cosmetics.id], Number(chosen[r.cosmetics.id]) || 0));
    },
    // ===== Kosmetyki i sklep (od 1.2.0): kolor, lista życzeń =====
    setColor: ({ id, idx }) => authed(t => supa.rpc('set_cosmetic_color', { p_cosmetic: id, p_idx: Number(idx) || 0 }, t)).then(() => ({ ok: true })),
    wish: ({ id }) => authed(t => supa.rpc('wish_toggle', { p_cosmetic: id }, t)).then(on => ({ on: !!on })),
    friendWishlist: ({ id }) => authed(t => supa.rpc('friend_wishlist', { p_user: id }, t)),
    // MiB Coins gracza (null: stara baza) i link do sklepu
    async wallet() {
      const shop = await shopUrl();
      if (!(await token())) return { loggedIn: false, coins: null, shopUrl: shop };
      const [p] = await authed(t => supa.select('profiles', 'select=coins&id=eq.' + sess.userId, t)).catch(e => (e.code === 'schema_outdated' ? [null] : Promise.reject(e)));
      return { loggedIn: true, coins: p && Number.isInteger(p.coins) ? p.coins : null, shopUrl: shop };
    },
    // Strona sklepu w przeglądarce z numerem MiB gracza w adresie (?mib=MIB-000123), żeby sklep wiedział, komu dopisać coinsy
    async shopOpen() {
      const shop = await shopUrl();
      if (!shop) return { error: 'shop_missing' };
      const url = new URL(shop);
      if (await token()) {
        const [p] = await authed(t => supa.select('profiles', 'select=num&id=eq.' + sess.userId, t)).catch(() => []);
        if (p && p.num) url.searchParams.set('mib', P.formatMibId(p.num));
      }
      await openExternal(url.toString());
      return { ok: true };
    },
    // ===== Sklep za MiB Coins (od 0.24.0): ceny, zakup i prezent dla znajomego pilnuje baza =====
    shop: () => authed(t => supa.rpc('shop', {}, t)),
    // to: znajomy, który dostanie kosmetyk w prezencie (puste = dla siebie)
    // deliver: dzień dostarczenia prezentu (RRRR-MM-DD, od 1.2.0), np. urodziny znajomego
    async buy({ id, to, message, deliver }) {
      const m = String(message || '').trim();
      if (m.length > 200) return { error: 'gift_message_long' };
      const d = to && /^\d{4}-\d{2}-\d{2}$/.test(String(deliver || '')) ? deliver : null;
      return authed(t => supa.rpc('buy_cosmetic', { p_cosmetic: id, p_for: to || null, p_message: to && m ? m : null, ...(d ? { p_deliver: d } : {}) }, t));
    },
    buyOffer: ({ id }) => authed(t => supa.rpc('buy_offer', { p_offer: id }, t)),
    coinLog: ({ before } = {}) => authed(t => supa.rpc('my_coin_log', { p_before: before || null }, t)),
    // Nagroda dzienna (baza daje ją raz na dobę); stara baza: nic
    daily: () => authed(t => supa.rpc('claim_daily', {}, t)).catch(e => (e.code === 'schema_outdated' ? { claimed: false } : Promise.reject(e))),
    // ===== Motywy świąteczne (od 0.25.0): daty z bazy (czytają wszyscy), stara baza = wbudowane daty =====
    themes: () => supa.select('themes', 'select=id,starts,ends,enabled,forced,sort&order=sort').catch(e => (e.code === 'schema_outdated' ? [] : Promise.reject(e))),
    // Nagrody świąteczne do odebrania teraz i kalendarz adwentowy; baza sprawdza daty i to, czy już odebrane
    themeGifts: () => authed(t => supa.rpc('my_theme_gifts', {}, t)).catch(e => (e.code === 'schema_outdated' ? [] : Promise.reject(e))),
    claimThemeGift: ({ id }) => authed(t => supa.rpc('claim_theme_gift', { p_theme: id }, t)),
    advent: () => authed(t => supa.rpc('advent', {}, t)).catch(e => (e.code === 'schema_outdated' ? { open: false, days: [] } : Promise.reject(e))),
    claimAdvent: ({ day }) => authed(t => supa.rpc('claim_advent', { p_day: day }, t)),
    // Ustawienia peta (od 0.34.0): tryb fly|shoulder|walk, strona left|right, imię; stara baza = domyślne
    async pet() {
      const [p] = await authed(t => supa.select('profiles', 'select=pet&id=eq.' + sess.userId, t)).catch(e => (e.code === 'schema_outdated' ? [null] : Promise.reject(e)));
      return P.petSettings(p && p.pet);
    },
    async setPet({ mode, side, name }) {
      const nm = String(name == null ? '' : name).trim();
      if (nm && P.cleanText(nm) !== nm) return { error: 'pet_name_invalid' };
      return P.petSettings(await authed(t => supa.rpc('set_pet', { p_mode: mode, p_side: side, p_name: nm }, t)));
    },
    // Założenie (id) albo zdjęcie (id = null) kosmetyku danego typu; baza sprawdza, czy gracz go ma
    // zestawy kosmetyków (od 0.47.3): lista, zapis założonych pod nazwą, założenie zestawu, usunięcie
    async outfits() { return (await authed(t => supa.rpc('my_outfits', {}, t))) || []; },
    async outfitSave({ name }) { return { ok: true, id: await authed(t => supa.rpc('save_outfit', { p_name: String(name || '').trim().slice(0, 24) }, t)) }; },
    async outfitWear({ id }) { return { ok: true, equipped: (await authed(t => supa.rpc('wear_outfit', { p_id: Number(id) }, t))) || {} }; },
    async outfitDelete({ id }) { await authed(t => supa.rpc('delete_outfit', { p_id: Number(id) }, t)); return { ok: true }; },
    async equip({ type, id }) {
      const equipped = await authed(t => supa.rpc('equip_cosmetic', { p_type: type, p_id: id || null }, t));
      return { ok: true, equipped: equipped || {} };
    },
    async redeem({ code }) {
      const r = await authed(t => supa.rpc('redeem_code', { p_code: String(code || '').trim().toUpperCase() }, t));
      // od 0.47.4 kod może dać MiB Coins (coins, balance — saldo po odebraniu); id null = bez przedmiotu
      return { id: r.cosmetic_id || null, name: r.name, type: r.type, imageUrl: r.image_url, coins: r.coins || 0, balance: Number.isInteger(r.balance) ? r.balance : null };
    },
    // ===== Gracze MiB w grze (logo przed nickiem, peleryny innych) =====
    // Zgłoszenie konta Minecrafta (potwierdza je Mojang); z profilem MiB baza łączy konto z profilem (peleryna)
    async mibHello({ name, serverId }) {
      let t = null;
      try { t = await token(); } catch {}
      return supa.rpc('mib_hello', { p_name: name, p_server_id: serverId }, t || undefined);
    },
    mibPing: ({ uuid, token: tok, online }) => supa.rpc('mib_ping', { p_uuid: uuid, p_token: tok, p_online: online !== false }),
    // emotki widoczne dla innych graczy MiB (od 1.2.0): ten sam token obecności co mib_ping
    mibEmote: ({ uuid, token: tok, emote, len }) => supa.rpc('mib_emote', { p_uuid: uuid, p_token: tok, p_emote: emote, p_len: len | 0 }),
    mibEmotes: ({ uuid, token: tok, ids, names }) => supa.rpc('mib_emotes', { p_uuid: uuid, p_token: tok, p_ids: ids, p_names: names }),
    mibWho: ({ ids, names }) => supa.rpc('mib_who', { p_ids: ids || [], p_names: names || [] }),
    // Tekstury kosmetyków innych graczy (tabela cosmetics jest publiczna); id tylko z bezpiecznych znaków
    async capeTextures({ ids }) {
      const ok = (ids || []).filter(id => /^[a-z0-9_]{2,32}$/.test(id));
      if (!ok.length) return [];
      // kolory (od 1.2.0): id__c<numer> z cosmetic_colors
      const col = ok.filter(id => /__c\d$/.test(id)), plain = ok.filter(id => !/__c\d$/.test(id));
      const [a, b] = await Promise.all([plain.length ? supa.select('cosmetics', 'select=id,texture&id=in.(' + plain.join(',') + ')') : [],
        col.length ? supa.rpc('color_textures', { p_ids: col }).catch(() => []) : []]);
      return [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])];
    },
    async submitIdea({ category, body }) {
      const bad = P.validateIdea({ category, body });
      if (bad) return { error: bad };
      const id = await authed(t => supa.rpc('submit_idea', { p_category: category, p_body: String(body).trim() }, t));
      return { ok: true, id };
    },
    myIdeas: () => authed(t => supa.select('ideas', 'select=id,category,body,status,reply,rewarded,created_at&order=created_at.desc&limit=20', t)),
    // Pomysły innych graczy do głosowania (sort: 'top' albo 'new') i głos na pomysł (on = false cofa głos)
    ideasPublic: ({ sort } = {}) => authed(t => supa.rpc('ideas_public', { p_sort: sort === 'new' ? 'new' : 'top' }, t)),
    async ideaVote({ id, on }) { return { votes: await authed(t => supa.rpc('idea_vote', { p_id: id, p_on: on !== false }, t)) }; },
    // Zmiany w moich pomysłach (status, odpowiedź twórcy) i ich obejrzenie
    ideaUpdates: () => authed(t => supa.rpc('ideas_updates', {}, t)),
    async ideasSeen() { await authed(t => supa.rpc('ideas_seen', {}, t)); return { ok: true }; },
    // Raport awarii jako zgłoszenie błędu (raport składa main.js bez tokenów); za długi: początek i koniec
    // błąd launchera (od 0.47.3, main.js reportError): bez logowania, już bez danych osobowych
    async reportError(x) {
      await supa.rpc('report_launcher_error', { p_hash: x.hash, p_kind: x.kind, p_message: x.message, p_stack: x.stack || null,
        p_version: x.version, p_system: x.system, p_install: x.install });
      return true;
    },
    async submitCrash({ body, details }) {
      const b = String(body || '').trim();
      if (b.length < 10) return { error: 'idea_short' };
      let d = String(details || '');
      // od 1.1.0 na początku raportu jest awaria (przyczyna i fragment raportu Minecrafta), na końcu log — zostają oba
      if (d.length > CRASH_MAX) d = d.slice(0, 10000) + '\n[…]\n' + d.slice(-(CRASH_MAX - 10010));
      return { ok: true, id: await authed(t => supa.rpc('submit_crash', { p_body: b.slice(0, 1000), p_details: d }, t)) };
    },
    // Prezenty od MiB: do odebrania (kosmetyk trafia na profil dopiero po „Odbierz”)
    gifts: () => authed(t => supa.rpc('my_gifts', {}, t)),
    async claimGift({ id }) { return { cosmetic: await authed(t => supa.rpc('claim_gift', { p_id: id }, t)) }; },
    async pullSettings() {
      const [p] = await authed(t => supa.select('profiles', 'select=settings,settings_updated_at&id=eq.' + sess.userId, t));
      return p && p.settings ? { settings: p.settings, updatedAt: Number(p.settings_updated_at) || 0 } : null;
    },
    async pushSettings({ settings, updatedAt }) {
      await authed(t => supa.update('profiles', 'id=eq.' + sess.userId, { settings: P.pickSynced(settings), settings_updated_at: updatedAt }, t));
      return { ok: true };
    },
    // ===== Znajomi =====
    friends: () => authed(t => supa.rpc('friends_list', {}, t)),
    async friendRequest({ who }) {
      const w = String(who || '').trim();
      if (!w || w.length > 20) return { error: 'friend_not_found' };
      return { result: await authed(t => supa.rpc('friend_request', { p_who: w }, t)) };
    },
    async friendAnswer({ id, accept }) {
      await authed(t => supa.rpc('friend_answer', { p_from: id, p_accept: !!accept }, t));
      return { ok: true };
    },
    async friendRemove({ id }) {
      await authed(t => supa.rpc('friend_remove', { p_user: id }, t));
      return { ok: true };
    },
    // Zaproszenia do gry: na serwer, na którym gracz gra teraz (baza bierze go z obecności)
    async inviteFriend({ id }) {
      return { result: await authed(t => supa.rpc('game_invite', { p_user: id }, t)) };
    },
    invites: () => authed(t => supa.rpc('game_invites_list', {}, t)),
    // Serwer, na który można teraz zaprosić znajomych (gra działa, mod zgłosił serwer, gracz go pokazuje)
    nowPlaying: () => ({ playing: !!game, server: game && shareServer && !hidden() ? server : null }),
    async inviteDismiss({ id }) {
      await authed(t => supa.rpc('game_invite_dismiss', { p_from: id }, t));
      return { ok: true };
    },
    // ===== Party (0.38.0): do 8 osób, lider zaprasza znajomych, czat party; schema.sql robi resztę =====
    partyState: () => authed(t => supa.rpc('party_state', {}, t)),
    async partyInvite({ id }) { return { party: await authed(t => supa.rpc('party_invite', { p_user: id }, t)) }; },
    partyInvites: () => authed(t => supa.rpc('party_invites', {}, t)),
    async partyAnswer({ id, accept }) { return { result: await authed(t => supa.rpc('party_answer', { p_party: id, p_accept: !!accept }, t)) }; },
    async partyLeave() { await authed(t => supa.rpc('party_leave', {}, t)); return { ok: true }; },
    async partyKick({ id }) { await authed(t => supa.rpc('party_kick', { p_user: id }, t)); return { ok: true }; },
    partyMessages: ({ after } = {}) => authed(t => supa.rpc('party_messages', { p_after: Number(after) || 0 }, t)),
    async partySend({ body }) {
      const b = String(body == null ? '' : body).trim();
      if (!b) return { error: 'message_empty' };
      if (b.length > 300) return { error: 'message_long' };
      if (P.secretLike(body)) return { error: 'secret_like' };
      return { result: await authed(t => supa.rpc('party_send', { p_body: b }, t)) };
    },
    // ===== Bezpieczeństwo: blokowanie, zgłoszenia, ostrzeżenia =====
    async block({ id }) { await authed(t => supa.rpc('block_user', { p_user: id }, t)); return { ok: true }; },
    async unblock({ id }) { await authed(t => supa.rpc('unblock_user', { p_user: id }, t)); return { ok: true }; },
    blocked: () => authed(t => supa.rpc('blocked_list', {}, t)),
    // message: zgłaszana wiadomość od tej osoby (albo null: zgłoszenie samego gracza)
    async report({ id, message, reason, note }) {
      return { id: await authed(t => supa.rpc('report_user', { p_user: id, p_message: message || null, p_reason: reason, p_note: String(note || '').trim() || null }, t)) };
    },
    warnings: () => authed(t => supa.rpc('my_warnings', {}, t)),
    async warningsSeen() { await authed(t => supa.rpc('warnings_seen', {}, t)); return { ok: true }; },
    // Liczby do osiągnięć: moje (id puste) albo znajomego (z nazwą konta Minecraft i założonymi kosmetykami)
    card: ({ id } = {}) => authed(t => supa.rpc('profile_card', { p_user: id || null }, t)),
    // wizytówka (od 1.1.0): opis i ulubiony serwer na karcie u znajomych
    // ankiety (od 1.1.0): trwające z moim głosem (wyniki po głosie) i głosowanie
    polls: () => authed(t => supa.rpc('polls', {}, t)),
    // kod serwera dla znajomych (od 1.2.2): MiBClient#1234 — gospodarz otwiera, odświeża i zamyka, znajomy dołącza po kodzie
    serverCodeOpen: ({ address, version } = {}) => authed(t => supa.rpc('server_code_open', { p_address: String(address || ''), p_version: String(version || '') }, t)),
    serverCodePing: () => authed(t => supa.rpc('server_code_ping', {}, t)),
    serverCodeClose: () => authed(t => supa.rpc('server_code_close', {}, t)),
    serverJoin: ({ code } = {}) => authed(t => supa.rpc('server_code_join', { p_code: Number(code) | 0 }, t)),
    pollVote: ({ id, option } = {}) => authed(t => supa.rpc('poll_vote', { p_poll: id, p_option: option }, t)),
    cardSave: ({ bio, server } = {}) => authed(t => supa.rpc('set_profile_card', { p_bio: String(bio || '').slice(0, 200), p_server: String(server || '').slice(0, 80) }, t)),
    // ===== Wiadomości do znajomych =====
    chat: ({ id, before }) => authed(t => supa.rpc('messages_with', { p_user: id, p_before: before || null }, t)),
    // reply: wiadomość, na którą to odpowiedź (od 1.2.0); hasła i tokenów czat nie wysyła (także z menu w grze)
    async chatSend({ id, body, reply }) {
      const b = String(body == null ? '' : body).trim();
      if (!b) return { error: 'message_empty' };
      if (b.length > 500) return { error: 'message_long' };
      if (P.secretLike(b)) return { error: 'secret_like' };
      return { result: await authed(t => supa.rpc('message_send', { p_to: id, p_body: b, ...(Number.isInteger(reply) ? { p_reply: reply } : {}) }, t)) };
    },
    // ===== 1.2.0: odwołanie od bana, wiadomości od administracji, komunikat do grających, wersja launchera =====
    appeal: ({ body }) => authed(t => supa.rpc('ban_appeal', { p_body: String(body || '').slice(0, 1000) }, t)).then(id => ({ id })),
    myAppeal: () => authed(t => supa.rpc('my_appeal', {}, t)),
    staffMessages: () => authed(t => supa.rpc('my_staff_messages', {}, t)),
    staffRead: ({ id }) => authed(t => supa.rpc('staff_message_read', { p_id: id }, t)).then(() => ({ ok: true })),
    broadcast: () => supa.rpc('live_broadcast', {}),
    launcherHello: ({ install, version, os }) => supa.rpc('launcher_hello', { p_install: install, p_version: version, p_os: os }).then(() => ({ ok: true })),
    // ===== 1.2.0: mody i launcher — oceny, popularne wśród graczy MiB, lista złych modów, minimalna wersja launchera =====
    // średnie i liczba graczy dla modów z listy; z profilem także własna ocena (bez profilu mine = null)
    modRatings: async ({ projects }) => {
      const p = (Array.isArray(projects) ? projects : []).filter(x => typeof x === 'string' && /^[\w.-]{1,64}$/.test(x)).slice(0, 40);
      if (!p.length) return [];
      const t = await token().catch(() => null);
      return supa.rpc('mod_ratings', { p_projects: p }, t || undefined);
    },
    rateMod: ({ project, stars }) => authed(t => supa.rpc('rate_mod', { p_project: project, p_stars: stars | 0 }, t)).then(() => ({ ok: true })),
    modInstalled: async ({ project, game }) => { if (!(await token().catch(() => null))) return { ok: false }; await authed(t => supa.rpc('mod_installed', { p_project: project, p_game: game || null }, t)); return { ok: true }; },
    popularMods: () => supa.rpc('popular_mods', { p_limit: 30 }),
    badMods: () => supa.select('bad_mods', 'select=id,mod_id,game,below,reason,created_at&order=created_at.desc&limit=500'),
    minVersion: async () => {
      const rows = await supa.select('app_config', 'select=value&key=eq.min_version');
      const v = Array.isArray(rows) && rows[0] ? rows[0].value : null;
      return { min: typeof v === 'string' && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v) ? v : null };
    },
    // ===== 1.2.0: reakcje, „pisze…”, aktywne sesje =====
    react: ({ id, emoji }) => authed(t => supa.rpc('message_react', { p_id: id, p_emoji: emoji || null }, t)).then(() => ({ ok: true })),
    typing: ({ id }) => authed(t => supa.rpc('typing_ping', { p_to: id }, t)).then(() => ({ ok: true })),
    isTyping: ({ id }) => authed(t => supa.rpc('is_typing', { p_user: id }, t)).then(v => ({ typing: !!v })),
    sessionHello: ({ label }) => authed(t => supa.rpc('session_hello', { p_label: String(label || '').slice(0, 60) }, t)).then(() => ({ ok: true })),
    sessions: () => authed(t => supa.rpc('my_sessions', {}, t)),
    endSession: ({ id }) => authed(t => supa.rpc('end_session', { p_id: id }, t)).then(() => ({ ok: true })),
    endOthers: () => authed(t => supa.rpc('end_other_sessions', {}, t)).then(n => ({ ended: Number(n) || 0 })),
    async chatRead({ id }) {
      await authed(t => supa.rpc('messages_read', { p_user: id }, t));
      return { ok: true };
    },
    chatUnread: () => authed(t => supa.rpc('messages_unread', {}, t)),
    // Obecność dla znajomych (co 2 minuty, przy starcie i końcu gry, przy zmianie serwera): launcher albo gra z wersją i serwerem
    async presence({ soft } = {}) {
      restore();
      if (soft && now() - lastPing < 60000) return { ok: true };
      if (!sess || !(await token())) return { ok: false };
      lastPing = now();
      const args = { p_playing: !!game, p_version: game ? game.version : null, p_server: game && shareServer ? server : null };
      // tryb niewidoczny od 0.20.0; stara baza zna tylko trzy argumenty
      await authed(t => supa.rpc('presence_ping', { ...args, p_hidden: !!hidden() }, t))
        .catch(e => (e.code === 'schema_outdated' ? authed(t => supa.rpc('presence_ping', args, t)) : Promise.reject(e)));
      return { ok: true };
    },
    async presenceLeave() {
      restore();
      if (!sess || !(await token())) return { ok: false };
      await authed(t => supa.rpc('presence_leave', {}, t));
      return { ok: true };
    },
    // Serwer z moda MiB (null = menu, świat jednoosobowy); share: ustawienie „pokazuj znajomym serwer”
    gameServer(s, share = true) {
      const next = typeof s === 'string' ? s : null;
      shareServer = share !== false;
      if (next === server) return;
      server = next;
      if (game) safe.presence();
    },
    gameStarted(version) { game = { version, start: now() }; server = null; safe.presence(); },
    async gameClosed() {
      if (!game) return;
      const g = game;
      game = null;
      server = null;
      safe.presence();
      restore();
      if (!sess || !sess.userId) return; // statystyki tylko z profilem
      const entry = { id: now() + '-' + ++seq, u: sess.userId, v: g.version, min: P.clampSessionMinutes(now() - g.start) };
      store.write(QUEUE, [...store.read(QUEUE, []), entry].slice(-QUEUE_MAX));
      try {
        if (!(await token())) return;
        await flushStats();
        if (store.read(QUEUE, []).some(e => e.id === entry.id)) await flushStats(); // trafiliśmy na kończące się wysyłanie
      } catch {}
    },
  };

  // Każda metoda dla interfejsu: wynik albo {error}
  const safe = {};
  for (const [k, fn] of Object.entries(api)) {
    // detail: komunikat serwera, żeby gracz mógł go przekazać przy nieznanym błędzie
    safe[k] = k.startsWith('game') ? fn : async (...a) => { try { return await fn(...a); } catch (e) { return { error: e.code || 'unknown', detail: String(e.message || '').slice(0, 200) }; } };
  }
  return safe;
}

const CHANNELS = { state: 'prof:state', signup: 'prof:signup', login: 'prof:login', logout: 'prof:logout',
  remove: 'prof:delete', createProfile: 'prof:createProfile', nickFree: 'prof:nickFree', announcements: 'prof:announcements', allCosmetics: 'prof:allCosmetics', admin: 'prof:admin', cosmetics: 'prof:cosmetics', redeem: 'prof:redeem', pullSettings: 'prof:pullSettings', pushSettings: 'prof:pushSettings',
  equip: 'prof:equip', modInfo: 'prof:modInfo', modRestore: 'prof:modRestore', modReplace: 'prof:modReplace', submitIdea: 'prof:submitIdea', myIdeas: 'prof:myIdeas',
  friends: 'prof:friends', friendRequest: 'prof:friendRequest', friendAnswer: 'prof:friendAnswer', friendRemove: 'prof:friendRemove',
  inviteFriend: 'prof:inviteFriend', invites: 'prof:invites', inviteDismiss: 'prof:inviteDismiss', nowPlaying: 'prof:nowPlaying',
  partyState: 'prof:partyState', partyInvite: 'prof:partyInvite', partyInvites: 'prof:partyInvites', partyAnswer: 'prof:partyAnswer',
  partyLeave: 'prof:partyLeave', partyKick: 'prof:partyKick', partyMessages: 'prof:partyMessages', partySend: 'prof:partySend',
  chat: 'prof:chat', chatSend: 'prof:chatSend', chatRead: 'prof:chatRead', chatUnread: 'prof:chatUnread',
  ideaUpdates: 'prof:ideaUpdates', ideasSeen: 'prof:ideasSeen', gifts: 'prof:gifts', claimGift: 'prof:claimGift',
  block: 'prof:block', unblock: 'prof:unblock', blocked: 'prof:blocked', report: 'prof:report', warnings: 'prof:warnings', warningsSeen: 'prof:warningsSeen',
  card: 'prof:card', cardSave: 'prof:cardSave', polls: 'prof:polls', pollVote: 'prof:pollVote', serverJoin: 'prof:serverJoin', ideasPublic: 'prof:ideasPublic', ideaVote: 'prof:ideaVote', wallet: 'prof:wallet', shopOpen: 'prof:shopOpen',
  shop: 'prof:shop', buy: 'prof:buy', buyOffer: 'prof:buyOffer', coinLog: 'prof:coinLog', daily: 'prof:daily',
  themes: 'prof:themes', themeGifts: 'prof:themeGifts', claimThemeGift: 'prof:claimThemeGift', advent: 'prof:advent', claimAdvent: 'prof:claimAdvent',
  pet: 'prof:pet', setPet: 'prof:setPet', catalog: 'prof:catalog', online: 'prof:online', setColor: 'prof:setColor', wish: 'prof:wish', friendWishlist: 'prof:friendWishlist', cosColors: 'prof:cosColors', appeal: 'prof:appeal', myAppeal: 'prof:myAppeal', staffMessages: 'prof:staffMessages', staffRead: 'prof:staffRead', react: 'prof:react', typing: 'prof:typing', isTyping: 'prof:isTyping', sessionHello: 'prof:sessionHello', sessions: 'prof:sessions', endSession: 'prof:endSession', endOthers: 'prof:endOthers',
  modRatings: 'prof:modRatings', rateMod: 'prof:rateMod', popularMods: 'prof:popularMods', badMods: 'prof:badMods', minVersion: 'prof:minVersion',
  outfits: 'prof:outfits', outfitSave: 'prof:outfitSave', outfitWear: 'prof:outfitWear', outfitDelete: 'prof:outfitDelete' };

function register(ipcMain, api) {
  for (const [k, ch] of Object.entries(CHANNELS)) ipcMain.handle(ch, (_, arg) => api[k](arg || {}));
}

// Mac (od 0.47.0): konta Microsoft i sesja profilu MiB szyfrowane kluczem z pliku (0600, w folderze launchera) zamiast pęku
// kluczy. Bez konta Apple Developer aplikacja ma podpis ad-hoc i po każdej aktualizacji macOS uznawał ją za obcą: przy starcie
// pytał o hasło do pęku kluczy, launcher stał do odpowiedzi, a po „Odmów” gracz był wylogowany (także z profilu MiB).
// Ten sam interfejs co safeStorage z Electrona; zapisy w starym formacie (z pęku kluczy) odrzuca bez pytania systemu.
function fileVault(file) {
  const fs = require('fs'), crypto = require('crypto'), MAGIC = Buffer.from('MIB1');
  let key = null;
  const k = () => {
    if (key) return key;
    try { const b = fs.readFileSync(file); if (b.length === 32) return (key = b); } catch {}
    key = crypto.randomBytes(32);
    fs.writeFileSync(file, key, { mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch {}
    return key;
  };
  return {
    isEncryptionAvailable: () => true,
    encryptString(s) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k(), iv);
      const d = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
      return Buffer.concat([MAGIC, iv, c.getAuthTag(), d]);
    },
    decryptString(b) {
      if (b.length < 32 || !b.subarray(0, 4).equals(MAGIC)) throw new Error('zapis w innym formacie');
      const c = crypto.createDecipheriv('aes-256-gcm', k(), b.subarray(4, 16));
      c.setAuthTag(b.subarray(16, 32));
      return Buffer.concat([c.update(b.subarray(32)), c.final()]).toString('utf8');
    },
  };
}

module.exports = { createProfile, register, fileVault };
