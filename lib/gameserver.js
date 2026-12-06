// Serwer dla znajomych jednym kliknięciem (od 1.2.0): oficjalny serwer Minecrafta od Mojanga (server.jar z pliku wersji,
// sprawdzony SHA-1) w <folder gry>/servers/<wersja>, z Javą z launchera. EULA Minecrafta akceptuje gracz w oknie (eula.txt
// tylko po jego zgodzie). Tryb online (konta Microsoft) zawsze włączony — grania bez kont nie ma. Bez Electrona — testy
// w test/gameserver.test.js.
// Od 1.2.1 także przez internet dla znajomych z innych domów: od 1.17 serwer Fabric z e4mc (tunel, adres …e4mc.link, działa
// też bez publicznego IP), starsze wersje albo sieć blokująca e4mc — przekierowanie portu w routerze (lib/upnp.js). W domu
// serwer ogłasza się w „Grach w sieci lokalnej” (lanAnnouncer).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EULA_URL = 'https://aka.ms/MinecraftEULA';
const VERSION_RE = /^\d+\.\d+(\.\d+)?$/;
const MOTD_MAX = 59;

// Plik serwera z JSON-a wersji Mojanga: {url, sha1, size} albo null (bardzo stare wersje go nie mają)
function serverDownload(vj) {
  const s = vj && vj.downloads && vj.downloads.server;
  return s && typeof s.url === 'string' && /^https:\/\/[\w.-]+\.mojang\.com\//.test(s.url) && /^[0-9a-f]{40}$/.test(s.sha1 || '') ? { url: s.url, sha1: s.sha1, size: s.size } : null;
}

const serverDir = (root, version) => (VERSION_RE.test(String(version)) ? path.join(root, 'servers', version) : null);

// Ustawienia serwera: istniejący plik zostaje (gracz mógł go zmienić), launcher pilnuje tylko trybu online i portu
function serverProperties(old, { motd = 'Serwer MiB', port = 25565, maxPlayers = 10 } = {}) {
  const rows = String(old || '').split(/\r?\n/).filter(l => l && !/^\s*#/.test(l));
  const map = new Map(rows.map(l => { const i = l.indexOf('='); return i < 0 ? [l, ''] : [l.slice(0, i), l.slice(i + 1)]; }));
  if (!map.has('motd')) map.set('motd', String(motd).replace(/[\r\n\\]/g, ' ').slice(0, MOTD_MAX));
  if (!map.has('max-players')) map.set('max-players', String(Math.max(1, Math.min(100, maxPlayers | 0))));
  map.set('server-port', String(Math.max(1024, Math.min(65535, port | 0))));
  map.set('online-mode', 'true'); // tylko konta Microsoft — tryb offline łamie zasady Mojanga
  if (!map.has('enable-command-block')) map.set('enable-command-block', 'false');
  return '#Minecraft server properties (MiB Client)\n' + [...map].map(([k, v]) => k + '=' + v).join('\n') + '\n';
}

// eula.txt: true tylko po zgodzie gracza w launcherze
const eulaText = (accepted, now = new Date()) => '#By changing the setting below to TRUE you are indicating your agreement to our EULA (' + EULA_URL + ').\n#'
  + now.toUTCString() + '\neula=' + (accepted === true ? 'true' : 'false') + '\n';
const eulaAccepted = dir => { try { return /^\s*eula\s*=\s*true\s*$/m.test(fs.readFileSync(path.join(dir, 'eula.txt'), 'utf8')); } catch { return false; } };

// Adresy w sieci domowej (IPv4, bez localhost) — dla znajomych przy tym samym routerze
function lanAddresses(ifaces = require('os').networkInterfaces()) {
  const out = [];
  for (const list of Object.values(ifaces || {})) for (const a of list || []) {
    const v4 = a && (a.family === 'IPv4' || a.family === 4);
    if (v4 && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address) && !out.includes(a.address)) out.push(a.address);
  }
  return out;
}

// Jak serwer będzie dostępny przez internet: e4mc (Fabric, od 1.17) albo przekierowanie portu w routerze
const atLeast = (v, min) => { const a = String(v).split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d > 0; } return true; };
const netKind = version => (atLeast(version, '1.17') ? 'e4mc' : 'upnp');

// Linia z konsoli serwera → zdarzenie: ready (Done), join, leave, stop, port, domain (adres e4mc), e4mc_error albo null
function parseLog(line) {
  const t = String(line || '');
  if (/\]: Done \([\d.,]+s\)!/.test(t)) return { type: 'ready' };
  const d = /\]: Domain assigned: ([a-z0-9-]+(?:\.[a-z0-9-]+)*\.e4mc\.link)(?![\w.-])/i.exec(t);
  if (d) return { type: 'domain', domain: d[1].toLowerCase() };
  if (/\]: error in e4mc/i.test(t)) return { type: 'e4mc_error' };
  let m = /\]: ([A-Za-z0-9_]{1,16}) joined the game/.exec(t);
  if (m) return { type: 'join', name: m[1] };
  m = /\]: ([A-Za-z0-9_]{1,16}) left the game/.exec(t);
  if (m) return { type: 'leave', name: m[1] };
  if (/\]: Stopping (the )?server/.test(t)) return { type: 'stop' };
  if (/FAILED TO BIND TO PORT/i.test(t)) return { type: 'port' };
  return null;
}

// Polecenie z okna launchera do konsoli serwera: jedna linia, bez znaków sterujących, najwyżej 200 znaków
function cleanCommand(c) {
  const t = String(c || '').replace(/[\x00-\x1f\x7f]/g, '').trim().replace(/^\//, '');
  return t && t.length <= 200 ? t : null;
}

// Argumenty Javy dla serwera: pamięć w MB (512–16384), plik serwera (server.jar albo launcher Fabric), bez okna (nogui)
function javaArgs(ramMb, jar = 'server.jar') {
  const m = Math.max(512, Math.min(16384, Math.round(Number(ramMb) || 2048)));
  return ['-Xms' + Math.min(m, 1024) + 'M', '-Xmx' + m + 'M', '-jar', /^[\w.-]+\.jar$/.test(jar) ? jar : 'server.jar', 'nogui'];
}

// Ogłoszenie w „Grach w sieci lokalnej” Minecrafta (jak „Otwórz dla sieci LAN”: UDP 224.0.2.60:4445 co 1,5 s) —
// znajomi przy tym samym routerze widzą serwer na liście bez wpisywania adresu. Zwraca funkcję zatrzymującą.
const lanMessage = (motd, port) => '[MOTD]' + String(motd || 'Serwer MiB').replace(/[[\]\r\n]/g, '').slice(0, MOTD_MAX) + '[/MOTD][AD]' + (port | 0) + '[/AD]';
function lanAnnouncer({ motd, port, dgram = require('dgram'), every = 1500 }) {
  let sock;
  try { sock = dgram.createSocket('udp4'); } catch { return () => {}; }
  sock.on('error', () => {});
  const msg = Buffer.from(lanMessage(motd, port));
  const tick = () => { try { sock.send(msg, 4445, '224.0.2.60', () => {}); } catch {} };
  let t = null, off = false;
  sock.bind(0, () => { if (off) return; try { sock.setMulticastTTL(1); } catch {} tick(); t = setInterval(tick, every); if (t.unref) t.unref(); });
  return () => { off = true; if (t) clearInterval(t); try { sock.close(); } catch {} };
}

// Serwer Fabric dla e4mc (od 1.2.1): launcher serwera z meta.fabricmc.net (przy starcie sam pobiera loader i biblioteki),
// a plik serwera Mojanga — ten sam sprawdzony server.jar — w .fabric/server/<wersja>-server.jar, więc Fabric nie pobiera go
// drugi raz. Wersje loadera i launchera zapamiętane w mib-server.json; bez sieci — wcześniej pobrany launcher.
const pickStable = list => { const l = (Array.isArray(list) ? list : []).filter(x => x && typeof x.version === 'string' && /^[\w.+-]{1,40}$/.test(x.version)); return ((l.find(x => x.stable) || l[0]) || {}).version || null; };
const FABRIC_JAR = 'fabric-server.jar';
async function fabricServerJar({ dir, version, fetch }) {
  const memFile = path.join(dir, 'mib-server.json'), jar = path.join(dir, FABRIC_JAR);
  let mem = {}; try { mem = JSON.parse(fs.readFileSync(memFile, 'utf8')) || {}; } catch {}
  try {
    const loaders = await (await fetch('https://meta.fabricmc.net/v2/versions/loader/' + encodeURIComponent(version))).json();
    const lv = pickStable((Array.isArray(loaders) ? loaders : []).map(x => x && x.loader));
    const iv = pickStable(await (await fetch('https://meta.fabricmc.net/v2/versions/installer')).json());
    if (!lv || !iv) throw new Error('Fabric nie obsługuje wersji ' + version);
    if (mem.fabric !== lv + '/' + iv || !fs.existsSync(jar)) {
      const r = await fetch('https://meta.fabricmc.net/v2/versions/loader/' + encodeURIComponent(version) + '/' + lv + '/' + iv + '/server/jar');
      if (!r.ok) throw new Error('Fabric ' + r.status);
      fs.writeFileSync(jar + '.tmp', Buffer.from(await r.arrayBuffer()));
      fs.renameSync(jar + '.tmp', jar);
      mem.fabric = lv + '/' + iv;
      fs.writeFileSync(memFile, JSON.stringify(mem));
    }
  } catch (e) { if (!fs.existsSync(jar)) throw e; }
  const van = path.join(dir, 'server.jar'), dst = path.join(dir, '.fabric', 'server', version + '-server.jar');
  const same = () => { try { return fs.statSync(dst).size === fs.statSync(van).size; } catch { return false; } };
  if (fs.existsSync(van) && !same()) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(van, dst); }
  return FABRIC_JAR;
}

// Pobiera server.jar (gdy nie ma albo suma się nie zgadza) i sprawdza SHA-1
async function ensureServerJar({ dir, dl, fetch, onProgress = () => {} }) {
  const file = path.join(dir, 'server.jar');
  const sha1 = p => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  if (fs.existsSync(file) && sha1(file) === dl.sha1) return file;
  fs.mkdirSync(dir, { recursive: true });
  const r = await fetch(dl.url);
  if (!r.ok) throw new Error('Mojang ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  onProgress(100);
  if (crypto.createHash('sha1').update(buf).digest('hex') !== dl.sha1) throw new Error('niezgodna suma kontrolna serwera');
  fs.writeFileSync(file + '.tmp', buf);
  fs.renameSync(file + '.tmp', file);
  return file;
}

// Jeden serwer naraz: start (Java z launchera, folder serwera), konsola (ostatnie 300 linii), gracze, polecenia, stop
// („stop” w konsoli, po 20 s zabicie). spawn i fs do podmiany w testach.
// net: jak przez internet (e4mc | upnp | null — tylko dom), publicAddr: adres dla znajomych spoza domu, netState: wait|ok|fail,
// netWhy: powód błędu, e4mcFail: e4mc nie połączył się (próba przez router), code: kod MiBClient#… (od 1.2.2). onEvent dostaje zdarzenia z konsoli (ready, domain, e4mc_error…) i exit.
const NET_OFF = { net: null, netState: null, netWhy: null, publicAddr: null, e4mcFail: null, code: null };
function createRunner({ spawn = require('child_process').spawn, onLog = () => {}, onState = () => {}, onEvent = () => {}, now = Date.now } = {}) {
  let proc = null, st = { state: 'off', version: null, players: [], since: null, port: 25565, ...NET_OFF }, lines = [];
  const set = o => { st = { ...st, ...o }; onState({ ...st }); };
  const push = l => { lines.push(l); if (lines.length > 300) lines = lines.slice(-300); onLog(l); };
  function start({ java, dir, version, ram, port = 25565, jar = 'server.jar', net = null }) {
    if (proc) throw new Error('server_running');
    if (!eulaAccepted(dir)) throw new Error('eula');
    lines = [];
    set({ state: 'starting', version, players: [], since: now(), port, ...NET_OFF, net: net || null, netState: net ? 'wait' : null, error: null, code: null });
    proc = spawn(java, javaArgs(ram, jar), { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let buf = '';
    const onData = d => {
      buf += d.toString();
      const parts = buf.split(/\r?\n/);
      buf = parts.pop();
      for (const l of parts) {
        push(l);
        const ev = parseLog(l);
        if (!ev) continue;
        if (ev.type === 'ready') set({ state: 'on' });
        else if (ev.type === 'join' && !st.players.includes(ev.name)) set({ players: [...st.players, ev.name] });
        else if (ev.type === 'leave') set({ players: st.players.filter(n => n !== ev.name) });
        else if (ev.type === 'stop') set({ state: 'stopping' });
        else if (ev.type === 'port') set({ error: 'port' });
        else if (ev.type === 'domain') set({ net: 'e4mc', netState: 'ok', netWhy: null, publicAddr: ev.domain });
        try { onEvent(ev, { ...st }); } catch {}
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    const end = o => { set({ state: 'off', players: [], ...NET_OFF, ...o }); try { onEvent({ type: 'exit' }, { ...st }); } catch {} };
    proc.on('error', e => { push('Błąd: ' + e.message); proc = null; end({ error: 'spawn' }); });
    proc.on('exit', code => { proc = null; end({ code }); });
    return { ...st };
  }
  function command(c) {
    const t = cleanCommand(c);
    if (!proc || !t) return false;
    proc.stdin.write(t + '\n');
    push('> ' + t);
    return true;
  }
  function stop() {
    if (!proc) return false;
    const p = proc;
    set({ state: 'stopping' });
    try { p.stdin.write('stop\n'); } catch {}
    const t = setTimeout(() => { if (proc === p) { try { p.kill(); } catch {} } }, 20000);
    if (t.unref) t.unref();
    return true;
  }
  // zmiana stanu z zewnątrz (main.js: wynik przekierowania portu w routerze) — tylko póki serwer działa
  const update = o => { if (proc) set(o); };
  return { start, stop, command, update, status: () => ({ ...st, lines: lines.slice(-200) }), get running() { return !!proc; } };
}

module.exports = { createRunner, EULA_URL, serverDownload, serverDir, serverProperties, eulaText, eulaAccepted, lanAddresses, parseLog, cleanCommand, javaArgs, ensureServerJar,
  netKind, lanMessage, lanAnnouncer, pickStable, fabricServerJar, FABRIC_JAR };
