const { app, BrowserWindow, ipcMain, safeStorage, dialog, screen, clipboard, nativeImage, Notification, utilityProcess, session, shell } = require('electron');
// Podgląd motywu (od 0.47.3, panel admina): drugie okno launchera tylko do oglądania. Z niego przechodzą wyłącznie odczyty
// z PREVIEW_OK i przyciski okna; reszta (konto, gra, zapisy, profil MiB, motyw dla gry) dostaje null, więc podgląd niczego
// nie zmienia. Strażnik owija ipcMain przed rejestracją kanałów (też tych z profile-main.js).
const previews = new Set(), PREVIEW_OK = new Set(['ver', 'settings:get', 'sys:mem', 'versions', 'mib:versions', 'trending', 'skin', 'prof:themes', 'prof:catalog', 'prof:announcements', 'prof:online', 'win']);
for (const k of ['handle', 'on']) {
  const reg = ipcMain[k].bind(ipcMain);
  ipcMain[k] = (ch, fn) => reg(ch, (e, ...a) => (e && e.sender && previews.has(e.sender.id) && !PREVIEW_OK.has(ch) ? null : fn(e, ...a)));
}
const { spawn } = require('child_process'), crypto = require('crypto');
const path = require('path'), fs = require('fs');
const { Client } = require('minecraft-launcher-core');
const { autoUpdater } = require('electron-updater');
const { Auth } = require('msmc');
// Test zbudowanej aplikacji (test/e2e/dist.e2e.js): require procesu głównego, żeby podstawić atrapę logowania Microsoftu
if (process.env.MIB_TEST_HOOKS === '1') globalThis.__mibRequire = require;
const { createSupa } = require('./lib/supa');
const profileMain = require('./profile-main');
const { diagnoseCrash, crashMods, errReport, exitCode, exitInfo, EXIT_INFO, crashSummary, crashExcerpt } = require('./lib/crash');
const { buildActivity, createPresence } = require('./lib/discord');
const { versionLabel, pngInfo, validCapeSize, friendsStarted, newInvites, newMessages, freshKeys, friendNotice, cleanText, THEME_IDS, mcProfileAction, partyPlay, partyEntry, partyChatRows } = require('./lib/profile');
const mibmod = require('./lib/mibmod');
const serverList = require('./lib/servers');
const { createMibPresence, joinMojang, helloMessage } = require('./lib/presence');
const skinApi = require('./lib/skin');
let win, auth = null, launching = false;
const dir = () => app.getPath('userData');
const jf = f => path.join(dir(), f);
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(jf(f), 'utf8')); } catch { return d; } };
// konta i sesja profilu MiB (zaszyfrowane tokeny) tylko dla użytkownika systemu (Mac, Linux)
const PRIVATE = new Set(['accounts.json', 'mib-session.json']);
const wr = (f, v) => {
  fs.writeFileSync(jf(f), JSON.stringify(v, null, 2), PRIVATE.has(f) ? { mode: 0o600 } : undefined);
  if (PRIVATE.has(f) && process.platform !== 'win32') try { fs.chmodSync(jf(f), 0o600); } catch {}
};
const defaults = () => ({ sharedOptions: true, ram: 2048, java: '', width: 1280, height: 720, root: path.join(dir(), 'minecraft'), jvm: '', lang: 'pl', hideUpdates: false, pingHost: '', priority: true, discord: true, errorReports: true, mibMod: true, shareServer: true, perfMods: true, friendNotify: true, invisible: false, chatFilter: true });
const logBuf = []; let logCount = 0;
const san = s => String(s).replace(/(--accessToken\s+)\S+/gi, '$1[ukryte]').replace(/(--uuid\s+)\S+/gi, '$1[ukryte]').replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[token]').replace(/((?:access|refresh)[_-]?token|bearer)(["'=:\s]+)[\w.\-~+\/]{20,}/gi, '$1$2[ukryte]');
// Profil MiB (Supabase). Klucz publiczny — bezpieczny w launcherze; uprawnienia pilnuje baza.
const SUPA_URL = process.env.MIB_SUPA_URL || 'https://pijyremkmhmnyvjusrhu.supabase.co', SUPA_KEY = 'sb_publishable_-Gfr_STF_qinPsxzdYFaDg_eXg4j1Al';
// Zapis kont i sesji profilu MiB: Windows DPAPI i keyring Linuksa przez safeStorage, Mac klucz z pliku (fileVault)
const vault = process.platform === 'darwin' ? profileMain.fileVault(path.join(dir(), 'mib-key')) : safeStorage;
const prof = profileMain.createProfile({
  supa: createSupa({ url: SUPA_URL, key: SUPA_KEY, fetch: (...a) => fetch(...a) }),
  store: { read: rd, write: wr, remove: f => { try { fs.unlinkSync(jf(f)); } catch {} } },
  safeStorage: vault, randomBytes: crypto.randomBytes,
  // tryb niewidoczny: znajomi widzą offline
  hidden: () => ({ ...defaults(), ...rd('settings.json', {}) }).invisible === true,
  // sklep MiB Coins: tylko link https z bazy (sprawdza profile-main)
  openExternal: url => shell.openExternal(url),
  // panel admina (od 0.35.0): aktywne konto Minecraft zgłoszone w sesji Mojanga (token tylko do Mojanga), baza sprawdza je w admin_unlock
  mcProof: async () => {
    if (!auth) return null;
    const mc = auth.mclc(), serverId = crypto.randomBytes(16).toString('hex');
    await joinMojang({ fetch: (...a) => fetch(...a), mc, serverId });
    return { name: mc.name, serverId };
  },
  // Kopia modów: dostęp do plików instancji (funkcje niżej w pliku, wołane dopiero po starcie)
  mods: {
    scan: gv => modScan(gv),
    root: () => rootDir(),
    async identify(hashes) {
      const r = await fetch('https://api.modrinth.com/v2/version_files', { method: 'POST', headers: { 'Content-Type': 'application/json', ...UA.headers }, body: JSON.stringify({ hashes, algorithm: 'sha1' }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('modrinth ' + r.status); // np. 429: nie zapisujemy pustej kopii
      return r.json();
    },
    loader: gv => instGet(gv).loader || null,
    setLoader: (gv, loader) => instSet(gv, { loader }),
    exists: (gv, f) => fs.existsSync(path.join(modsDir(gv), f)) || fs.existsSync(path.join(modsDir(gv), f + '.disabled')),
    async download(gv, id, on) {
      const v = await mr('/version/' + encodeURIComponent(id)), done = []; done.gv = gv; done.loader = instGet(gv).loader;
      await getFile(v, modsDir(gv), done);
      if (!on && done[0]) fs.renameSync(path.join(modsDir(gv), done[0]), path.join(modsDir(gv), done[0] + '.disabled'));
      return done[0];
    },
  },
});
function modScan(gv) { try { return fs.readdirSync(modsDir(gv)).filter(f => /\.jar(\.disabled)?$/.test(f) && !mibmod.isMibFile(f)).map(f => ({ file: f, on: !f.endsWith('.disabled'), sha1: crypto.createHash('sha1').update(fs.readFileSync(path.join(modsDir(gv), f))).digest('hex') })); } catch { return []; } }
// Kilka zmian pod rząd (np. „Aktualizuj wszystkie”) zapisuje kopię raz, 1,5 s po ostatniej
const modTimers = {};
const modsChanged = gv => { clearTimeout(modTimers[gv]); modTimers[gv] = setTimeout(() => prof.modsChanged(gv).catch(() => {}), 1500); };
profileMain.register(ipcMain, prof);
// Znajomi widzą, czy grasz (wersja, serwer) albo masz otwarty launcher: obecność co 2 minuty, przy wyjściu od razu offline
setInterval(() => prof.presence(), 120000);
setTimeout(() => prof.presence(), 3000);
let leaving = false;
app.on('before-quit', e => {
  if (leaving) return;
  leaving = true; e.preventDefault();
  Promise.race([prof.presenceLeave(), new Promise(r => setTimeout(r, 1500))]).finally(() => app.quit());
});
// Znajomi: powiadomienie Windows (i w grze z modem MiB), gdy znajomy zaczyna grać albo zaprasza do gry; co 30 s
let friendsPrev = null, invitesSeen = null;
const shown = new Set(); // powiadomienia trzymane do kliknięcia (bez tego Windows gubi kliknięcie)
function friendPopup(n) {
  const s = { ...defaults(), ...rd('settings.json', {}) };
  // tryb streamera (od 1.2.0): bez treści wiadomości i adresów serwerów w powiadomieniach i okienkach w grze
  if (s.streamer) n = require('./lib/profile').streamerNotice(n, s.lang);
  const t = friendNotice(n, s.lang);
  // w grze święto pokazuje się jak prezent („Prezent od MiB!”, tekst: co czeka w launcherze)
  const inGame = n.type === 'holiday' ? { type: 'gift', nick: 'MiB', text: t.title + ': ' + (n.kind === 'advent' ? n.day + (s.lang === 'en' ? ' December' : ' grudnia') : n.name) }
    // party w grze: okienko „Party” z gotowym tekstem (w grze nie ma przycisku Dołącz — jest w launcherze)
    : n.type.startsWith('party_') ? { type: 'party', nick: n.nick, text: n.type === 'party_msg' ? n.nick + ': ' + n.text : t.body.replace(/ — (Dołącz|Join)$/, '.') } : n;
  if (bridge && n.type !== 'idea') { try { bridge.notice(inGame); } catch {} }
  // ważna aktualność przy otwartym launcherze: wystarczy okno w launcherze
  // przy otwartym launcherze wiadomość, prezent i odpowiedź pokazuje samo okno (dymek, okno prezentu, licznik);
  // wiadomość w grze z modem: okienko w grze
  const focused = win && !win.isDestroyed() && win.isFocused();
  if (((n.type === 'message' || n.type === 'party_msg') && bridge) || (focused && ['message', 'gift', 'idea', 'news', 'holiday', 'party_msg', 'party_play', 'party_invite'].includes(n.type))) return;
  try {
    if (!Notification.isSupported()) return;
    const x = new Notification({ title: 'MiB Client — ' + t.title, body: t.body, icon: path.join(__dirname, 'icon.png') });
    shown.add(x);
    x.on('click', () => { shown.delete(x); if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (n.type === 'message') send('chat:open', n.from); else if (n.type === 'gift') send('gifts:open'); else if (n.type === 'idea') send('ideas:open'); else if (n.type === 'news') send('news:popup', n.ann); else if (n.type === 'holiday') send('holiday:open', n.kind); else if (n.type === 'party_play') send('party:join', { version: n.version, server: n.server }); else if (n.type === 'party_msg') send('party:open'); else send('friends:open'); } });
    x.on('close', () => shown.delete(x));
    x.show();
  } catch {}
}
async function watchFriends() {
  if (({ ...defaults(), ...rd('settings.json', {}) }).friendNotify === false) { friendsPrev = null; invitesSeen = null; return; }
  const l = await prof.friends();
  if (!Array.isArray(l)) { friendsPrev = null; invitesSeen = null; return; } // bez profilu albo bez sieci: od nowa, bez zaległych powiadomień
  const f = friendsStarted(friendsPrev, l), first = !invitesSeen;
  friendsPrev = f.map;
  for (const x of f.started) friendPopup({ type: 'started', nick: x.nick, version: x.version, server: x.server });
  const inv = await prof.invites();
  if (!Array.isArray(inv)) return;
  const r = newInvites(invitesSeen, inv);
  invitesSeen = r.seen;
  // zaproszenia sprzed uruchomienia launchera (do 10 min) też się pokazują: są po to, żeby dołączyć
  for (const i of r.fresh) friendPopup({ type: 'invite', nick: i.nick, version: i.version, server: i.server });
  if (r.fresh.length || f.started.length || first) send('friends:changed');
}
setInterval(() => watchFriends().catch(() => {}), 30000);
setTimeout(() => watchFriends().catch(() => {}), 8000);
// Filtr wulgaryzmów (ustawienie chatFilter, domyślnie włączone): wiadomości od innych w powiadomieniach i w menu gry
const clean = t => (({ ...defaults(), ...rd('settings.json', {}) }).chatFilter === false ? t : cleanText(t));
// Wiadomości od znajomych: co 10 s licznik nieprzeczytanych (launcher i menu w grze), powiadomienie o nowych
let msgSeen = null, unreadKey = '', unreadRows = [];
async function watchMessages() {
  const l = await prof.chatUnread();
  if (!Array.isArray(l)) { msgSeen = null; if (unreadKey) { unreadKey = ''; unreadRows = []; send('chat:unread', []); } return; }
  unreadRows = l;
  const key = l.map(u => u.from_id + ':' + u.last_id).join(',');
  if (key !== unreadKey) { unreadKey = key; send('chat:unread', l); if (bridge) bridge.friendsChanged(); }
  const r = newMessages(msgSeen, l);
  msgSeen = r.seen;
  if (!r.fresh.length) return;
  send('chat:new', r.fresh);
  if (({ ...defaults(), ...rd('settings.json', {}) }).friendNotify === false) return;
  for (const u of r.fresh) friendPopup({ type: 'message', nick: u.nick, text: clean(u.last_body), from: u.from_id });
}
setInterval(() => watchMessages().catch(() => {}), 10000);
setTimeout(() => watchMessages().catch(() => {}), 6000);
ipcMain.handle('chat:check', () => watchMessages().catch(() => {}));
// Miniatury kosmetyków dla menu gry (0.40.0): okno launchera rysuje PNG (te same co w Kosmetykach), tu zapis do mib/thumbs;
// stara miniatura tego samego kosmetyku (inna tekstura) znika
let thumbDir = null;
const thumbAsked = new Set();
ipcMain.handle('thumbs:save', (_, { name, data } = {}) => {
  if (!thumbDir || typeof name !== 'string' || !mibmod.THUMB_RE.test(name) || typeof data !== 'string' || !data.startsWith('data:image/png;base64,')) return false;
  const b = Buffer.from(data.slice(22), 'base64');
  if (b.length > 256 * 1024) return false;
  try {
    fs.mkdirSync(thumbDir, { recursive: true });
    const id = name.replace(/-[0-9a-f]{8}\.png$/, '');
    for (const f of fs.readdirSync(thumbDir)) if (f !== name && f.replace(/-[0-9a-f]{8}\.png$/, '') === id) fs.unlinkSync(path.join(thumbDir, f));
    fs.writeFileSync(path.join(thumbDir, name), b);
    return true;
  } catch { return false; }
});
ipcMain.handle('thumbs:done', () => { if (bridge) bridge.refreshCosmetics().catch(() => {}); });
// Party (0.38.0): co 15 s zaproszenia, „Lider gra na X — Dołącz” (gdy lider zmieni serwer albo wersję) i nowe wiadomości
// czatu party; launcher dostaje stan (party:changed), menu gry wpis „Party” na liście znajomych, nicki członków ikonkę party
let partyNow = null, partyInvSeen = null, partyPlayKey = null, partyMsgSeen = null, partyUnread = 0, partyChatOpen = false;
const partyNames = () => new Set(((partyNow && partyNow.members) || []).filter(m => m.id !== partyNow.me && m.mc_name).map(m => m.mc_name.toLowerCase()));
async function watchParty() {
  const [s, inv] = await Promise.all([prof.partyState(), prof.partyInvites()]);
  if ((s && s.error) || !Array.isArray(inv)) { // bez profilu albo bez sieci: od nowa
    if (partyNow) { partyNow = null; send('party:changed', null); if (bridge) bridge.friendsChanged(); }
    partyInvSeen = null; partyPlayKey = null; partyMsgSeen = null; partyUnread = 0;
    return;
  }
  const before = JSON.stringify(partyNow), notify = ({ ...defaults(), ...rd('settings.json', {}) }).friendNotify !== false;
  partyNow = s || null;
  const r = freshKeys(partyInvSeen, inv, x => x.party_id + '@' + x.created_at), first = !partyInvSeen;
  partyInvSeen = r.seen;
  if (notify) for (const i of first ? inv : r.fresh) { friendPopup({ type: 'party_invite', nick: i.from_nick }); send('party:invite', { nick: i.from_nick }); }
  const play = partyPlay(partyNow);
  if (play && play.key !== partyPlayKey && notify) { friendPopup({ type: 'party_play', nick: play.nick, server: play.server, version: play.version }); send('party:play', play); }
  partyPlayKey = play ? play.key : null;
  // czat party: nowe wiadomości od innych (pierwsze odpytanie tylko zapamiętuje, gdzie jesteśmy)
  const last = partyNow ? Number(partyNow.last_message) || 0 : 0;
  if (!partyNow) { partyMsgSeen = null; partyUnread = 0; }
  else if (partyMsgSeen === null) partyMsgSeen = last;
  else if (last > partyMsgSeen) {
    const rows = await prof.partyMessages({ after: partyMsgSeen });
    if (Array.isArray(rows)) {
      partyMsgSeen = last;
      const theirs = rows.filter(m => !m.mine);
      send('party:messages', rows.map(m => (m.mine ? m : { ...m, body: clean(m.body) })));
      if (!partyChatOpen) partyUnread += theirs.length;
      if (notify && !partyChatOpen) for (const m of theirs.slice(-3)) friendPopup({ type: 'party_msg', nick: m.nick || '?', text: clean(m.body) });
    }
  }
  if (JSON.stringify(partyNow) !== before || r.fresh.length) { send('party:changed', partyNow); if (bridge) bridge.friendsChanged(); }
}
setInterval(() => watchParty().catch(() => {}), 15000);
setTimeout(() => watchParty().catch(() => {}), 9000);
ipcMain.handle('party:check', () => watchParty().catch(() => {}));
// otwarty czat party w launcherze: bez licznika i powiadomień o nowych wiadomościach
ipcMain.handle('party:chatOpen', (_, open) => { partyChatOpen = !!open; if (open) partyUnread = 0; });
// Prezenty od MiB i odpowiedzi na pomysły: co minutę; nowe = powiadomienie (Windows, w grze), launcher pokazuje okno prezentu
let giftsSeen = null;
async function watchGifts() {
  const g = await prof.gifts();
  if (Array.isArray(g)) {
    const r = freshKeys(giftsSeen, g, x => String(x.id));
    giftsSeen = r.seen;
    send('gifts:changed', g.length);
    for (const x of r.fresh) friendPopup({ type: 'gift', nick: x.from_nick || 'MiB', text: x.name });
  } else giftsSeen = null;
  // zmiany w pomysłach: pokazane zapamiętuje mib-state.json (ideaPops), więc odpowiedź admina, gdy launcher był zamknięty,
  // też wyskakuje — od 0.38.0 jako okno w launcherze (idea:reply), poza tym powiadomienie Windows w tle
  const u = await prof.ideaUpdates();
  if (Array.isArray(u)) {
    const key = x => x.id + '@' + x.updated_at, state = rd('mib-state.json', {}) || {}, popped = new Set(state.ideaPops || []);
    const fresh = u.filter(x => !popped.has(key(x)));
    send('ideas:changed', u.length);
    if (fresh.length) {
      wr('mib-state.json', { ...(rd('mib-state.json', {}) || {}), ideaPops: [...popped, ...fresh.map(key)].slice(-300) });
      for (const x of fresh) {
        if (x.reply) send('idea:reply', { id: x.id, body: x.body, reply: x.reply, status: x.status });
        friendPopup({ type: 'idea', nick: 'MiB', status: x.status, text: x.reply });
      }
    }
  }
  if (g && !g.error && bridge) bridge.refreshCosmetics().catch(() => {}); // prezenty do odebrania także w menu gry
  // ostrzeżenie od admina: okno w launcherze (gracz potwierdza, że je przeczytał)
  const w = await prof.warnings();
  if (Array.isArray(w) && w.length) send('warnings:new', w);
  await watchNews();
  await watchHoliday().catch(() => {});
}
// Święta (od 0.25.0): nagroda świąteczna i dzisiejsze okienko kalendarza adwentowego — powiadomienie raz o każdej
// (obejrzane w mib-state.json); karty z nimi są na stronie głównej launchera
async function watchHoliday() {
  const [g, a] = await Promise.all([prof.themeGifts(), prof.advent()]);
  const items = [];
  if (Array.isArray(g)) for (const x of g) items.push({ key: 'g:' + x.id + ':' + (x.until || ''), kind: 'gift', name: x.name });
  const today = a && a.open && Array.isArray(a.days) ? a.days.find(d => d.day === a.today) : null;
  if (today && !today.opened) items.push({ key: 'a:' + a.year + ':' + a.today, kind: 'advent', day: a.today });
  const st = rd('mib-state.json', {}), seen = new Set(Array.isArray(st.holidaySeen) ? st.holidaySeen : []);
  const fresh = items.filter(x => !seen.has(x.key));
  if (!fresh.length) return;
  for (const x of fresh) seen.add(x.key);
  wr('mib-state.json', { ...rd('mib-state.json', {}), holidaySeen: [...seen].slice(-60) });
  send('holiday:changed');
  for (const x of fresh) friendPopup({ type: 'holiday', nick: 'MiB', kind: x.kind, name: x.name, day: x.day });
}
// Ważna aktualność (okno): każda raz, z ostatnich 7 dni; obejrzane w mib-state.json (osobno od ustawień, które zapisuje okno)
// Wiadomości od administracji (od 1.2.0) co minutę: okno w launcherze i okienko w grze; komunikat do grających: każdy
// z włączonym launcherem (także bez profilu) dostaje go raz
let staffSeen = new Set(), bcastSeen = 0;
async function watchStaff() {
  const l = await prof.staffMessages();
  if (Array.isArray(l)) {
    const fresh = l.filter(m => !staffSeen.has(m.id));
    for (const m of fresh) { staffSeen.add(m.id); friendPopup({ type: 'news', nick: 'MiB', text: m.title, ann: { title: m.title, body: m.body } }); }
    if (fresh.length) send('staff:msg', l);
  }
  const b = await prof.broadcast().catch(() => null);
  if (b && b.id && b.id !== bcastSeen) { bcastSeen = b.id; send('broadcast', b); if (bridge) { try { bridge.notice({ type: 'news', nick: 'MiB', text: b.body }); } catch {} } }
}
setInterval(() => watchStaff().catch(() => {}), 60000);
setTimeout(() => watchStaff().catch(() => {}), 9000);
// wersja launchera i system do statystyk admina (od 1.2.0): losowy numer instalacji jak przy raportach błędów, raz na uruchomienie
setTimeout(() => { try { const s = settingsNow(); if (s.errorReports !== false) Promise.resolve(prof.launcherHello({ install: errInstall(), version: app.getVersion(), os: process.platform })).catch(() => {}); } catch {} }, 12000);
// Minimalna wersja launchera (od 1.2.0, app_config 'min_version' w bazie MiB — wymuszenie aktualizacji przy krytycznym błędzie):
// starszy launcher nie uruchamia gry i pokazuje okno aktualizacji bez „Później”. Przy starcie i co 30 minut; bez sieci nic nie blokuje.
let minVer = null;
const minInfo = () => (minVer ? { min: minVer, current: app.getVersion() } : null);
async function checkMin() {
  const r = await Promise.resolve(prof.minVersion()).catch(() => null);
  if (!r || r.error) return;
  const old = r.min && mibmod.cmpVersion(app.getVersion(), r.min) < 0 ? r.min : null;
  if (old === minVer) return;
  minVer = old;
  send('upd:required', minInfo());
  if (minVer) checkUpdate(false).catch(() => {});
}
setTimeout(() => checkMin().catch(() => {}), 4000);
setTimeout(() => badRules(0).catch(() => {}), 15000);
setInterval(() => checkMin().catch(() => {}), 30 * 60000);
ipcMain.handle('upd:required', async () => { await checkMin().catch(() => {}); return minInfo(); });
ipcMain.handle('upd:page', () => { shell.openExternal('https://github.com/ban19910k3-sketch/mib-client/releases/latest').catch(() => {}); return true; });
// Zdalna lista złych modów (od 1.2.0, public.bad_mods): świeża przed każdym GRAJ (najwyżej 4 s), w Zainstalowanych i MiB Hub
// sprzed najwyżej 10 minut; bez sieci ostatnia zapisana w bad-mods.json. Pasujące mody gracza są wyłączane z powodem
// (lib/modtools.js disableBad), a instalacja pomija złe wersje (mibmod.setBadRules).
let badCache = null, badAt = 0;
async function badRules(maxAge = 0) {
  if (badCache && Date.now() - badAt < maxAge) return badCache;
  const r = await Promise.race([Promise.resolve(prof.badMods()).catch(() => null), new Promise(ok => setTimeout(() => ok(null), 4000))]);
  badAt = Date.now();
  if (Array.isArray(r)) { badCache = modtools.cleanRules(r); try { wr('bad-mods.json', badCache); } catch {} }
  else if (!badCache) badCache = modtools.cleanRules(rd('bad-mods.json', []));
  mibmod.setBadRules(badCache); // instalacja modów (MiB Hub, biblioteki, mody MiB) pomija złe wersje
  return badCache;
}
async function watchNews() {
  const l = await prof.announcements();
  if (!Array.isArray(l)) return;
  const st = rd('mib-state.json', {}), seen = new Set(Array.isArray(st.newsSeen) ? st.newsSeen : []);
  const fresh = l.filter(a => a.popup && !seen.has(a.id) && Date.now() - new Date(a.created_at).getTime() < 7 * 86400000);
  if (!fresh.length) return;
  for (const a of fresh) seen.add(a.id);
  wr('mib-state.json', { ...rd('mib-state.json', {}), newsSeen: [...seen].slice(-100) });
  for (const a of fresh) { send('news:popup', a); friendPopup({ type: 'news', nick: 'MiB', text: a.title, ann: a }); }
}
ipcMain.handle('news:check', () => watchNews().catch(() => {}));
// Okno „Co nowego” raz po aktualizacji (nie po pierwszej instalacji): notatki tej wersji z build/release-notes.md
ipcMain.handle('whatsnew', () => {
  const v = app.getVersion(), st = rd('mib-state.json', null), fresh = !fs.existsSync(jf('settings.json'));
  if (st && st.lastVersion === v) return null;
  wr('mib-state.json', { ...(st || {}), lastVersion: v });
  if (fresh && !(st && st.lastVersion)) return null;
  let md = ''; try { md = fs.readFileSync(path.join(__dirname, 'build', 'release-notes.md'), 'utf8'); } catch { return null; }
  if (md.split(/\r?\n/)[0].trim() !== '<!-- ' + v + ' -->') return null;
  return { version: v, notes: md };
});
setInterval(() => watchGifts().catch(() => {}), 60000);
setTimeout(() => watchGifts().catch(() => {}), 7000);
// Gracze MiB w grze: logo MiB przed nickiem i peleryny innych graczy MiB (lib/presence.js)
const mibPresence = createMibPresence({ fetch: (...a) => fetch(...a), api: prof, randomBytes: crypto.randomBytes });
// game = wyjście gry (dla konsoli dzielone na linie), bez tego wpis launchera
const send = (c, d, game) => {
  if (c === 'log') { if (game) conLog.game(d); else conLog.launcher(d); d = san(d); logBuf.push(d); logCount++; if (logBuf.length > 500) logBuf.shift(); return; }
  if (c === 'progress') conSet({ pct: +d || 0 });
  else if (c === 'started') conSet({ phase: 'run', since: Date.now(), ended: 0, pct: 0 });
  else if (c === 'closed') conSet({ phase: d === 0 ? 'closed' : 'crash', ended: Date.now(), pct: 0 });
  if (win && !win.isDestroyed()) win.webContents.send(c, d);
};

// ===== Konsola w osobnym oknie (od 1.4.0, console.html): RAM, czas gry, procesor, wersja i stan u góry, pod nimi całe logi =====
let conWin = null, conState = { phase: 'idle' }, conStat = null, conWatch = null, conQueue = [], conTimer = null;
const conSend = (c, d) => { if (conWin && !conWin.isDestroyed()) conWin.webContents.send(c, d); };
// linie wysyłane paczkami, bo przy starcie gra potrafi wypisać ich setki naraz; urwana linia gry czeka najwyżej tyle samo
const conLog = require('./lib/console').createLog({ clean: san, onLines: l => { if (conWin) conQueue.push(...l); conKick(); } });
function conKick() { if (conTimer) return; conTimer = setTimeout(() => { conTimer = null; conLog.flush(); if (conQueue.length) conSend('con:lines', conQueue); conQueue = []; }, 250); }
function conSet(o) { conState = { ...conState, ...o }; conSend('con:state', conState); conStats(); }
/** RAM i procesor gry tylko, gdy gra działa, a okno konsoli jest widoczne. */
function conStats() {
  const want = conState.phase === 'run' && gamePid && conWin && !conWin.isDestroyed() && !conWin.isMinimized();
  if (!want) { if (conWatch) { conWatch(); conWatch = null; } conStat = null; return; }
  if (!conWatch) conWatch = require('./lib/procstat').watch(gamePid, s => { conStat = s; conSend('con:stat', s); });
}
// auto = otwarta sama przy GRAJ: nie zabiera klawiatury, a już otwarta zostaje tam, gdzie jest
function conOpen(auto) {
  if (conWin && !conWin.isDestroyed()) { if (!auto) { if (conWin.isMinimized()) conWin.restore(); conWin.show(); conWin.focus(); } return true; }
  const b = (rd('mib-state.json', {}) || {}).console, ok = b && [b.x, b.y, b.width, b.height].every(Number.isInteger)
    && screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 60);
  const w = conWin = new BrowserWindow({ width: 980, height: 640, ...(ok ? b : {}), minWidth: 640, minHeight: 400, show: false, frame: false, backgroundColor: '#07020c', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') } });
  w.setMenu(null); w.loadFile('console.html');
  w.once('ready-to-show', () => { if (w.isDestroyed()) return; if (auto) w.showInactive(); else w.show(); conStats(); });
  for (const e of ['minimize', 'restore', 'show']) w.on(e, conStats);
  w.on('close', () => { try { wr('mib-state.json', { ...(rd('mib-state.json', {}) || {}), console: w.getNormalBounds() }); } catch {} });
  w.on('closed', () => { if (conWin === w) { conWin = null; conQueue = []; } conStats(); });
  return true;
}
ipcMain.handle('con:open', (_, o) => conOpen(!!(o && o.auto)));
ipcMain.handle('con:say', (_, t) => { if (typeof t === 'string' && t) send('log', t.slice(0, 2000)); return true; });
ipcMain.handle('con:init', e => (conWin && e.sender === conWin.webContents ? { lines: conLog.lines, state: conState, stat: conStat } : null));
ipcMain.handle('con:copy', (_, { kind, q } = {}) => {
  const t = require('./lib/console').asText(conLog.lines, ['w', 'e'].includes(kind) ? kind : 'all', typeof q === 'string' ? q.slice(0, 200) : '');
  if (!t) return false;
  clipboard.writeText(t); return true;
});
ipcMain.handle('con:folder', async () => {
  const p = home.folderOf('logs', { root: settingsNow().root, version: conState.version || lastVersion });
  return p && fs.existsSync(p) ? !(await shell.openPath(p)) : false;
});
if (process.env.MIB_TEST_HOOKS === '1') globalThis.__mibConsole = { send, set: conSet, state: () => conState };

// ===== Status na Discordzie =====
// Numer aplikacji z https://discord.com/developers/applications (pusty = status wyłączony)
const DISCORD_CLIENT_ID = '1569052201366716527';
const presence = createPresence({ clientId: DISCORD_CLIENT_ID });
const launcherSince = Date.now();
function setPresence(game) {
  try {
    if (({ ...defaults(), ...rd('settings.json', {}) }).discord === false) return presence.off();
    presence.set(buildActivity(game ? { playing: true, version: game.version, since: game.since } : { playing: false, since: launcherSince }));
  } catch {} // status na Discordzie nigdy nie może zepsuć uruchamiania gry
}
ipcMain.handle('discord:enabled', () => presence.enabled);
app.on('before-quit', () => presence.stop());
// konto „nie zapamiętuj mnie”: przy zamknięciu launchera profil MiB wylogowany także na serwerze (najwyżej 3 s czekania)
let tempQuit = false;
app.on('before-quit', e => {
  if (!tempAcc || tempQuit) return;
  e.preventDefault(); tempQuit = true; tempAcc = null; auth = null;
  Promise.race([prof.logout().catch(() => {}), new Promise(r => setTimeout(r, 3000))])
    .then(() => session.fromPartition(MS_TEMP).clearStorageData().catch(() => {}))
    .finally(() => app.quit());
});

app.whenReady().then(() => {
  // Linux bez keyringa (od 0.47.0; np. bez GNOME/KDE): bez tego launcher nie pamiętał konta ani profilu MiB i po każdym
  // uruchomieniu gracz był wylogowany. Wtedy szyfrowanie Chromium bez systemowego hasła, a pliki z tokenami tylko dla
  // właściciela (wr niżej), tak jak inne launchery Minecrafta na Linuksie
  try { if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') safeStorage.setUsePlainTextEncryption(true); } catch {}
  setPresence(null);
  win = new BrowserWindow({ width: 1100, height: 680, minWidth: 900, minHeight: 600, frame: false, backgroundColor: '#050007', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') } });
  win.setMenu(null); win.loadFile('index.html');
  // zamknięty launcher zamyka też okna podglądu motywu i konsolę
  win.on('closed', () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && (previews.has(w.webContents.id) || w === conWin)) w.close(); });
  win.webContents.once('did-finish-load', () => setTimeout(() => checkUpdate(false), 4000));
  // bezpieczny start przerwany (launcher zamknięty w trakcie gry): odłożone mody gracza wracają przy następnym starcie
  setTimeout(() => { try { for (const v of fs.readdirSync(path.join(rootDir(), 'instances'))) mibmod.safeBack(modsDir(v)); } catch {} }, 1500);
});
app.on('window-all-closed', () => app.quit());

// przyciski okna działają na oknie, z którego przyszły (główne albo podgląd motywu)
ipcMain.on('win', (e, a) => { const w = BrowserWindow.fromWebContents(e.sender) || win; if (!w || w.isDestroyed()) return; a === 'min' ? w.minimize() : a === 'max' ? (w.isMaximized() ? w.unmaximize() : w.maximize()) : w.close(); });
// Podgląd motywu z panelu admina (zakładka Motywy): drugie okno launchera w danym święcie ('none' = bez święta), z osobną
// pamięcią (partycja w pamięci, bez dysku) — zaczyna od wyglądu MiB i nie rusza ustawień ani konta gracza
ipcMain.handle('theme:preview', (e, id) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents || (id !== 'none' && !THEME_IDS.includes(id))) return false;
  const [w0, h0] = win.getSize();
  const p = new BrowserWindow({ width: w0, height: h0, minWidth: 900, minHeight: 600, frame: false, backgroundColor: '#050007', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js'), partition: 'mib-podglad' } });
  const wid = p.webContents.id;
  previews.add(wid);
  p.on('closed', () => previews.delete(wid));
  p.setMenu(null); p.loadFile('index.html', { query: { mibtheme: id } });
  return true;
});
ipcMain.handle('settings:get', () => ({ ...defaults(), ...rd('settings.json', {}) }));
// Motyw świąteczny z launchera (themes.js) dla moda MiB: -Dmib.theme=<id>, „none” = bez motywu (wyłączone albo poza świętami)
let theme = '';
ipcMain.handle('theme:set', (_, id) => { theme = THEME_IDS.includes(id) ? id : ''; });
// Motyw launchera (od 0.36.0, Ustawienia → Wygląd) dla menu w grze: -Dmib.colors z 13 kolorami (styleGame w lib/profile.js), tylko poza świętami
let styleColors = '';
ipcMain.handle('style:set', (_, o) => {
  const { colors: c } = o || {};
  styleColors = /^[0-9a-f]{6}(,[0-9a-f]{6}){12}$/.test(String(c || '')) ? c : '';
});
ipcMain.handle('settings:set', (_, s) => {
  const was = ({ ...defaults(), ...rd('settings.json', {}) }).invisible === true;
  wr('settings.json', s); setPresence(gameInfo);
  if (!!(s && s.invisible) !== was) prof.presence(); // tryb niewidoczny od razu, nie za 2 minuty
  return true;
});
ipcMain.handle('pickdir', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });

ipcMain.handle('versions', async () => {
  const m = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json();
  // od 1.1.0 do wyboru tylko wersje od 1.8.9 (starsze bez modów PvP i bez moda MiB)
  return m.versions.filter(v => v.type === 'release' && mibmod.cmpVersion(v.id, MIN_GAME) >= 0).map(v => v.id);
});
const MIN_GAME = '1.8.9';
// Wersje gry z modem MiB (lib/mibmod.js MIB_VERSIONS: Fabric i od 1.1.0 Forge 1.8.9): pozostałe lista wersji oznacza „bez moda MiB”
ipcMain.handle('mib:versions', () => mibmod.MIB_VERSIONS);

// Logowanie przez oficjalny mechanizm Microsoft (okno logowania Microsoftu, bez własnego formularza haseł)
const accLoad = () => rd('accounts.json', { active: null, list: [] });
const accSave = a => wr('accounts.json', a);
// „Nie zapamiętuj mnie na tym komputerze” (od 0.35.0, okno logowania przy starcie): konto tylko w pamięci (tempAcc, bez
// accounts.json), okno logowania Microsoftu w sesji bez zapisu na dysk, profil MiB bez pliku sesji; po zamknięciu launchera
// profil MiB jest wylogowywany także na serwerze (before-quit niżej)
const MS_TEMP = 'mslogin-temp';
let tempAcc = null;
// Token konta Microsoft zaszyfrowany (Windows DPAPI, keyring na Linuksie, na Macu klucz z pliku — vault) albo null
function seal(s) {
  try { return vault.isEncryptionAvailable() ? vault.encryptString(s).toString('base64') : null; }
  catch (e) { send('log', 'Konto nie zostało zapamiętane (systemowy schowek haseł): ' + e.message); return null; }
}
// Konto Microsoft bez kupionego Minecrafta (od 1.1.0): msmc zgłasza brak profilu gry — czytelny komunikat zamiast błędu msmc
async function mcOf(xbox) {
  try { return await xbox.getMinecraft(); } catch (e) {
    if (e && e.ts === 'error.auth.minecraft.profile') throw Object.assign(new Error('To konto Microsoft nie ma kupionego Minecrafta.'), { code: 'no_game' });
    throw e;
  }
}
// „Kup Minecraft” w oknie logowania: oficjalna strona Minecrafta
ipcMain.handle('buy:minecraft', () => { shell.openExternal('https://www.minecraft.net/store/minecraft-java-bedrock-edition-pc'); return true; });
async function profile(xbox, o = {}) {
  const mc = await mcOf(xbox);
  auth = mc; const p = mc.profile || {}, id = String(p.id || p.name || 'unknown'), name = p.name || 'Gracz';
  // profil MiB od razu po zalogowaniu (od 0.47.0 przed zapisem konta: błąd systemowego schowka haseł — na Macu pęk kluczy,
  // na Linuksie brak keyringa — nie zatrzymuje zakładania profilu)
  prof.setRemember({ on: !o.temp });
  setTimeout(() => mibFromMinecraft(), 0);
  const a = accLoad();
  if (o.temp) {
    tempAcc = { id, name, t: xbox.save() };
    // to konto mogło być wcześniej zapamiętane: na tym komputerze już go nie ma
    a.list = a.list.filter(x => x.id !== id); a.active = null; accSave(a);
  } else {
    tempAcc = null;
    const t = seal(xbox.save());
    if (t) {
      const rec = { id, name, t }, i = a.list.findIndex(x => x.id === id);
      if (i >= 0) a.list[i] = rec; else a.list.push(rec); a.active = id; accSave(a);
    }
  }
  return { name, id, temp: !!o.temp };
}
// Profil MiB z konta Minecraft (od 0.26.0): po zalogowaniu kontem Microsoft (także przy starcie z zapisanym kontem)
// launcher potwierdza konto u Mojanga (token tylko do Mojanga) i loguje do profilu MiB połączonego z tym kontem albo
// go zakłada (funkcja mc-login w Supabase); profil założony e-mailem łączy z kontem Minecraft. Od 0.27.0 profil idzie
// za kontem Microsoft: inne konto = profil tego konta (zmiana konta w trakcie sprawdzania = sprawdzenie jeszcze raz).
let mibLinking = null, mibAgain = false;
const MC_LOGIN_ERR = { mojang_join: 'nie udało się zgłosić konta w sesji Minecrafta (Mojang)', mc_login_missing: 'funkcja mc-login nie jest wgrana w Supabase (supabase/README.md)', mc_login_jwt: 'w funkcji mc-login wyłącz „Verify JWT” (supabase/README.md)',
  mc_login_setup: 'funkcja mc-login nie ma klucza (sekret MIB_SECRET_KEY, supabase/README.md)', not_verified: 'Mojang nie potwierdził konta', mojang_unavailable: 'Mojang nie odpowiada',
  mc_taken: 'to konto Minecraft ma już inny profil MiB', offline: 'brak połączenia z serwerem MiB' };
const mcErr = r => MC_LOGIN_ERR[r.error] || r.error + (r.detail ? ' (' + r.detail + ')' : '');
// Stan logowania do profilu MiB dla interfejsu (od 0.37.0): busy (łączę), ok, needsProfile, error {error, message, retryIn};
// przy błędach chwilowych (sieć, Mojang, serwer) launcher sam próbuje jeszcze raz po 15 s, 1 min i 3 min
let mibStatus = { state: 'idle' }, mibRetryT = null, mibTries = 0;
const MIB_RETRY_MS = [15000, 60000, 180000];
const MIB_RETRYABLE = new Set(['offline', 'mojang_unavailable', 'mojang_join', 'not_verified', 'server_error', 'unknown', 'busy', 'rate_limited', 'request_failed']);
function setMibStatus(s) { mibStatus = s; send('profile:status', s); }
function mibOk(state = 'ok') { mibTries = 0; clearTimeout(mibRetryT); setMibStatus({ state }); }
function mibFail(r) {
  const e = r && r.error ? r : { error: 'unknown', detail: r && r.detail };
  send('log', 'Profil MiB z konta Minecraft: ' + mcErr(e));
  const wait = MIB_RETRYABLE.has(e.error) && mibTries < MIB_RETRY_MS.length ? MIB_RETRY_MS[mibTries++] : 0;
  clearTimeout(mibRetryT);
  if (wait) mibRetryT = setTimeout(() => mibFromMinecraft(), wait);
  setMibStatus({ state: 'error', error: e.error, message: mcErr(e), retryIn: wait || null });
}
function mibIdle() { mibTries = 0; clearTimeout(mibRetryT); setMibStatus({ state: 'idle' }); }
function mibFromMinecraft() {
  if (mibLinking) { mibAgain = true; return mibLinking; }
  if (!auth) { mibIdle(); return null; }
  const mc = auth.mclc();
  const verified = async () => {
    const serverId = crypto.randomBytes(16).toString('hex');
    try { await joinMojang({ fetch: (...a) => fetch(...a), mc, serverId }); } catch (e) { throw Object.assign(new Error(e.message), { code: 'mojang_join' }); }
    return serverId;
  };
  mibLinking = (async () => {
    const st = await prof.state(), action = mcProfileAction(st, mc.uuid);
    if (action === 'none') return st.offline ? mibFail({ error: 'offline' }) : mibOk(st.needsProfile ? 'needsProfile' : 'ok');
    setMibStatus({ state: 'busy' });
    if (action === 'link') {
      // profil e-mail bez konta Minecraft: łączymy go z tym kontem; gdy to konto ma już inny profil, przełączamy na niego
      let r; try { r = await prof.mcLink({ name: mc.name, serverId: await verified() }); } catch (e) { r = { error: e.code || 'unknown', detail: e.message }; }
      if (r && r.ok) { mibOk(); send('profile:changed', { linked: r.name }); return; }
      if (!r || r.error !== 'mc_taken') return mibFail(r);
    }
    const was = st.loggedIn;
    let r;
    try { r = await prof.mcLogin({ name: mc.name, serverId: await verified() }); } catch (e) { r = { error: e.code || 'unknown', detail: e.message }; }
    if (r && r.loggedIn) { mibOk(); return send('profile:changed', { created: !!r.created, nick: r.nick, switched: was }); }
    // profil innego konta nie zostaje zalogowany przy tym koncie Microsoft (od 0.35.0)
    if (was) { await prof.logout(); send('profile:changed', { loggedOut: true }); }
    mibFail(r);
  })().catch(e => mibFail({ error: 'unknown', detail: e.message })).finally(() => {
    mibLinking = null;
    if (mibAgain) { mibAgain = false; mibFromMinecraft(); }
  });
  return mibLinking;
}
// „Spróbuj ponownie” w launcherze i połączenie po zalogowaniu e-mailem: od nowa, z pełną liczbą ponowień
ipcMain.handle('profile:mc', () => { mibTries = 0; clearTimeout(mibRetryT); mibFromMinecraft(); return true; });
ipcMain.handle('profile:status', () => mibStatus);
async function switchAccount(id) {
  if (tempAcc && tempAcc.id === id) return profile(await new Auth('select_account').refresh(tempAcc.t), { temp: true });
  const rec = accLoad().list.find(x => x.id === id); if (!rec) throw new Error('brak konta');
  return profile(await new Auth('select_account').refresh(vault.decryptString(Buffer.from(rec.t, 'base64'))));
}
// Okno logowania Microsoftu ma osobną sesję przeglądarki: po usunięciu konta z launchera da się ją wyczyścić,
// żeby Microsoft nie podpowiadał już zapisanego konta („Pick an account”)
const MS_LOGIN = 'persist:mslogin';
const MS_DOMAIN = /(^|\.)(live\.com|live\.net|microsoft\.com|microsoftonline\.com|xboxlive\.com|msauth\.net|msftauth\.net)$/i;
async function clearMsLogin() {
  try { await session.fromPartition(MS_LOGIN).clearStorageData(); } catch {}
  // logowania sprzed osobnej sesji zostały w domyślnej sesji launchera: stamtąd tylko ciasteczka i dane Microsoftu
  const def = session.defaultSession;
  let cookies = []; try { cookies = await def.cookies.get({}); } catch {}
  for (const c of cookies) {
    const host = String(c.domain || '').replace(/^\./, '');
    if (!MS_DOMAIN.test(host)) continue;
    try { await def.cookies.remove((c.secure ? 'https://' : 'http://') + host + (c.path || '/'), c.name); } catch {}
  }
  for (const origin of ['https://login.live.com', 'https://login.microsoftonline.com', 'https://account.live.com']) {
    try { await def.clearStorageData({ origin, storages: ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] }); } catch {}
  }
}
ipcMain.handle('login', async (_, o) => {
  const temp = !!(o && o.remember === false), mgr = new Auth('select_account');
  if (temp) { try { await session.fromPartition(MS_TEMP).clearStorageData(); } catch {} }
  return profile(await mgr.launch('electron', { width: 500, height: 650, resizable: false, title: 'Sign in to Minecraft', webPreferences: { partition: temp ? MS_TEMP : MS_LOGIN } }), { temp });
});
ipcMain.handle('restore', async () => {
  let r = null;
  try {
    const a = accLoad(), old = rd('account.json', null);
    if (!a.list.length && old) { r = await profile(await new Auth('select_account').refresh(vault.decryptString(Buffer.from(old.t, 'base64')))); try { fs.unlinkSync(jf('account.json')); } catch {} }
    else if (a.active) r = await switchAccount(a.active);
  } catch { r = null; }
  // bez aktywnego konta Microsoft profil MiB z poprzedniego uruchomienia się wylogowuje (od 0.35.0); wróci sam po zalogowaniu kontem
  if (!r) { mibIdle(); const d = await prof.dropSaved(); if (d && d.was) send('profile:changed', { loggedOut: true }); }
  return r;
});
ipcMain.handle('logout', () => { auth = null; return true; });
ipcMain.handle('accounts:list', () => {
  const a = accLoad(), l = a.list.map(x => ({ id: x.id, name: x.name, active: !tempAcc && x.id === a.active }));
  return tempAcc ? [{ id: tempAcc.id, name: tempAcc.name, active: true, temp: true }, ...l] : l;
});
ipcMain.handle('accounts:switch', async (_, id) => { try { return await switchAccount(id); } catch { return { error: 'Sesja wygasła — dodaj to konto ponownie.' }; } });
// Usunięcie konta: okno logowania Microsoftu zapomina zapisane konta; usunięcie aktywnego konta (wylogowanie z launchera)
// wylogowuje też z profilu MiB
ipcMain.handle('accounts:remove', async (_, id) => {
  if (tempAcc && tempAcc.id === id) {
    tempAcc = null; auth = null; mibIdle();
    try { await session.fromPartition(MS_TEMP).clearStorageData(); } catch {}
    try { await prof.logout(); } catch {}
    prof.setRemember({ on: true });
    return { mibLoggedOut: true };
  }
  const a = accLoad(), wasActive = !tempAcc && a.active === id;
  a.list = a.list.filter(x => x.id !== id); if (wasActive) { a.active = null; auth = null; mibIdle(); } accSave(a);
  await clearMsLogin();
  if (wasActive) { try { await prof.logout(); } catch {} }
  return { mibLoggedOut: wasActive };
});
// Zmiana konta z menu w grze: Minecraft nie pozwala zmienić sesji w trakcie gry, więc gra jest zamykana i uruchamiana ponownie na nowym koncie
async function relaunchWithAccount(id) {
  const pid = gamePid;
  if (!launching || !pid || !lastVersion) throw new Error('Gra nie jest uruchomiona.');
  let r; try { r = await switchAccount(id); } catch { throw new Error('Sesja tego konta wygasła — dodaj je ponownie w launcherze.'); }
  send('account:changed', r);
  // gracz mógł sam zamknąć grę w trakcie odświeżania sesji: wtedy bez ponownego uruchamiania
  if (!launching || gamePid !== pid) return 'Konto zmienione na ' + r.name + '.';
  pendingRelaunch = lastVersion; try { process.kill(pid); } catch {}
  return 'Zmieniam konto na ' + r.name + ' — gra uruchomi się ponownie…';
}
ipcMain.handle('accounts:relaunch', async (_, id) => { try { return await relaunchWithAccount(id); } catch (e) { return e.message; } });

let worker = null, gamePid = null, lastVersion = null, pendingRelaunch = null, gameInfo = null;
const notify = (t, b) => { try { if (Notification.isSupported()) new Notification({ title: t, body: b, icon: path.join(__dirname, 'icon.png') }).show(); } catch {} };
// server: „Dołącz” do znajomego — gra od razu łączy się z jego serwerem
// once: tylko to uruchomienie — theme: podgląd motywu w grze z panelu admina (id święta albo 'none', od 0.47.3)
// safe: bezpieczny start — tylko mod MiB i mody na wydajność, mody gracza odłożone na to uruchomienie (od 0.47.3)
ipcMain.handle('launch', (_, arg) => doLaunch(arg.version, arg.server, { theme: arg.theme, safe: arg.safe === true }));
async function doLaunch(...a) {
  const was = launching, r = await launchGame(...a);
  if (!was && conState.phase === 'prep') conSet({ phase: r === 'ok' ? 'run' : /^Anulowano/.test(r) ? 'cancel' : 'failed', pct: 0 });
  return r;
}
async function launchGame(version, server, once = {}) {
  lastVersion = version;
  if (launching) return 'Już trwa uruchamianie.';
  if (minVer) { send('upd:required', minInfo()); return 'Ta wersja launchera jest za stara — zaktualizuj go do wersji ' + versionLabel(minVer) + ' lub nowszej, żeby grać.'; }
  if (!auth) return 'Najpierw zaloguj się kontem Microsoft (kliknij konto u góry).';
  const s = { ...defaults(), ...rd('settings.json', {}) };
  const root = path.join(s.root, 'instances', version); fs.mkdirSync(root, { recursive: true });
  // lista serwerów wspólna dla wszystkich wersji gry, z kopią w folderze launchera (nie ginie po aktualizacji ani zmianie wersji)
  const srv = { shared: jf('servers.dat'), instance: root, instancesDir: path.join(s.root, 'instances') };
  serverList.before(srv);
  launching = true;
  conSet({ phase: 'prep', version, ram: s.ram, loader: '', mods: 0, since: 0, ended: 0, pct: 0 });
  // gra się nie uruchomiła: zgłoszony gracz MiB przestaje być widoczny jako grający
  let presenceOn = false, spawned = false;
  // bezpieczny start: odłożone mody gracza wracają po zamknięciu gry, przy błędzie i przerwaniu
  let safeDir = null;
  const safeEnd = () => { if (safeDir) { const n = mibmod.safeBack(safeDir); safeDir = null; if (n) send('log', 'Twoje mody wróciły do folderu (' + n + ').'); } };
  const endPresence = () => { if (presenceOn && !spawned) { presenceOn = false; mibPresence.stop().catch(() => {}); } };
  try {
    // z modem MiB na 1.16.5 Java 17 zamiast Javy 8 z manifestu Mojanga (mod Fabric jest pod Javę 17)
    const javaPath = s.java || await ensureJava(Math.max(await javaMajor(version), s.mibMod !== false ? mibmod.minJava(version) : 0));
    const opts = { authorization: auth.mclc(), root, version: { number: version, type: 'release' }, javaPath, memory: { max: s.ram + 'M', min: Math.min(512, s.ram) + 'M' },
      window: { width: s.width, height: s.height }, customArgs: s.jvm ? s.jvm.split(/\s+/).filter(Boolean) : [] };
    if (mibmod.validServer(server)) opts.quickPlay = { type: 'multiplayer', identifier: server };
    // Mac: ikona i nazwa Minecrafta w Docku (od 0.47.0; starsze wersje gry same ich nie ustawiają — była ikona Javy)
    if (process.platform === 'darwin') {
      let roots = []; try { roots = fs.readdirSync(path.join(s.root, 'instances')).map(v => path.join(s.root, 'instances', v)); } catch {}
      const icon = await require('./lib/macupdate').dockIcon({ dir: dir(), roots, fetch: (...a) => fetch(...a) }).catch(() => null);
      // agent Docka tylko dla gier na GLFW bez własnej ikony na Macu (1.13–1.18); od 1.19 gra ustawia ją sama
      const agent = path.join(modResDir(), 'mib-dock.jar'), glfwNoIcon = mibmod.cmpVersion(version, '1.13') >= 0 && mibmod.cmpVersion(version, '1.19') < 0;
      opts.customArgs.push(...require('./lib/macupdate').dockArgs(icon, glfwNoIcon && fs.existsSync(agent) ? agent : null));
    }
    // zdalna lista złych modów (od 1.2.0): mod gracza, który według MiB psuje grę albo jest niebezpieczny, jest wyłączany
    // z powodem; plik dodany przez MiB (Sodium, Fabric API…) usuwany — przygotowanie moda MiB niżej pobierze wersję spoza listy
    try {
      const bad = modtools.disableBad(modsDir(version), version, await badRules(0), { ours: instGet(version).mibDeps || [] });
      for (const d of bad) send('log', (d.removed ? 'Usunięto ' : 'Wyłączono mod ') + d.id + ' (' + d.file + ') z listy złych modów MiB: ' + d.reason + (d.removed ? ' — MiB pobierze inną wersję.' : ''));
      const shown = bad.filter(d => !d.removed);
      if (shown.length) send('modsBad', shown.map(d => ({ id: d.id, reason: d.reason })));
    } catch (e) { send('log', 'Lista złych modów pominięta: ' + e.message); }
    // Mod MiB (menu pod prawym Shiftem): przy błędzie gra startuje bez niego. Ustawienia moda i most kont są wspólne dla wszystkich wersji gry.
    let mibDir = null;
    const gameAcc = String((auth.profile && (auth.profile.id || auth.profile.name)) || 'unknown');
    try {
      const dirMib = path.join(s.root, 'mib');
      // mod MiB dla wersji gry spoza instalatora (od 1.2.0, lib/modfetch.js): pobrany z wydania tej wersji launchera, suma ze spisu
      let resDir = modResDir();
      const tj = mibmod.TARGETS[version];
      if (tj && s.mibMod !== false) {
        const mf = await require('./lib/modfetch').ensureModJar({ jar: tj.jar, resDir, cacheRoot: path.join(dir(), 'mod-cache'), appVersion: app.getVersion(), fetch: (...a) => fetch(...a), log: t => send('log', t) });
        if (mf.dir) resDir = mf.dir;
        else if (mf.error !== 'not_listed') send('log', 'Nie udało się pobrać moda MiB dla ' + version + ' (' + (mf.error === 'offline' ? 'brak internetu' : mf.error === 'checksum' ? 'plik się nie zgadza' : mf.error) + ') — gra uruchomi się bez niego.');
      }
      const m = await mibmod.prepareMibMod({ gv: version, inst: instGet(version), settings: s, modsDir: modsDir(version), resDir, mibDir: dirMib, ensureDep, setInst: o => instSet(version, o), log: t => send('log', t) });
      const peek = once.theme === 'none' || THEME_IDS.includes(once.theme), th = peek ? (once.theme === 'none' ? '' : once.theme) : theme;
      if (peek) send('log', 'Podgląd motywu w grze: ' + (th || 'bez święta') + ' (tylko to uruchomienie).');
      if (m.active) { opts.customArgs.push(...m.jvmArgs, '-Dmib.theme=' + (th || 'none'), ...(!th && !peek && styleColors ? ['-Dmib.colors=' + styleColors] : [])); mibDir = dirMib;
        try { opts.customArgs.push(...require('./lib/scenes').sceneArgs({ id: th, dir: __dirname, mibDir: dirMib, nativeImage })); }
        catch (e) { send('log', 'Scena motywu w grze pominięta: ' + e.message); }
      }
    } catch (e) { send('log', 'Mod MiB pominięty: ' + e.message); }
    // wspólne ustawienia gry (od 1.2.0, lib/options.js): czułość, FOV, klawisze, głośność i język z ostatnio granej wersji
    // (pierwsze uruchomienie bez options.txt: gra zapisze swoje domyślne — tych nie przenosimy do wspólnych)
    const optsWas = fs.existsSync(path.join(root, 'options.txt'));
    if (s.sharedOptions !== false) optsApply(version, root);
    tuneApply(version, root, s.sharedOptions !== false);
    const loader = instGet(version).loader;
    // dwie wersje tego samego moda (np. Fabric API od MiB i nowsza z moda z Modrinth): Fabric i Forge wtedy nie uruchamiają
    // gry — zostaje najnowsza, starsze są wyłączane (od 0.47.0; naprawia też foldery z wcześniejszych wersji launchera)
    if (once.safe) {
      safeDir = modsDir(version);
      const n = mibmod.safeOff(safeDir, instGet(version).mibDeps || []).length;
      send('log', 'Bezpieczny start: ' + (n ? 'odłożono Twoje mody (' + n + ') na to uruchomienie — wrócą po zamknięciu gry.' : 'nie ma Twoich modów do odłożenia.'));
    }
    for (const d of mibmod.dedupeMods(modsDir(version))) send('log', 'Wyłączono starszą kopię moda ' + d.id + ' (' + d.off + ') — zostaje ' + d.kept + '. Dwie kopie nie pozwalały uruchomić gry.');
    // mody gracza, które i tak nie pozwoliłyby uruchomić gry: brakujące biblioteki z Modrinth, a mody na inną wersję gry
    // albo bez biblioteki w Modrinth są wyłączane z komunikatem (od 0.47.0)
    if (loader === 'fabric') try {
      const fx = await mibmod.fixMods({ dir: modsDir(version), gv: version, mr, fetch: (...a) => fetch(...a), log: modLog });
      for (const f of fx.installed) send('log', 'Doinstalowano bibliotekę wymaganą przez mod: ' + f);
      for (const d of fx.disabled) send('log', 'Wyłączono mod ' + d.id + ' (' + d.file + '): ' + d.why);
      if (fx.disabled.length) send('modsOff', fx.disabled.map(d => ({ id: d.id, kind: d.kind, need: typeof d.need === 'string' ? d.need : JSON.stringify(d.need) })));
    } catch (e) { send('log', 'Sprawdzanie modów pominięte: ' + e.message); }
    // Otwórz świat przez internet (od 1.2.0, ustawienie openWorld, Fabric od 1.17): mod e4mc z Modrinth — „Otwórz w sieci LAN”
    // daje adres dla znajomych bez przekierowania portów (ruch przez serwery e4mc). Wyłączenie usuwa tylko pliki e4mc dodane przez MiB.
    try {
      const had = instGet(version).e4mc || [];
      if (s.openWorld === true && loader === 'fabric') {
        if (!mibmod.modFiles(modsDir(version)).some(m => m.id === 'e4mc' && m.on)) {
          await mibmod.ensureModDep({ slug: 'e4mc', gv: version, loader: 'fabric', dest: modsDir(version), mr, fetch: (...a) => fetch(...a), log: modLog });
          const mine = mibmod.modFiles(modsDir(version)).filter(m => m.id === 'e4mc').map(m => m.file.replace(/\.disabled$/, ''));
          instSet(version, { e4mc: [...new Set([...had, ...mine])] });
          send('log', 'Dodano e4mc: w grze „Otwórz w sieci LAN” da adres, przez który wejdą znajomi.');
        }
      } else if (had.length) {
        for (const f of had) for (const x of [f, f + '.disabled']) { try { fs.unlinkSync(path.join(modsDir(version), x)); } catch {} }
        instSet(version, { e4mc: [] });
      } else if (s.openWorld === true) send('log', 'Otwieranie świata przez internet działa z Fabric od Minecrafta 1.17 (ta wersja: ' + (loader || 'bez modów') + ').');
    } catch (e) { send('log', 'e4mc pominięty: ' + e.message); }
    if (loader === 'fabric') {
      send('log', 'Przygotowywanie Fabric…'); opts.version.custom = await ensureFabric(root, version);
      // bez internetu może zostać tylko stary loader: mod MiB wymaga nowszego, więc gra startuje bez niego
      if (mibDir && mibmod.cmpVersion(fabricLoaderOf(opts.version.custom), mibmod.MIN_LOADER) < 0) {
        try { fs.unlinkSync(path.join(modsDir(version), mibmod.MOD_FILE)); } catch {}
        opts.customArgs = opts.customArgs.filter(a => !a.startsWith('-Dmib.dir='));
        mibDir = null;
        send('log', 'Brak połączenia z serwerem Fabric, a pobrany Fabric jest za stary dla moda MiB — gra uruchomi się bez niego.');
      }
    }
    if (loader === 'forge') { send('log', 'Przygotowywanie Forge…'); opts.forge = await ensureForge(root, version); }
    // Quilt jak Fabric (profil wersji), NeoForge jak nowy Forge (instalator przez ForgeWrapper w MCLC) — od 1.2.0
    if (loader === 'quilt') { send('log', 'Przygotowywanie Quilt…'); opts.version.custom = await require('./lib/loaders').ensureQuilt({ root, mc: version, fetch: (...a) => fetch(...a) }); }
    if (loader === 'neoforge') { send('log', 'Przygotowywanie NeoForge…'); opts.forge = await require('./lib/loaders').neoForgeInstaller({ root, mc: version, fetch: (...a) => fetch(...a) }); }
    {
      let n = 0; try { n = fs.readdirSync(modsDir(version)).filter(f => f.endsWith('.jar')).length; } catch {}
      conSet({ loader: { fabric: 'Fabric', forge: 'Forge', quilt: 'Quilt', neoforge: 'NeoForge' }[loader] || '', mods: n });
    }
    // logo MiB przed nickiem: zgłoszenie konta przed startem gry (gra w tym czasie nie łączy się jeszcze z żadnym serwerem)
    if (mibDir) {
      presenceOn = true;
      try { const ok = await Promise.race([mibPresence.start(auth.mclc()), new Promise((_, rej) => setTimeout(() => rej(new Error('brak odpowiedzi')), 6000))]); if (launching) send('log', helloMessage(ok)); }
      catch (e) { send('log', helloMessage(false, san(e.message))); }
    }
    if (!launching) { endPresence(); safeEnd(); return 'Anulowano.'; }
    return await new Promise(res => {
      const w = utilityProcess.fork(path.join(__dirname, 'worker.js')); worker = w; let done = false;
      const fin = r => { if (!done) { done = true; res(r); } };
      w.on('message', m => {
        if (m.t === 'log') send('log', m.d, m.game); else if (m.t === 'progress') send('progress', m.d); else if (m.t === 'speed') send('dlspeed', m.d);
        else if (m.t === 'spawned') { spawned = true; gamePid = m.pid; prof.gameStarted(version); gameInfo = { version, since: Date.now(), root, logFrom: logCount }; setPresence(gameInfo); startHud(m.pid, mibDir, gameAcc); try { if (s.priority !== false) require('os').setPriority(m.pid, require('os').constants.priority.PRIORITY_HIGH); } catch {}
          send('started'); notify('MiB Client', 'Pobieranie zakończone — gra się uruchamia.'); win.minimize(); fin('ok'); }
        else if (m.t === 'close') { launching = false; gamePid = null; serverList.after(srv); if (s.sharedOptions !== false && optsWas) optsCapture(version, root); prof.gameClosed(); stopHud(); mibPresence.stop().catch(() => {}); safeEnd(); send('closed', exitCode(m.c)); if (m.c !== 0 && gameInfo && !pendingRelaunch) reportCrash(m.c, gameInfo, { safeRun: !!once.safe }); else if (m.c === 0 && gameInfo) crashStreak(gameInfo.version, false); gameInfo = null; setPresence(null);
          if (pendingRelaunch) { const v = pendingRelaunch; pendingRelaunch = null; send('relaunch'); setTimeout(() => doLaunch(v).then(r => { if (r !== 'ok') { send('log', r); notify('MiB Client', String(r).slice(0, 120)); send('closed', 1); } }), 600); } }
        else if (m.t === 'error') { launching = false; endPresence(); safeEnd(); notify('MiB Client — błąd', String(m.d).slice(0, 120)); fin('Błąd: ' + m.d); }
      });
      w.on('exit', () => { const was = launching; launching = false; worker = null; stopHud(); endPresence(); safeEnd(); fin(was ? 'Uruchamianie przerwane.' : 'Anulowano.'); });
      w.postMessage(opts);
    });
  } catch (e) { launching = false; endPresence(); safeEnd(); notify('MiB Client — błąd', String(e.message).slice(0, 120)); return 'Błąd: ' + e.message; }
}
ipcMain.handle('cancel', () => { launching = false; if (worker) worker.kill(); return true; });

// MiB Hub: wyszukiwanie z filtrami (od 1.2.0): rodzaj, kategoria, sortowanie, tylko mody klienckie, paczki PvP 16x
const HUB_SORT = ['relevance', 'downloads', 'follows', 'newest', 'updated'];
const HUB_CAT = /^[a-z0-9-]{2,24}$/;
ipcMain.handle('hub', async (_, { q, version, compat, offset, kind, cat, sort, client, pvp }) => {
  try {
    const facets = [pvp ? ['project_type:resourcepack'] : kind === 'mod' ? ['project_type:mod'] : kind === 'resourcepack' ? ['project_type:resourcepack'] : ['project_type:mod', 'project_type:resourcepack']];
    if (compat && version) facets.push(['versions:' + version]);
    if (pvp) facets.push(['categories:16x', 'categories:8x-']);
    if (cat && HUB_CAT.test(cat)) facets.push(['categories:' + cat]);
    if (client && !pvp) facets.push(['client_side:required', 'client_side:optional'], ['server_side:optional', 'server_side:unsupported']);
    const idx = HUB_SORT.includes(sort) ? sort : q ? 'relevance' : 'downloads';
    const query = pvp ? ((q || '') + ' pvp').trim() : (q || '');
    const r = await mr('/search?limit=20&index=' + idx + '&offset=' + (offset | 0) + '&query=' + encodeURIComponent(query) + '&facets=' + encodeURIComponent(JSON.stringify(facets)));
    return (r.hits || []).map(h => ({ title: h.title, desc: h.description, dl: h.downloads, slug: h.slug, icon: h.icon_url || '', type: h.project_type }));
  } catch { return { error: 'Błąd połączenia z Modrinth.' }; }
});
// „Popularne wśród graczy MiB” (od 1.2.0): mody i paczki najczęściej instalowane z MiB Hub (baza MiB, bez nazw graczy),
// dane z Modrinth; z „Tylko dla mojej wersji” bez tych, które nie mają wersji dla wybranej gry
ipcMain.handle('hub:popular', async (_, { version, compat, kind }) => {
  try {
    const top = await prof.popularMods();
    if (!Array.isArray(top)) return { error: 'Nie udało się pobrać listy z MiB.' };
    const n = Object.fromEntries(top.filter(t => t && /^[\w.-]{1,64}$/.test(t.project)).map(t => [t.project, t.n | 0]));
    if (!Object.keys(n).length) return [];
    const ps = await mr('/projects?ids=' + encodeURIComponent(JSON.stringify(Object.keys(n))));
    return (Array.isArray(ps) ? ps : [])
      .filter(p => (!compat || !version || (p.game_versions || []).includes(version)) && (!kind || kind === 'all' || p.project_type === kind))
      .map(p => ({ title: p.title, desc: p.description, dl: p.downloads, slug: p.slug, icon: p.icon_url || '', type: p.project_type, players: n[p.slug] || n[p.id] || 0 }))
      .sort((a, b) => b.players - a.players || b.dl - a.dl);
  } catch { return { error: 'Błąd połączenia z Modrinth.' }; }
});
// Szczegóły moda w oknie instalacji (od 1.2.0): opis, galeria zdjęć, kategorie, strona na Modrinth
ipcMain.handle('hub:project', async (_, slug) => {
  if (typeof slug !== 'string' || !/^[\w.-]{1,64}$/.test(slug)) return null;
  try {
    const p = await mr('/project/' + encodeURIComponent(slug));
    const img = u => (typeof u === 'string' && /^https:\/\/cdn\.modrinth\.com\//.test(u) ? u : null);
    return { title: String(p.title || ''), desc: String(p.description || ''), body: String(p.body || '').slice(0, 20000), icon: img(p.icon_url), downloads: p.downloads | 0, followers: p.followers | 0,
      categories: (p.categories || []).filter(c => HUB_CAT.test(c)).slice(0, 8), client: p.client_side, server: p.server_side, type: p.project_type, updated: p.updated,
      gallery: (p.gallery || []).map(g => ({ url: img(g.url), title: String(g.title || '').slice(0, 120) })).filter(g => g.url).slice(0, 12), page: 'https://modrinth.com/' + (p.project_type || 'mod') + '/' + encodeURIComponent(p.slug || slug) };
  } catch { return null; }
});
ipcMain.handle('hub:page', (_, url) => { if (typeof url === 'string' && /^https:\/\/modrinth\.com\/[\w-]+\/[\w.%-]+$/.test(url)) shell.openExternal(url); return true; });
ipcMain.handle('trending', async () => {
  try { const r = await mr('/search?limit=4&index=follows&facets=' + encodeURIComponent('[["project_type:mod"]]')); return r.hits.map(h => ({ title: h.title, dl: h.downloads, slug: h.slug, icon: h.icon_url || '' })); } catch { return []; }
});

// Aktualizacje launchera (GitHub Releases). Nic nie instaluje się bez zgody użytkownika.
autoUpdater.autoDownload = false;
// Opis zmian (Markdown z latest.yml albo HTML z GitHuba) jako zwykły tekst: punkty list z „•”, nagłówki bez „#”, encje zamienione na znaki
const txt = n => Array.isArray(n) ? n.map(x => x.note).join('\n') : String(n || '').replace(/\r/g, '')
  .replace(/<li[^>]*>/gi, '• ').replace(/<\/(p|li|h\d|div|ul)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/^[ \t]*#{1,6}[ \t]*/gm, '').replace(/^[ \t]*[-*][ \t]+/gm, '• ').replace(/\*\*|__|`/g, '')
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
// Mac (od 0.42.0): bez podpisu Apple własne aktualizacje (lib/macupdate.js) — to samo okno „Jest nowa wersja”, „Aktualizuj”
// pobiera nową aplikację i podmienia ją po zamknięciu launchera
const macUp = require('./lib/macupdate');
let macNext = null;
async function checkUpdate(manual) {
  if (!app.isPackaged) { if (manual) send('upd:none', 'Tryb deweloperski: aktualizacje działają tylko w zainstalowanej wersji.'); return; }
  if (process.platform === 'darwin') {
    try {
      const r = await macUp.latest((...a) => fetch(...a));
      if (r && macUp.newer(r.version, app.getVersion())) { macNext = r; send('upd:avail', { version: r.version, notes: txt(r.notes) || 'Brak opisu zmian.', current: app.getVersion() }); }
      else if (manual) send('upd:none', 'Masz najnowszą wersję (' + versionLabel(app.getVersion()) + ').');
    } catch { if (manual) send('upd:none', 'Nie udało się sprawdzić aktualizacji.'); }
    return;
  }
  try { const r = await autoUpdater.checkForUpdates();
    if (!r || !r.updateInfo || r.updateInfo.version === app.getVersion()) { if (manual) send('upd:none', 'Masz najnowszą wersję (' + versionLabel(app.getVersion()) + ').'); }
  } catch (e) { if (manual) send('upd:none', 'Nie udało się sprawdzić aktualizacji.'); }
}
autoUpdater.on('update-available', i => send('upd:avail', { version: i.version, notes: txt(i.releaseNotes) || 'Brak opisu zmian.', current: app.getVersion() }));
autoUpdater.on('download-progress', p => send('upd:prog', Math.round(p.percent)));
autoUpdater.on('update-downloaded', () => autoUpdater.quitAndInstall());
autoUpdater.on('error', e => send('upd:none', 'Błąd aktualizacji: ' + e.message));
ipcMain.handle('upd:check', () => checkUpdate(true));
ipcMain.handle('upd:install', () => {
  if (process.platform === 'darwin') { macInstall().catch(e => send('upd:none', 'Błąd aktualizacji: ' + e.message)); return true; }
  autoUpdater.downloadUpdate(); return true;
});
async function macInstall() {
  const appPath = macUp.appBundle(process.execPath);
  if (!macNext) return;
  // uruchomiony z obrazu dmg albo z Pobranych (macOS przenosi go wtedy do folderu tylko do odczytu): instalator do pobrania
  if (!macUp.canSelfUpdate(appPath)) {
    shell.openExternal(macUp.DMG_URL).catch(() => {});
    send('upd:none', 'Przenieś MiB Client do folderu Aplikacje — wtedy aktualizacje zainstalują się same. Teraz pobierz nową wersję z otwartej strony.');
    return;
  }
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mib-upd-')), zip = path.join(tmp, 'update.zip'), out = path.join(tmp, 'app');
  await macUp.download({ url: macNext.zip, file: zip, fetch: (...a) => fetch(...a), onProgress: p => send('upd:prog', p) });
  fs.mkdirSync(out);
  await new Promise((ok, no) => require('child_process').execFile('ditto', ['-x', '-k', zip, out], e => (e ? no(e) : ok())));
  const fresh = path.join(out, 'MiB Client.app');
  if (!fs.existsSync(fresh)) throw new Error('w paczce nie ma MiB Client.app');
  const script = path.join(tmp, 'swap.sh');
  fs.writeFileSync(script, macUp.swapScript({ pid: process.pid, app: appPath, fresh }), { mode: 0o755 });
  spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref();
  app.quit();
}

ipcMain.handle('ver', () => app.getVersion());
// pamięć komputera w MB (suwak „Pamięć dla gry” w Ustawieniach)
// Kopiowanie do schowka przez Electron (navigator.clipboard w oknie bez ramki potrafi po cichu odmówić, np. MiB ID w Profilu MiB)
ipcMain.handle('clip:write', (_, t) => { if (typeof t !== 'string' || !t || t.length > 20000) return false; clipboard.writeText(t); return true; });
ipcMain.handle('sys:mem', () => Math.round(require('os').totalmem() / 1048576));
// „Optymalizuj” (od 1.1.0): pamięć, rdzenie i karta graficzna tego komputera (tylko do pokazania graczowi, nigdzie nie wysyłane)
const GPU_VENDORS = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x8086: 'Intel', 0x106b: 'Apple', 0x13b5: 'ARM', 0x5143: 'Qualcomm' };
ipcMain.handle('sys:info', async () => {
  const os = require('os'), cpus = os.cpus() || [];
  let gpu = null;
  try { const g = await Promise.race([app.getGPUInfo('basic'), new Promise(ok => setTimeout(() => ok(null), 3000))]), l = ((g && g.gpuDevice) || []).map(x => GPU_VENDORS[x.vendorId]).filter(Boolean);
    // laptop z dwiema kartami: gra używa mocniejszej, a „active” bywa układem w procesorze
    gpu = ['NVIDIA', 'AMD', 'Apple'].find(x => l.includes(x)) || l[0] || null; } catch {}
  let hz = 0; try { hz = Math.max(0, ...require('electron').screen.getAllDisplays().map(d => d.displayFrequency || 0)); } catch {}
  return { totalMb: Math.round(os.totalmem() / 1048576), cores: cpus.length, cpu: cpus[0] ? String(cpus[0].model || '').replace(/\s+/g, ' ').trim() : null, gpu, hz };
});

// ===== Strona główna (od 1.2.0, lib/home.js): status Mojanga, miejsce na dysku, „Sprawdź, czy wszystko gotowe”, foldery,
// ostatni zrzut ekranu i „Wyczyść stare pliki” (Ustawienia → Gra) =====
const home = require('./lib/home');
let mojangCache = null;
async function mojangNow(force) {
  if (!force && mojangCache && Date.now() - mojangCache.at < 120000) return mojangCache.v;
  const v = await home.mojangStatus({ fetch: (...a) => fetch(...a) }).catch(() => ({ online: false, down: [] }));
  mojangCache = { at: Date.now(), v };
  return v;
}
ipcMain.handle('status:mojang', (_, force) => mojangNow(force === true));
const settingsNow = () => ({ ...defaults(), ...rd('settings.json', {}) });
// ===== Serwer dla znajomych jednym kliknięciem (od 1.2.0, lib/gameserver.js) =====
// Oficjalny serwer od Mojanga w <folder gry>/servers/<wersja>, Java z launchera, EULA tylko po zgodzie gracza w oknie,
// zawsze tryb online (konta Microsoft). Jeden serwer naraz; zamknięcie launchera zatrzymuje serwer.
// Od 1.2.1 także dla znajomych z innych domów (net): od 1.17 serwer Fabric z e4mc (adres …e4mc.link), starsze wersje albo
// gdy e4mc nie połączy się w 45 s — przekierowanie portu w routerze przez UPnP (lib/upnp.js, zamykane po zatrzymaniu);
// w domu serwer ogłasza się w „Grach w sieci lokalnej” (lanAnnouncer).
const gameServer = require('./lib/gameserver');
const upnp = require('./lib/upnp');
let srvLanStop = null, srvMap = null, srvRenew = null, srvE4mcWait = null, srvUpnpTried = false, srvCodeTick = null, srvCodeAddr = null;
// Kod serwera MiBClient#1234 (od 1.2.2): gdy jest adres przez internet i profil MiB — kod w bazie, odświeżany co 2 minuty
async function srvCode(addr) {
  if (!addr || addr === srvCodeAddr || !srvRun.running) return;
  srvCodeAddr = addr;
  const st = srvRun.status();
  try {
    const code = await prof.serverCodeOpen({ address: addr, version: st.version });
    if (!Number.isInteger(code) || !srvRun.running) return;
    srvRun.update({ code });
    send('server:log', 'Kod serwera dla graczy MiB Client: MiBClient#' + code);
    clearInterval(srvCodeTick);
    srvCodeTick = setInterval(() => { Promise.resolve(prof.serverCodePing()).catch(() => {}); }, 120000);
    if (srvCodeTick.unref) srvCodeTick.unref();
  } catch (e) { srvCodeAddr = null; } // bez profilu MiB albo bez sieci: sam adres
}
const srvRun = gameServer.createRunner({ onLog: l => send('server:log', l), onState: st => send('server:state', st), onEvent: (ev, st) => srvEvent(ev, st) });
async function srvUpnp() {
  const st = srvRun.status();
  if (!srvRun.running || srvUpnpTried) return; // raz na uruchomienie (e4mc może zgłaszać błąd wiele razy)
  srvUpnpTried = true;
  srvRun.update({ net: 'upnp', netState: 'wait', netWhy: null });
  send('server:log', 'Otwieram port ' + st.port + ' w routerze (UPnP)…');
  const r = await upnp.openPort({ port: st.port, fetch: (...a) => fetch(...a), log: l => send('server:log', l) }).catch(e => ({ ok: false, why: 'error', detail: String(e.message || e) }));
  if (r.ok && !srvRun.running) { upnp.closePort(r, (...a) => fetch(...a)).catch(() => {}); return; }
  if (!r.ok) { srvRun.update({ netState: 'fail', netWhy: r.why }); return; }
  srvMap = r;
  if (r.lease) { srvRenew = setInterval(() => upnp.renewPort(srvMap, (...a) => fetch(...a)).catch(() => {}), r.lease * 800); if (srvRenew.unref) srvRenew.unref(); }
  srvRun.update({ netState: 'ok', netWhy: null, publicAddr: r.ip + (st.port === 25565 ? '' : ':' + st.port) });
  srvCode(r.ip + (st.port === 25565 ? '' : ':' + st.port));
  send('server:log', 'Port otwarty: znajomi wchodzą na ' + r.ip + (st.port === 25565 ? '' : ':' + st.port));
}
function srvCleanup() {
  if (srvLanStop) { srvLanStop(); srvLanStop = null; }
  clearTimeout(srvE4mcWait); clearInterval(srvRenew); srvE4mcWait = srvRenew = null; srvUpnpTried = false;
  if (srvCodeTick || srvCodeAddr) { clearInterval(srvCodeTick); srvCodeTick = srvCodeAddr = null; Promise.resolve(prof.serverCodeClose()).catch(() => {}); }
  if (srvMap) { const m = srvMap; srvMap = null; return upnp.closePort(m, (...a) => fetch(...a)).catch(() => {}); }
  return Promise.resolve();
}
function srvEvent(ev, st) {
  if (ev.type === 'ready') {
    if (!srvLanStop) srvLanStop = gameServer.lanAnnouncer({ motd: 'Serwer MiB ' + st.version, port: st.port });
    if (st.net === 'upnp') srvUpnp();
    else if (st.net === 'e4mc' && !st.publicAddr) srvE4mcWait = setTimeout(() => { if (srvRun.running && !srvRun.status().publicAddr) { send('server:log', 'e4mc nie odpowiada — próbuję przez router.'); srvRun.update({ e4mcFail: true }); srvUpnp(); } }, 45000);
  } else if (ev.type === 'domain') { clearTimeout(srvE4mcWait); send('server:log', 'Adres dla znajomych: ' + ev.domain); srvCode(ev.domain); }
  else if (ev.type === 'e4mc_error' && !st.publicAddr && !srvUpnpTried) { clearTimeout(srvE4mcWait); srvRun.update({ e4mcFail: true }); srvUpnp(); }
  else if (ev.type === 'exit') srvCleanup();
}
ipcMain.handle('server:status', (_, version) => {
  const sd = validVer(version) ? gameServer.serverDir(settingsNow().root, version) : null;
  return { ...srvRun.status(), lan: gameServer.lanAddresses(), eula: !!(sd && gameServer.eulaAccepted(sd)), eulaUrl: gameServer.EULA_URL };
});
ipcMain.handle('server:start', async (_, { version, eula, ram, net } = {}) => {
  if (!validVer(version)) return { error: 'version' };
  if (srvRun.running) return { error: 'server_running' };
  const s = settingsNow(), sd = gameServer.serverDir(s.root, version);
  if (!sd) return { error: 'version' };
  try {
    fs.mkdirSync(sd, { recursive: true });
    if (eula === true && !gameServer.eulaAccepted(sd)) fs.writeFileSync(path.join(sd, 'eula.txt'), gameServer.eulaText(true));
    if (!gameServer.eulaAccepted(sd)) return { error: 'eula' };
    const m = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json();
    const v = (m.versions || []).find(x => x.id === version);
    if (!v) return { error: 'version' };
    const vj = await (await fetch(v.url)).json(), dl = gameServer.serverDownload(vj);
    if (!dl) return { error: 'no_server' };
    send('server:log', 'Pobieranie serwera ' + version + ' od Mojanga…');
    await gameServer.ensureServerJar({ dir: sd, dl, fetch: (...a) => fetch(...a) });
    let props = ''; try { props = fs.readFileSync(path.join(sd, 'server.properties'), 'utf8'); } catch {}
    fs.writeFileSync(path.join(sd, 'server.properties'), gameServer.serverProperties(props, { motd: 'Serwer MiB ' + version }));
    // przez internet: od 1.17 Fabric z e4mc i Fabric API w <serwer>/mods (zwykły server.jar folderu mods nie czyta)
    let plan = net === true ? gameServer.netKind(version) : null, jar = 'server.jar', e4mcFail = false;
    if (plan === 'e4mc') {
      try {
        send('server:log', 'Przygotowanie serwera z e4mc (adres przez internet)…');
        const md = path.join(sd, 'mods');
        fs.mkdirSync(md, { recursive: true });
        try { await mibmod.ensureModDep({ slug: 'e4mc', gv: version, loader: 'fabric', dest: md, mr, fetch: (...a) => fetch(...a), log: l => send('server:log', l) }); }
        catch (e) { if (!mibmod.modFiles(md).some(m => m.id === 'e4mc' && m.on)) throw e; }
        jar = await gameServer.fabricServerJar({ dir: sd, version, fetch: (...a) => fetch(...a) });
      } catch (e) { send('server:log', 'e4mc niedostępny (' + san(String(e.message || e)).slice(0, 120) + ') — spróbuję przez router.'); plan = 'upnp'; jar = 'server.jar'; e4mcFail = true; }
    }
    const major = (vj.javaVersion && vj.javaVersion.majorVersion) || 8;
    const java = s.java || await ensureJava(major === 16 ? 17 : major);
    await srvCleanup();
    const r = srvRun.start({ java, dir: sd, version, ram: Math.min(Number(ram) || 2048, 16384), jar, net: plan });
    if (e4mcFail) srvRun.update({ e4mcFail: true });
    return r;
  } catch (e) { return { error: 'start', detail: san(String(e.message || e)).slice(0, 200) }; }
});
ipcMain.handle('server:eula', () => { shell.openExternal(gameServer.EULA_URL).catch(() => {}); return true; });
ipcMain.handle('server:stop', () => srvRun.stop());
ipcMain.handle('server:cmd', (_, c) => srvRun.command(c));
ipcMain.handle('server:folder', (_, version) => { const sd = validVer(version) ? gameServer.serverDir(settingsNow().root, version) : null; if (sd && fs.existsSync(sd)) shell.openPath(sd); return !!sd; });
app.on('before-quit', () => { try { srvRun.stop(); } catch {} try { srvCleanup(); } catch {} });
const validVer = v => typeof v === 'string' && /^[0-9][0-9A-Za-z._-]{0,30}$/.test(v);
// Miejsce przed GRAJ: ile wolne na dysku z folderem gry i ile potrzeba (nowa wersja, Java)
async function diskFor(version) {
  const s = settingsNow(), inst = path.join(s.root, 'instances', version);
  const installed = home.installedVersion(inst, version);
  let java = !!s.java;
  if (!java) { const major = Math.max(await javaMajor(version), s.mibMod !== false ? mibmod.minJava(version) : 0); java = !!require('./lib/java').findJava(path.join(dir(), 'java', String(major)), require('./lib/java').javaAsset(major).bin); }
  const free = home.freeBytes(s.root);
  return { free, need: home.needBytes({ installed, java }), installed, java };
}
ipcMain.handle('disk:check', async (_, version) => (validVer(version) ? diskFor(version) : null));
ipcMain.handle('diag:run', async (_, version) => {
  if (!validVer(version)) return null;
  const s = settingsNow(), os = require('os');
  const [mj, disk] = await Promise.all([mojangNow(true), diskFor(version).catch(() => null)]);
  return { account: !!auth, online: mj.online, down: mj.down, disk, ram: s.ram, totalMb: Math.round(os.totalmem() / 1048576), playing: !!gamePid };
});
ipcMain.handle('open:folder', (_, { kind, version } = {}) => {
  const p = home.folderOf(kind, { root: settingsNow().root, version: validVer(version) ? version : null });
  if (!p) return false;
  try { fs.mkdirSync(p, { recursive: true }); } catch {}
  shell.openPath(p);
  return true;
});
let shotNow = null;
ipcMain.handle('shot:latest', () => {
  const b = home.latestShot(path.join(settingsNow().root, 'instances'));
  shotNow = b;
  if (!b) return null;
  try {
    const img = nativeImage.createFromPath(b.file);
    if (img.isEmpty()) return null;
    const sz = img.getSize(), w = Math.min(480, sz.width);
    return { src: img.resize({ width: w, quality: 'good' }).toDataURL(), version: b.version, time: b.time };
  } catch { return null; }
});
ipcMain.handle('shot:open', (_, what) => {
  if (!shotNow) return false;
  shell.openPath(what === 'file' ? shotNow.file : shotNow.dir);
  return true;
});
// Wspólne ustawienia gry (od 1.2.0, lib/options.js): <folder gry>/mib/options-shared.json
const gameOpts = require('./lib/options');
const optsFile = () => path.join(settingsNow().root, 'mib', 'options-shared.json');
function optsApply(version, inst) {
  try {
    const f = path.join(inst, 'options.txt');
    if (!fs.existsSync(f)) return;
    const shared = JSON.parse(fs.readFileSync(optsFile(), 'utf8'));
    const t = fs.readFileSync(f, 'utf8'), n = gameOpts.apply(t, shared, version);
    if (n !== t) { fs.writeFileSync(f, n); send('log', 'Wspólne ustawienia gry wczytane (czułość, FOV, klawisze, głośność, język).'); }
  } catch {}
}
function optsCapture(version, inst) {
  try {
    const t = fs.readFileSync(path.join(inst, 'options.txt'), 'utf8');
    let shared = null; try { shared = JSON.parse(fs.readFileSync(optsFile(), 'utf8')); } catch {}
    fs.mkdirSync(path.dirname(optsFile()), { recursive: true });
    fs.writeFileSync(optsFile(), JSON.stringify({ ...gameOpts.mergeShared(shared, gameOpts.capture(t, version)), from: version, at: Date.now() }));
  } catch {}
}
// Grafika dobrana do komputera (od 1.3.0): czeka w mib-instance.json (tune) do startu gry — przy działającej grze options.txt
// nadpisałaby gra, a nowa wersja nie ma jeszcze pliku (wtedy zostaje do drugiego uruchomienia)
const TUNE_KEYS = ['renderDistance', 'simulationDistance', 'maxFps', 'enableVsync', 'graphicsMode', 'fancyGraphics', 'particles', 'entityShadows', 'mipmapLevels', 'biomeBlendRadius'];
function tuneApply(version, inst, shared) {
  try {
    const t = instGet(version).tune, f = path.join(inst, 'options.txt');
    if (!t || !fs.existsSync(f)) return;
    const was = fs.readFileSync(f, 'utf8'), n = gameOpts.tune(was, t);
    if (n !== was) fs.writeFileSync(f, n);
    if (shared) optsCapture(version, inst);
    instSet(version, { tune: null });
    send('log', 'Grafika gry ustawiona pod ten komputer (zasięg widzenia ' + t.renderDistance + ', limit FPS ' + t.maxFps + ').');
  } catch {}
}
ipcMain.handle('tune:get', (_, version) => {
  if (!validVer(version)) return null;
  const inst = path.join(settingsNow().root, 'instances', version);
  let cur = null;
  try { cur = Object.fromEntries(gameOpts.parse(fs.readFileSync(path.join(inst, 'options.txt'), 'utf8')).filter(([k]) => TUNE_KEYS.includes(k))); } catch {}
  const t = instGet(version).tune;
  return { first: !cur, cur: t ? { ...(cur || {}), ...t } : cur };
});
ipcMain.handle('tune:set', (_, a) => {
  if (!a || !validVer(a.version)) return false;
  const t = Object.fromEntries(Object.entries(a.values || {}).filter(([k, v]) => TUNE_KEYS.includes(k) && /^(true|false|\d{1,3})$/.test(String(v))).map(([k, v]) => [k, String(v)]));
  if (!Object.keys(t).length) return false;
  instSet(a.version, { tune: t });
  return true;
});
// Pierwsze uruchomienie wersji: „Skopiować ustawienia z …?” (całe options.txt z ostatnio granej wersji)
ipcMain.handle('opts:first', (_, version) => {
  if (!validVer(version)) return null;
  const inst = path.join(settingsNow().root, 'instances');
  if (fs.existsSync(path.join(inst, version, 'options.txt'))) return null;
  const b = gameOpts.lastOptions(inst, version);
  return b && validVer(b.version) ? { from: b.version } : null;
});
ipcMain.handle('opts:copy', (_, { version, from } = {}) => {
  if (!validVer(version) || !validVer(from)) return false;
  const inst = path.join(settingsNow().root, 'instances');
  try {
    const t = fs.readFileSync(path.join(inst, from, 'options.txt'), 'utf8');
    fs.mkdirSync(path.join(inst, version), { recursive: true });
    const to = path.join(inst, version, 'options.txt');
    if (fs.existsSync(to)) return false;
    fs.writeFileSync(to, gameOpts.copyFor(t, from, version));
    return true;
  } catch { return false; }
});
const cleanArgs = () => { const s = settingsNow(); return { instancesDir: path.join(s.root, 'instances'), javaDir: path.join(dir(), 'java') }; };
ipcMain.handle('clean:list', () => home.cleanList({ ...cleanArgs(), javaInUse: [] }));
ipcMain.handle('clean:run', async (_, items) => {
  if (launching || gamePid) return { error: 'playing' };
  return { freed: await home.cleanRun({ ...cleanArgs(), items, busy: lastVersion && launching ? [lastVersion] : [] }) };
});

// ===== Czy launcher jest oryginalny (od 1.2.0): skrót app.asar porównany z mib-integrity-<system>.txt z wydania na GitHubie
// (release.yml). Wykrywa podmienione pliki launchera (np. przerobiona kopia z innej strony); bez podpisu kodu nie zatrzyma
// kogoś, kto usunie też samo sprawdzenie. Brak sieci albo brak pliku w wydaniu = nic nie wiadomo (bez ostrzeżenia).
let integrity = { state: 'unknown' };
async function checkIntegrity() {
  if (!app.isPackaged) return integrity;
  try {
    const ofs = require('original-fs'), asar = path.join(process.resourcesPath, 'app.asar');
    const mine = crypto.createHash('sha256').update(ofs.readFileSync(asar)).digest('hex');
    const r = await fetch('https://github.com/ban19910k3-sketch/mib-client/releases/download/v' + app.getVersion() + '/mib-integrity-' + process.platform + '.txt');
    if (!r.ok) return integrity;
    const want = String(await r.text()).trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(want)) return integrity;
    integrity = { state: want === mine ? 'ok' : 'modified' };
    if (integrity.state === 'modified') { send('integrity', integrity); reportError('main', 'Zmieniony launcher (app.asar)', ''); }
  } catch {}
  return integrity;
}
ipcMain.handle('integrity:state', () => integrity);
ipcMain.handle('integrity:download', () => { shell.openExternal('https://github.com/ban19910k3-sketch/mib-client/releases/latest'); return true; });
app.whenReady().then(() => setTimeout(() => checkIntegrity().catch(() => {}), 20000));

// ===== Błędy launchera do panelu admina (od 0.47.3, zakładka Błędy) =====
// Okno (errors:report z ui.js: błędy skryptów i obietnic, utracona postać 3D) i proces główny. Bez danych osobowych (errReport
// w lib/crash.js wycina ścieżki z nazwą użytkownika, e-maile i tokeny), bez logowania; ten sam błąd raz na uruchomienie,
// najwyżej 20; wyłącza ustawienie errorReports. Numer instalacji (losowy, mib-state.json) tylko do liczenia graczy z błędem.
const errSent = new Set();
function errInstall() {
  const st = rd('mib-state.json', {}) || {};
  if (/^[0-9a-f]{16}$/.test(st.install || '')) return st.install;
  const id = crypto.randomBytes(8).toString('hex');
  wr('mib-state.json', { ...st, install: id });
  return id;
}
function reportError(kind, message, stack) {
  try {
    const s = { ...defaults(), ...rd('settings.json', {}) };
    if (s.errorReports === false || errSent.size >= 20) return;
    const e = errReport(kind, message, stack);
    if (!e || errSent.has(e.hash)) return;
    errSent.add(e.hash);
    const os = require('os');
    Promise.resolve(prof.reportError({ ...e, version: app.getVersion(), system: [process.platform, process.arch, os.release()].join(' '), install: errInstall() })).catch(() => {});
  } catch {}
}
ipcMain.handle('errors:report', (_, x) => { if (x && typeof x === 'object') reportError(['promise', 'gl'].includes(x.kind) ? x.kind : 'ui', String(x.message || ''), String(x.stack || '')); });
process.on('uncaughtException', e => { try { send('log', 'Błąd launchera: ' + san((e && e.message) || e)); } catch {} reportError('main', (e && e.message) || String(e), e && e.stack); });
process.on('unhandledRejection', e => reportError('main', (e && e.message) || String(e), e && e.stack));

ipcMain.handle('skin', async (_, name) => {
  try {
    const p = auth && auth.profile, sk = p && p.name === name && (p.skins || []).find(s => s.state === 'ACTIVE');
    const r = await fetch(sk ? sk.url : 'https://mc-heads.net/skin/' + encodeURIComponent(name));
    return r.ok ? 'data:image/png;base64,' + Buffer.from(await r.arrayBuffer()).toString('base64') : null;
  } catch { return null; }
});

// ===== Skin konta Minecraft (Kosmetyki) =====
// Token Minecrafta idzie tylko do Mojanga; ostatnio ustawione skiny zostają na tym komputerze (najwyżej 10)
const skinDir = () => path.join(app.getPath('userData'), 'skins');
const skinList = () => { try { return JSON.parse(fs.readFileSync(path.join(skinDir(), 'skins.json'), 'utf8')); } catch { return []; } };
async function mcToken() {
  if (!auth) throw Object.assign(new Error('skin_no_account'), { code: 'skin_no_account' });
  if (!auth.validate()) { try { auth = await auth.refresh(); } catch {} } // wygasły token: nowy z zapisanej sesji
  return auth.mclc().access_token;
}
const skinErr = e => ({ error: e.code || 'skin_failed' });
const toDataUrl = buf => 'data:image/png;base64,' + buf.toString('base64');
function skinFromBuffer(buf) {
  const bad = skinApi.checkSkin(buf);
  if (bad) return { error: bad };
  const img = nativeImage.createFromBuffer(buf), size = img.getSize();
  return { dataUrl: toDataUrl(buf), variant: skinApi.guessVariant(img.toBitmap(), size.width, size.height) };
}
// Skin zapamiętany na 5 minut dla tego konta (od 0.47.3): Kosmetyki pytały Mojanga przy każdym kliknięciu (filtr, zakładka,
// okno zakupu), a przy limicie zapytań podgląd na chwilę wracał do Steve'a. Zmiana i reset skina zapominają go.
let skinCache = null;
ipcMain.handle('skin:current', async () => {
  try {
    const token = await mcToken(), who = auth.profile && auth.profile.id;
    if (skinCache && skinCache.who === who && Date.now() - skinCache.at < 300e3) return skinCache.v;
    const cur = await skinApi.currentSkin({ fetch, token });
    if (cur && auth.profile) auth.profile.skins = cur.skins;
    if (!cur) return (skinCache = { who, at: Date.now(), v: { variant: 'classic', dataUrl: null } }).v;
    const r = await fetch(cur.url, { signal: AbortSignal.timeout(15000) });
    const v = { variant: cur.variant, dataUrl: r.ok ? toDataUrl(Buffer.from(await r.arrayBuffer())) : null };
    if (v.dataUrl) skinCache = { who, at: Date.now(), v };
    return v;
  } catch (e) { return skinErr(e); }
});
ipcMain.handle('skin:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (r.canceled) return null;
  try { if (fs.statSync(r.filePaths[0]).size > skinApi.MAX_BYTES) return { error: 'skin_too_big' }; return skinFromBuffer(fs.readFileSync(r.filePaths[0])); }
  catch { return { error: 'skin_not_png' }; }
});
ipcMain.handle('skin:set', async (_, { dataUrl, variant }) => {
  try {
    const png = Buffer.from(String(dataUrl || '').replace(/^data:image\/png;base64,/, ''), 'base64');
    const prof = await skinApi.uploadSkin({ fetch, token: await mcToken(), png, variant });
    if (prof && prof.skins && auth.profile) auth.profile.skins = prof.skins;
    skinCache = null;
    // historia: ten sam plik nie powtarza się na liście
    const id = crypto.createHash('sha1').update(png).digest('hex').slice(0, 16);
    fs.mkdirSync(skinDir(), { recursive: true });
    fs.writeFileSync(path.join(skinDir(), id + '.png'), png);
    const list = [{ id, variant: variant === 'slim' ? 'slim' : 'classic', at: Date.now() }, ...skinList().filter(x => x.id !== id)];
    for (const old of list.slice(10)) { try { fs.unlinkSync(path.join(skinDir(), old.id + '.png')); } catch {} }
    fs.writeFileSync(path.join(skinDir(), 'skins.json'), JSON.stringify(list.slice(0, 10)));
    return { ok: true };
  } catch (e) { return skinErr(e); }
});
ipcMain.handle('skin:reset', async () => {
  try { await skinApi.resetSkin({ fetch, token: await mcToken() }); if (auth.profile) auth.profile.skins = []; skinCache = null; return { ok: true }; } catch (e) { return skinErr(e); }
});
ipcMain.handle('skin:history', () => skinList().map(x => {
  try { return { ...x, dataUrl: toDataUrl(fs.readFileSync(path.join(skinDir(), path.basename(x.id) + '.png'))) }; } catch { return null; }
}).filter(Boolean));

// Java pobierana automatycznie (jednorazowo), żeby gra uruchamiała się bez ręcznej instalacji
async function javaMajor(version) {
  try {
    const m = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json();
    const j = await (await fetch(m.versions.find(x => x.id === version).url)).json();
    const n = (j.javaVersion && j.javaVersion.majorVersion) || 8; return n === 16 ? 17 : n;
  } catch { return 8; }
}
// od 0.42.0 w lib/java.js: Windows, Mac (Intel i Apple) i Linux
const ensureJava = major => require('./lib/java').ensureJava({ base: path.join(dir(), 'java', String(major)), major, fetch: (...a) => fetch(...a), log: t => send('log', t) });

// ---- Instalacja dodatków z Modrinth ----
const UA = { headers: { 'User-Agent': 'MiB-Client/' + app.getVersion() } };
const mr = async u => (await fetch('https://api.modrinth.com/v2' + u, UA)).json();
const rootDir = () => ({ ...defaults(), ...rd('settings.json', {}) }).root;
const instFile = gv => path.join(rootDir(), 'instances', gv, 'mib-instance.json');
const instGet = gv => { try { return JSON.parse(fs.readFileSync(instFile(gv), 'utf8')); } catch { return {}; } };
const instSet = (gv, o) => { fs.mkdirSync(path.dirname(instFile(gv)), { recursive: true }); fs.writeFileSync(instFile(gv), JSON.stringify({ ...instGet(gv), ...o })); };
const modsDir = gv => path.join(rootDir(), 'instances', gv, 'mods');
// od 1.2.0 także Quilt i NeoForge; cur — loader wybranej instalacji (null = gracz wybiera w oknie)
ipcMain.handle('hub:versions', async (_, { slug, gv }) => {
  const r = await mr('/project/' + encodeURIComponent(slug));
  return { versions: (r.game_versions || []).filter(v => /^\d+\.\d+(\.\d+)?$/.test(v)).reverse(), loaders: (r.loaders || []).filter(l => require('./lib/loaders').LOADERS.includes(l)), type: r.project_type,
    cur: validVer(gv) ? instGet(gv).loader || null : null };
});
// od 0.47.0 w lib/mibmod.js (wspólne z testem gry z popularnymi modami): wymagane biblioteki i bez duplikatów
const modLog = t => send('log', t);
async function getFile(v, dest, done) { return mibmod.getModFile({ v, dest, done, mr, fetch: (...a) => fetch(...a), log: modLog }); }
// Zależność moda MiB (np. Fabric API): najnowsza wersja z Modrinth dla tej wersji gry i loadera
async function ensureDep(slug, gv, loader) {
  await mibmod.ensureModDep({ slug, gv, loader, dest: modsDir(gv), mr, fetch: (...a) => fetch(...a), log: modLog });
  modsChanged(gv);
}
// Plik moda MiB: w instalatorze w resources/mod, w trybie deweloperskim w mod-dist (kopia z mod/fabric-1.21.11/build/libs)
const modResDir = () => app.isPackaged ? path.join(process.resourcesPath, 'mod') : path.join(__dirname, 'mod-dist');
// Loader (Fabric/Forge) wybierany automatycznie przy instalacji pierwszego moda i zapamiętany dla wersji gry
ipcMain.handle('hub:install', async (_, { slug, gv, force, loader: want }) => {
  try {
    const cur = instGet(gv).loader;
    // znane konflikty (od 1.2.0): np. VulkanMod przy Sodium — pytanie przed instalacją
    if (!force) { const c = modtools.knownConflicts(slug, mibmod.modFiles(modsDir(gv)).filter(m => m.on)); if (c.length) return { conflicts: c.map(x => x.name) }; }
    await badRules(10 * 60000);
    const r = await mibmod.installFromModrinth({ slug, gv, cur, want, instDir: path.join(rootDir(), 'instances', gv), mr, fetch: (...a) => fetch(...a), log: modLog });
    if (r.error && r.why) return 'Nie zainstalowano — ' + (/gryzie się/.test(r.why) ? 'ten mod gryzie się z modem, który już masz: ' : 'żadna wersja nie pasuje do tej gry: ') + r.why.replace(/^[^:]*: /, '') + '.';
    if (r.error) return cur && !r.pack ? 'Brak wersji tego moda dla ' + gv + ' z loaderem ' + cur + ' (ta instalacja używa ' + cur + ').' : 'Brak wersji dla ' + gv + ' (Fabric, Forge, Quilt ani NeoForge).';
    if (r.loader && !cur) instSet(gv, { loader: r.loader });
    // który plik jest z którego projektu (od 1.3.0): „Zainstalowany” na karcie w MiB Hub
    if (!r.pack && r.files.length) instSet(gv, { hub: { ...instGet(gv).hub, [String(r.files[r.files.length - 1]).replace(/\.disabled$/, '')]: slug } });
    if (!r.pack) modsChanged(gv);
    // „Popularne wśród graczy MiB” i liczba graczy z modem (od 1.2.0): tylko z profilem MiB, bez nazwy gracza na liście
    Promise.resolve(prof.modInstalled({ project: slug, game: gv })).catch(() => {});
    return 'Zainstalowano (' + r.files.length + ' plik/ów)' + (r.loader ? ', loader: ' + r.loader : '') + ': ' + r.files.join(', ');
  } catch (e) { return 'Błąd instalacji: ' + e.message; }
});
// ---- Zarządzanie zainstalowanymi modami ----
const safe = f => f === path.basename(f);
// Plik moda MiB należy do launchera: widoczny na liście, ale bez wyłączania, usuwania i aktualizacji z Modrinth
// bad: powód z listy złych modów MiB (od 1.2.0) — taki mod launcher wyłącza przed GRAJ
// Nazwa, id i wersja moda do listy (od 1.3.0), zapamiętane dla pliku — czytanie dużych plików .jar przy każdym wejściu byłoby wolne
const modInfoCache = new Map();
function modInfo(p, st) {
  const k = p.replace(/\.disabled$/, '') + '|' + st.size + '|' + st.mtimeMs;
  if (!modInfoCache.has(k)) {
    let r = {};
    try { const buf = fs.readFileSync(p), m = mibmod.modMeta(buf); r = { name: mibmod.modTitle(buf), id: m && m.id, version: m && m.version }; } catch {}
    if (modInfoCache.size > 1000) modInfoCache.clear();
    modInfoCache.set(k, r);
  }
  return modInfoCache.get(k);
}
ipcMain.handle('mods:list', async (_, a) => { const gv = typeof a === 'string' ? a : a && a.gv;
  await badRules(a && a.fresh ? 0 : 10 * 60000).catch(() => {});
  try { const up = instGet(gv).updated || {}, slugs = instGet(gv).hub || {};
  const bad = {}; if (badCache.length) for (const m of mibmod.modFiles(modsDir(gv))) { const r = modtools.badRule(badCache, m, gv); if (r) bad[m.file] = r.reason; }
  return fs.readdirSync(modsDir(gv)).filter(f => /\.jar(\.disabled)?$/.test(f)).map(f => { const p = path.join(modsDir(gv), f), st = fs.statSync(p), mine = !mibmod.isMibFile(f); return { file: f, on: !f.endsWith('.disabled'), size: st.size, mib: !mine, ...(mine ? modInfo(p, st) : {}), slug: slugs[f.replace(/\.disabled$/, '')] || null, undo: up[f.replace(/\.disabled$/, '')] || null, bad: bad[f] || null }; }); } catch { return []; } });
// Ikony modów (od 1.3.0): tylko adresy obrazków z Modrinth (plik moda → projekt po SHA-1) — obrazki pokazuje okno prosto
// z cdn.modrinth.com, launcher ich nie pobiera ani nie zapisuje. Adresy pamiętane do zamknięcia launchera.
const modIcons = new Map();
ipcMain.handle('mods:icons', async (_, gv) => {
  if (!validVer(gv)) return {};
  const files = modScan(gv), miss = [...new Set(files.map(f => f.sha1))].filter(h => !modIcons.has(h));
  if (miss.length) try {
    const r = await fetch('https://api.modrinth.com/v2/version_files', { method: 'POST', headers: { 'Content-Type': 'application/json', ...UA.headers }, body: JSON.stringify({ hashes: miss, algorithm: 'sha1' }), signal: AbortSignal.timeout(15000) });
    if (r.ok) {
      const v = await r.json(), ids = [...new Set(Object.values(v).map(x => x.project_id))];
      const ps = ids.length ? await mr('/projects?ids=' + encodeURIComponent(JSON.stringify(ids))) : [];
      const by = Object.fromEntries((Array.isArray(ps) ? ps : []).map(p => [p.id, p.icon_url]));
      for (const h of miss) { const u = v[h] && by[v[h].project_id]; modIcons.set(h, /^https:\/\/cdn\.modrinth\.com\//.test(u || '') ? u : ''); }
    }
  } catch {}
  return Object.fromEntries(files.map(f => [f.file.replace(/\.disabled$/, ''), modIcons.get(f.sha1)]).filter(x => x[1]));
});
ipcMain.handle('mods:toggle', (_, { gv, file }) => { if (!safe(file) || mibmod.isMibFile(file)) return false; const d = modsDir(gv); fs.renameSync(path.join(d, file), path.join(d, file.endsWith('.disabled') ? file.slice(0, -9) : file + '.disabled')); modsChanged(gv); return true; });
// Mody przeciągnięte do „Moje mody”: tylko pliki .jar z modem na loader tej wersji gry (pierwszy mod wybiera loader jak w MiB Hub)
ipcMain.handle('mods:add', async (_, { gv, paths }) => {
  const added = [], errors = [], dir = modsDir(gv);
  for (const p of Array.isArray(paths) ? paths.slice(0, 50) : []) {
    const name = typeof p === 'string' ? path.basename(p) : '';
    try {
      if (!/\.jar$/i.test(name)) throw new Error('not_jar');
      if (mibmod.isMibFile(name)) throw new Error('mib_file');
      const st = fs.statSync(p);
      if (!st.isFile() || st.size > 200 * 1024 * 1024) throw new Error('not_mod');
      const buf = fs.readFileSync(p), loader = mibmod.jarLoader(buf), cur = instGet(gv).loader || null;
      const bad = mibmod.dropError(loader, cur);
      if (bad) throw Object.assign(new Error(bad), { loader, cur });
      if (fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(dir, name + '.disabled'))) throw new Error('exists');
      // ten sam mod w innej wersji (inna nazwa pliku) — dwie kopie nie pozwalają uruchomić gry
      const meta = mibmod.modMeta(buf);
      if (meta && mibmod.modFiles(dir).some(m => m.id === meta.id)) throw new Error('exists');
      // Fabric (od 0.47.0): mod na inną wersję gry odrzucony, brakujące biblioteki doinstalowane z Modrinth
      let fit = loader === 'fabric' ? mibmod.fitsInstance(buf, gv, dir) : { ok: true };
      if (fit.kind === 'game') throw Object.assign(new Error('wrong_game'), { need: typeof fit.pred === 'string' ? fit.pred : JSON.stringify(fit.pred) });
      if (fit.kind === 'breaks' || fit.kind === 'reverse') throw Object.assign(new Error('conflict'), { need: fit.id });
      if (!cur) instSet(gv, { loader });
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name), buf);
      for (const tried = new Set(); !fit.ok && (fit.kind === 'missing' || fit.kind === 'version') && !tried.has(fit.id);) {
        tried.add(fit.id);
        try { await mibmod.ensureModDep({ slug: mibmod.depSlug(fit.id), gv, loader: 'fabric', dest: dir, mr, fetch: (...a) => fetch(...a), log: modLog }); } catch {}
        fit = mibmod.fitsInstance(buf, gv, dir);
      }
      if (!fit.ok) { try { fs.unlinkSync(path.join(dir, name)); } catch {} throw Object.assign(new Error('needs'), { need: fit.id }); }
      added.push(name);
    } catch (e) { errors.push({ file: name || String(p), code: e.message, loader: e.loader || null, cur: e.cur || null, need: e.need || null }); }
  }
  if (added.length) modsChanged(gv);
  return { added, errors };
});
// wyłączenie modów po id (przycisk „Wyłącz” w oknie awarii)
ipcMain.handle('mods:off', (_, { gv, ids }) => {
  const dir = modsDir(gv), off = [];
  for (const m of mibmod.modFiles(dir)) if (m.on && Array.isArray(ids) && ids.includes(m.id) && !mibmod.MANAGED_IDS.includes(m.id)) {
    try { fs.renameSync(path.join(dir, m.file), path.join(dir, m.file + '.disabled')); off.push(m.file); } catch {}
  }
  if (off.length) modsChanged(gv);
  return off;
});
ipcMain.handle('mods:delete', (_, { gv, file }) => { if (!safe(file) || mibmod.isMibFile(file)) return false; fs.unlinkSync(path.join(modsDir(gv), file)); modsChanged(gv); return true; });
ipcMain.handle('mods:updates', async (_, gv) => {
  try {
    const d = modsDir(gv), hs = {}; for (const f of fs.readdirSync(d).filter(x => x.endsWith('.jar') && !mibmod.isMibFile(x))) hs[crypto.createHash('sha1').update(fs.readFileSync(path.join(d, f))).digest('hex')] = f;
    if (!Object.keys(hs).length) return [];
    const ld = instGet(gv).loader, r = await fetch('https://api.modrinth.com/v2/version_files/update', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'MiB-Client' }, body: JSON.stringify({ hashes: Object.keys(hs), algorithm: 'sha1', loaders: ld ? [ld] : ['fabric', 'forge'], game_versions: [gv] }) });
    const j = await r.json(), out = [];
    for (const h in j) { const v = j[h], f = v.files.find(x => x.primary) || v.files[0]; if (f.hashes.sha1 !== h) out.push({ file: hs[h], ver: v.version_number, id: v.id }); }
    return out;
  } catch { return []; }
});
// aktualizacja jednego moda; stary plik zostaje w mods-old i można go przywrócić („Cofnij”, od 1.2.0)
ipcMain.handle('mods:update', async (_, { gv, file, id }) => {
  try { if (!safe(file) || mibmod.isMibFile(file)) return 'błąd'; const v = await mr('/version/' + id), done = []; done.gv = gv; done.loader = instGet(gv).loader;
    const inst = path.join(rootDir(), 'instances', gv), oldDir = path.join(inst, 'mods-old');
    modtools.keepOld(modsDir(gv), oldDir, file);
    await getFile(v, modsDir(gv), done); if (done[0] !== file) { try { fs.unlinkSync(path.join(modsDir(gv), file)); } catch {} }
    instSet(gv, { updated: { ...(instGet(gv).updated || {}), [done[0]]: file.replace(/\.disabled$/, '') } });
    modsChanged(gv); return 'ok'; } catch (e) { return e.message; }
});
const modtools = require('./lib/modtools');
const backupsDir = gv => path.join(rootDir(), 'instances', gv, 'mods-backups');
ipcMain.handle('mods:rollback', (_, { gv, file } = {}) => {
  if (!validVer(gv) || !safe(String(file || ''))) return false;
  const next = modtools.rollback(modsDir(gv), path.join(rootDir(), 'instances', gv, 'mods-old'), instGet(gv).updated || {}, file);
  if (!next) return false;
  instSet(gv, { updated: next }); modsChanged(gv); return true;
});
ipcMain.handle('mods:snapshot', (_, gv) => (validVer(gv) ? modtools.snapshotMods(modsDir(gv), backupsDir(gv)) : null));
ipcMain.handle('mods:snapshots', (_, gv) => (validVer(gv) ? modtools.listSnapshots(backupsDir(gv)) : []));
ipcMain.handle('mods:restore', (_, { gv, id } = {}) => {
  if (!validVer(gv) || (gamePid && gameInfo && gameInfo.version === gv)) return 0;
  const n = modtools.restoreSnapshot(modsDir(gv), backupsDir(gv), id);
  if (n) { instSet(gv, { updated: {} }); modsChanged(gv); }
  return n;
});
// Przeniesienie modów (od 1.2.0): mody z ostatnio granej innej wersji, które mają wersję dla tej
function migrateSource(to) {
  let best = null, vs = [];
  try { vs = fs.readdirSync(path.join(rootDir(), 'instances')); } catch {}
  for (const v of vs) {
    if (v === to || !validVer(v)) continue;
    const n = mibmod.playerMods(modsDir(v), instGet(v).mibDeps || []).length;
    if (!n) continue;
    let t = 0; try { t = fs.statSync(path.join(rootDir(), 'instances', v, 'logs', 'latest.log')).mtimeMs; } catch { try { t = fs.statSync(modsDir(v)).mtimeMs; } catch {} }
    if (!best || t > best.t) best = { v, t, n };
  }
  return best;
}
const migratePlans = {};
ipcMain.handle('mods:migrate', async (_, to) => {
  if (!validVer(to)) return null;
  if (mibmod.playerMods(modsDir(to), instGet(to).mibDeps || []).length) return null; // ta wersja ma już mody gracza
  const src = migrateSource(to);
  if (!src) return null;
  const loader = instGet(src.v).loader || 'fabric';
  if (instGet(to).loader && instGet(to).loader !== loader) return null;
  try {
    const plan = await modtools.migratePlan({ fromDir: modsDir(src.v), ours: instGet(src.v).mibDeps || [], gv: to, loader, fetch: (...a) => fetch(...a) });
    migratePlans[to] = { from: src.v, loader, plan };
    return { from: src.v, total: plan.total, ok: plan.ok.map(x => x.name), missing: plan.missing.map(x => x.name) };
  } catch { return null; }
});
ipcMain.handle('mods:migrateRun', async (_, to) => {
  const m = migratePlans[to];
  if (!m || !validVer(to)) return { added: 0, failed: 0 };
  if (!instGet(to).loader) instSet(to, { loader: m.loader });
  let added = 0, failed = 0;
  for (const x of m.plan.ok) {
    try { const done = []; done.gv = to; done.loader = m.loader; await getFile(x.version, modsDir(to), done); added++; send('mods:migrateProg', { done: added + failed, total: m.plan.ok.length }); }
    catch (e) { failed++; modLog('Nie przeniesiono ' + x.name + ': ' + e.message); }
  }
  delete migratePlans[to]; modsChanged(to);
  return { added, failed };
});
// „Napraw grę” (od 1.2.0, lib/gamefiles.js): sprawdza sumy plików wersji i usuwa uszkodzone (pobiorą się przy GRAJ)
ipcMain.handle('repair:verify', async (_, gv) => {
  if (typeof gv !== 'string' || !safe(gv)) return null;
  if (gamePid && gameInfo && gameInfo.version === gv) return { error: 'playing' };
  const r = await require('./lib/gamefiles').verifyGame({ inst: path.join(rootDir(), 'instances', gv), version: gv, onProgress: p => send('repair:prog', p) });
  return r.installed ? { installed: true, checked: r.checked, missing: r.missing, broken: r.broken.length } : { installed: false };
});
ipcMain.handle('repair', (_, gv) => {
  const r = path.join(rootDir(), 'instances', gv); for (const p of ['libraries', 'natives', 'versions']) fs.rmSync(path.join(r, p), { recursive: true, force: true });
  return 'Usunięto pliki gry. Zostaną pobrane ponownie przy następnym kliknięciu GRAJ (światy, mody i ustawienia zostają).';
});
// ---- Raport błędu (bez tokenów i haseł) ----
function buildReport(ver) {
  const s = { ...defaults(), ...rd('settings.json', {}) }, os = require('os'); let mods = []; try { mods = fs.readdirSync(modsDir(ver)); } catch {}
  const crash = lastCrash ? ['', '--- ostatnia awaria (kod ' + lastCrash.code + (EXIT_INFO[lastCrash.info] ? ' — ' + EXIT_INFO[lastCrash.info] : '') + ') ---',
    ...(lastCrash.summary ? ['Przyczyna: ' + lastCrash.summary] : []), ...(lastCrash.mods && lastCrash.mods.length ? ['Winne mody: ' + lastCrash.mods.map(m => m.name).join(', ')] : []),
    '', lastCrash.report || '(brak raportu Minecrafta)'] : [];
  const t = ['MiB Client ' + app.getVersion(), 'System: ' + process.platform + ' ' + os.release() + ' ' + process.arch, 'Wersja gry: ' + ver, 'Loader: ' + (instGet(ver).loader || 'brak'), 'RAM: ' + s.ram + ' MB', 'Java: ' + (s.java || 'automatyczna'), 'JVM: ' + s.jvm,
    ...crash, '', 'Mody (' + mods.length + '): ' + mods.join(', '), '', '--- logi ---', ...logBuf].join('\n');
  return san(t.split(os.homedir()).join('~'));
}
ipcMain.handle('report:build', (_, ver) => buildReport(ver));
// „Wyślij do twórcy”: ten sam raport (bez haseł i tokenów) jako zgłoszenie błędu w Pomysłach; note = opis gracza
ipcMain.handle('report:send', async (_, { ver, note } = {}) => {
  const why = { memory: 'brak pamięci RAM', java: 'zła wersja Javy', jvm: 'złe argumenty JVM', mods: 'mody się nie zgadzają', gpu: 'sterownik grafiki' }[lastCrash && lastCrash.cause];
  // od 1.1.0 kod ze znakiem (−1 zamiast 4294967295) i krótka przyczyna od razu w tytule zgłoszenia (lista Pomysłów w panelu admina)
  const title = lastCrash ? 'Awaria gry (Minecraft ' + ver + ', kod ' + lastCrash.code + (why ? ', ' + why : '') + ')' + (lastCrash.summary ? ': ' + lastCrash.summary : '') : 'Problem z grą (Minecraft ' + ver + ')';
  const n = String(note || '').trim().slice(0, 700);
  const body = n ? title + (lastCrash && lastCrash.summary ? ' — opis gracza: ' : ': ') + n : title;
  return prof.submitCrash({ body, details: buildReport(ver) });
});
ipcMain.handle('report:save', async (_, txt) => { const r = await dialog.showSaveDialog(win, { defaultPath: 'mib-raport.txt' }); if (r.canceled) return false; fs.writeFileSync(r.filePath, String(txt)); return true; });
// ===== Awaria gry: przyczyna z logu i najnowszego raportu awarii =====
let lastCrash = null;
// Raport awarii bywa duży: cały do 128 KB, większy — początek (opis i wyjątek) i koniec (system, mody), po 64 KB
function readHeadTail(file, max = 64 * 1024) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, part = (pos, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, pos); return b.toString('utf8'); };
    return size <= 2 * max ? part(0, size) : part(0, max) + '\n…\n' + part(size - max, max);
  } finally { fs.closeSync(fd); }
}
// Awarie z rzędu w pierwszych 2 minutach gry (od 0.47.3, mib-state.json crashStreak): po drugiej okno awarii proponuje
// bezpieczny start; udana gra albo awaria później w grze zeruje licznik. Zwraca liczbę awarii z rzędu tej wersji.
function crashStreak(version, early) {
  const st = rd('mib-state.json', {}) || {}, all = { ...(st.crashStreak || {}) };
  all[version] = early ? (all[version] || 0) + 1 : 0;
  wr('mib-state.json', { ...st, crashStreak: all });
  return all[version];
}
function reportCrash(raw, game, opt = {}) {
  const code = exitCode(raw);
  let report = '';
  try {
    const d = path.join(game.root, 'crash-reports');
    const newest = fs.readdirSync(d).map(n => ({ f: path.join(d, n), t: fs.statSync(path.join(d, n)).mtimeMs })).filter(x => x.t >= game.since).sort((a, b) => b.t - a.t)[0];
    if (newest) report = readHeadTail(newest.f);
  } catch {}
  // tylko linie logu z tej sesji gry (nie z poprzednich uruchomień)
  const log = logBuf.slice(-Math.min(200, Math.max(0, logCount - game.logFrom))).join('\n');
  // winne mody (od 0.47.0): te dodane przez gracza można wyłączyć jednym kliknięciem w oknie awarii (bez moda MiB i jego bibliotek)
  const inDir = mibmod.modFiles(modsDir(game.version)).filter(m => m.on), mods = crashMods(report + '\n' + log)
    .map(m => ({ ...m, off: !!m.id && !mibmod.MANAGED_IDS.includes(m.id) && inDir.some(f => f.id === m.id) }));
  lastCrash = { code, info: exitInfo(code), summary: crashSummary(report, log), report: crashExcerpt(report), cause: diagnoseCrash(report + '\n' + log), mods };
  const streak = crashStreak(game.version, Date.now() - game.since < 120e3);
  const safe = !opt.safeRun && streak >= 2 && mibmod.playerMods(modsDir(game.version), instGet(game.version).mibDeps || []).length > 0;
  send('crashed', { code, info: lastCrash.info, infoText: EXIT_INFO[lastCrash.info] || null, summary: lastCrash.summary, cause: lastCrash.cause, report: !!report, mods, gv: game.version, safe, safeRun: !!opt.safeRun });
  notify('MiB Client', 'Gra zamknęła się z błędem.');
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}

// ===== Panel admina: wybór tekstury peleryny (PNG 64×32) =====
ipcMain.handle('admin:pickTexture', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (r.canceled) return null;
  let buf;
  try {
    if (fs.statSync(r.filePaths[0]).size > 100 * 1024) return { error: 'texture_too_big' };
    buf = fs.readFileSync(r.filePaths[0]);
  } catch { return { error: 'texture_not_png' }; }
  const info = pngInfo(buf);
  if (!info) return { error: 'texture_not_png' };
  if (!validCapeSize(info.width, info.height)) return { error: 'texture_size', width: info.width, height: info.height };
  if (buf.length > 100 * 1024) return { error: 'texture_too_big' };
  return { dataUrl: 'data:image/png;base64,' + buf.toString('base64'), ...info };
});

ipcMain.handle('pickimg', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Obrazy', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }); return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('notify', (_, { t, b }) => { notify(t, b); return true; });
// ---- Loadery ----
// Wersja loadera z nazwy profilu Fabric, np. fabric-loader-0.19.5-1.21.4 -> 0.19.5
const fabricLoaderOf = id => (String(id).match(/^fabric-loader-([\d.]+)-/) || [])[1] || '0';
async function ensureFabric(root, mc) {
  try {
    const list = await (await fetch('https://meta.fabricmc.net/v2/versions/loader/' + mc)).json();
    if (!list.length) throw new Error('Fabric nie obsługuje wersji ' + mc);
    const lv = (list.find(x => x.loader.stable) || list[0]).loader.version;
    const j = await (await fetch('https://meta.fabricmc.net/v2/versions/loader/' + mc + '/' + lv + '/profile/json')).json();
    const d = path.join(root, 'versions', j.id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, j.id + '.json'), JSON.stringify(j)); return j.id;
  } catch (e) {
    // serwer Fabric niedostępny: gra startuje na wcześniej pobranym Fabricu
    const vd = path.join(root, 'versions');
    const have = (() => { try { return fs.readdirSync(vd).filter(n => n.startsWith('fabric-loader-') && n.endsWith('-' + mc) && fs.existsSync(path.join(vd, n, n + '.json'))); } catch { return []; } })();
    if (have.length) return have.sort((a, b) => mibmod.cmpVersion(fabricLoaderOf(a), fabricLoaderOf(b))).pop();
    throw e;
  }
}
// instalator Forge (od 1.1.0 w lib/mibmod.js — ten sam w teście 1.8.9 z modem MiB)
const ensureForge = (root, mc) => mibmod.forgeInstaller({ root, mc, fetch: (...a) => fetch(...a) });
// ---- Nakładka HUD (Right Shift) ----
// Z modem MiB menu jest w samej grze: launcher tylko obsługuje zmianę konta przez pliki w <gra>/mib (bez starej nakładki)
let ov = null, fgProc = null, menuOpen = false, fg = true, hooked = false, bridge = null;
function startHud(pid, mibDir, gameAcc) {
  if (mibDir) {
    // „aktywne” dla menu w grze to konto, na którym gra działa (nie to wybrane później w oknie launchera)
    try {
      bridge = mibmod.createBridge({ dir: mibDir, accounts: () => { const a = accLoad(); return { ...a, list: tempAcc ? [{ id: tempAcc.id, name: tempAcc.name }, ...a.list] : a.list, active: gameAcc }; }, onSwitch: relaunchWithAccount,
        // kosmetyki z profilu MiB dla menu w grze (Załóż/Zdejmij pod prawym Shiftem)
        cosmetics: async () => {
          const st = await prof.state();
          if (!st || st.offline) return null; // bez sieci: zostaje poprzednia lista
          if (!st.loggedIn) return { loggedIn: false, items: [] };
          const [l, g, pt, of] = await Promise.all([prof.cosmetics(), prof.gifts(), prof.pet(), prof.outfits()]);
          if (!Array.isArray(l)) return null;
          // miniatury do kafelków w grze (0.40.0): gotowe z mib/thumbs, brakujące rysuje okno launchera (thumbs:make)
          thumbDir = path.join(mibDir, 'thumbs');
          const items = l.map(x => { const n = mibmod.thumbName(x); return n && fs.existsSync(path.join(thumbDir, n)) ? { ...x, thumb: n } : x; });
          const miss = l.filter(x => { const n = mibmod.thumbName(x); return n && !thumbAsked.has(n) && !fs.existsSync(path.join(thumbDir, n)); });
          if (miss.length) { miss.forEach(x => thumbAsked.add(mibmod.thumbName(x))); send('thumbs:make', miss.map(x => ({ name: mibmod.thumbName(x), type: x.type, imageUrl: x.texture }))); }
          return { loggedIn: true, items, gifts: Array.isArray(g) ? g : [], pet: pt && !pt.error ? pt : null, outfits: Array.isArray(of) ? of : [] };
        },
        // „Odbierz” prezent w menu gry
        onClaim: async id => { const r = await prof.claimGift({ id }); if (r && r.error) throw new Error(r.error === 'offline' ? 'Brak połączenia z serwerem MiB.' : 'Nie udało się odebrać prezentu.'); watchGifts().catch(() => {}); },
        // zestaw kosmetyków z menu w grze (od 0.47.3); launcher widzi zmianę przy następnym wejściu w Kosmetyki
        onOutfit: async id => { const r = await prof.outfitWear({ id }); if (r && r.error) throw new Error(r.error === 'offline' ? 'Brak połączenia z serwerem MiB.' : 'Nie udało się założyć zestawu.'); send('cosmetics:changed'); },
        onEquip: async (type, id) => { const r = await prof.equip({ type, id }); if (r && r.error) throw new Error(r.error === 'offline' ? 'Brak połączenia z serwerem MiB.' : 'Nie udało się zmienić kosmetyku.'); },
        // tryb i strona peta z menu w grze (imię zostaje to z launchera)
        onPet: async ({ mode, side }) => { const cur = await prof.pet(); const r = await prof.setPet({ mode, side, name: cur && !cur.error ? cur.name : '' }); if (r && r.error) throw new Error('Nie udało się zmienić ustawień peta.'); },
        // imiona petów innych graczy przez filtr wulgaryzmów, gdy jest włączony
        petName: n => clean(n),
        // gracze MiB z listy Tab (logo przed nickiem) i tekstury ich peleryn w <gra>/mib/capes
        // członkowie mojego party z ikonką party przy nicku (0.38.0)
        // emotki (od 1.2.0): własna do bazy MiB, emotki graczy MiB z listy Tab co 2 s (tylko gdy ktoś z MiB jest obok)
        onEmote: em => mibPresence.emote(em),
        emotes: req => mibPresence.emotes(req),
        players: async req => { const rows = await mibPresence.players(req, path.join(mibDir, 'capes')), pn = partyNames(); return Array.isArray(rows) ? rows.map(r => ({ ...r, party: !!(r && typeof r.name === 'string' && pn.has(r.name.toLowerCase())) })) : rows; },
        // moduł Screenshot: zrzut ekranu z gry od razu w schowku
        onScreenshot: file => { const img = nativeImage.createFromPath(file); if (!img.isEmpty()) clipboard.writeImage(img); },
        // znajomi widzą serwer, na którym grasz (chyba że wyłączysz to w ustawieniach)
        onStatus: server => prof.gameServer(server, ({ ...defaults(), ...rd('settings.json', {}) }).shareServer !== false),
        // znajomi i rozmowy w menu pod prawym Shiftem (licznik nowych z watchMessages)
        friends: async () => {
          const l = await prof.friends();
          if (!Array.isArray(l)) return l && l.error === 'not_logged_in' ? { loggedIn: false, list: [] } : null;
          const un = {};
          for (const u of unreadRows) un[u.from_id] = Number(u.unread) || 0;
          const party = partyEntry(partyNow, partyUnread), fr = l.filter(f => f.state === 'friend');
          // główki skinów znajomych do menu gry (0.40.0), w tle
          mibmod.ensureHeads({ dir: mibDir, names: fr.map(f => f.mc_name), fetch: (...a) => fetch(...a) }).then(n => { if (n && bridge) bridge.friendsChanged(); }).catch(() => {});
          return { loggedIn: true, list: [...(party ? [party] : []), ...fr.map(f => ({ id: f.id, nick: f.nick, status: f.status, server: f.server, unread: un[f.id] || 0, mc: f.mc_name || null }))] };
        },
        chat: async id => {
          // czat party (0.38.0): cudze wiadomości z nickiem na początku, otwarta rozmowa zeruje licznik
          if (id === 'party') {
            const rows = await prof.partyMessages({});
            if (!Array.isArray(rows)) return null;
            if (partyUnread) { partyUnread = 0; bridge.friendsChanged(); }
            return partyChatRows(rows, clean);
          }
          const l = await prof.chat({ id });
          if (!Array.isArray(l)) return null;
          if (l.some(m => !m.mine && !m.read)) { await prof.chatRead({ id }); watchMessages().catch(() => {}); }
          return l.map(m => (m.mine ? m : { ...m, body: clean(m.body) }));
        },
        onSend: async (id, body) => { const r = id === 'party' ? await prof.partySend({ body }) : await prof.chatSend({ id, body }); if (r && r.error) throw new Error(r.error); if (id === 'party') watchParty().catch(() => {}); } }); bridge.start(); send('log', 'Mod MiB w grze: menu pod prawym Shiftem.'); }
    catch (e) { send('log', 'Zmiana konta z gry niedostępna: ' + e.message); }
    return;
  }
  // stara nakładka bez moda (prawy Shift przez uiohook, okno gry przez PowerShell) tylko na Windows
  if (process.platform !== 'win32') return;
  try {
    const { uIOhook, UiohookKey: K } = require('uiohook-napi');
    const d = screen.getPrimaryDisplay().bounds;
    ov = new BrowserWindow({ x: d.x, y: d.y, width: d.width, height: d.height, transparent: true, frame: false, focusable: false, skipTaskbar: true, hasShadow: false, resizable: false,
      webPreferences: { contextIsolation: true, preload: path.join(__dirname, 'preload.js') } });
    ov.setAlwaysOnTop(true, 'screen-saver'); ov.setIgnoreMouseEvents(true); ov.loadFile('overlay.html');
    uIOhook.on('keydown', e => { if (e.keycode === K.ShiftRight && (fg || menuOpen)) toggleMenu(); });
    uIOhook.start(); hooked = true;
    // Nakładka widoczna tylko gdy okno Minecrafta jest aktywne (jeden proces PowerShell sprawdza okno na pierwszym planie)
    const ps = 'Add-Type -TypeDefinition \'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern int GetWindowThreadProcessId(IntPtr h,out int p);}\';while($true){$p=0;[void][W]::GetWindowThreadProcessId([W]::GetForegroundWindow(),[ref]$p);Write-Output $p;Start-Sleep -Milliseconds 400}';
    let got = false; fgProc = spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
    const setFg = v => { fg = v; if (ov && !ov.isDestroyed()) ov.webContents.send('fg', v || menuOpen); };
    fgProc.stdout.on('data', b => { got = true; setFg(+String(b).trim().split(/\s+/).pop() === pid); });
    fgProc.on('error', () => setFg(true)); setTimeout(() => { if (!got) setFg(true); }, 5000);
    send('log', 'Menu MiB w grze: Right Shift (najpierw Esc) — zmiana konta.');
  } catch (e) { send('log', 'HUD niedostępny: ' + e.message); }
}
function toggleMenu() { menuOpen = !menuOpen; if (!ov || ov.isDestroyed()) return; ov.setIgnoreMouseEvents(!menuOpen); ov.webContents.send('menu', menuOpen); }
function stopHud() {
  if (bridge) { bridge.stop(); bridge = null; }
  try { if (hooked) { require('uiohook-napi').uIOhook.stop(); hooked = false; } } catch {}
  try { if (fgProc) fgProc.kill(); } catch {} fgProc = null; menuOpen = false;
  if (ov && !ov.isDestroyed()) ov.close(); ov = null;
}
ipcMain.handle('hud:close', () => { if (menuOpen) toggleMenu(); return true; });
app.on('before-quit', stopHud);
