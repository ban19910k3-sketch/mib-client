// Serwer dla znajomych jednym kliknięciem (od 1.2.0): oficjalny serwer Minecrafta od Mojanga (server.jar z pliku wersji,
// sprawdzony SHA-1) w <folder gry>/servers/<wersja>, z Javą z launchera. EULA Minecrafta akceptuje gracz w oknie (eula.txt
// tylko po jego zgodzie). Tryb online (konta Microsoft) zawsze włączony — grania bez kont nie ma. Bez Electrona — testy
// w test/gameserver.test.js.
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

// Linia z konsoli serwera → zdarzenie: ready (Done), join, leave, stop albo null
function parseLog(line) {
  const t = String(line || '');
  if (/\]: Done \([\d.,]+s\)!/.test(t)) return { type: 'ready' };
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

// Argumenty Javy dla serwera: pamięć w MB (512–16384), bez okna serwera (nogui)
function javaArgs(ramMb) {
  const m = Math.max(512, Math.min(16384, Math.round(Number(ramMb) || 2048)));
  return ['-Xms' + Math.min(m, 1024) + 'M', '-Xmx' + m + 'M', '-jar', 'server.jar', 'nogui'];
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
function createRunner({ spawn = require('child_process').spawn, onLog = () => {}, onState = () => {}, now = Date.now } = {}) {
  let proc = null, st = { state: 'off', version: null, players: [], since: null, port: 25565 }, lines = [];
  const set = o => { st = { ...st, ...o }; onState({ ...st }); };
  const push = l => { lines.push(l); if (lines.length > 300) lines = lines.slice(-300); onLog(l); };
  function start({ java, dir, version, ram, port = 25565 }) {
    if (proc) throw new Error('server_running');
    if (!eulaAccepted(dir)) throw new Error('eula');
    lines = [];
    set({ state: 'starting', version, players: [], since: now(), port });
    proc = spawn(java, javaArgs(ram), { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', e => { push('Błąd: ' + e.message); proc = null; set({ state: 'off', players: [], error: 'spawn' }); });
    proc.on('exit', code => { proc = null; set({ state: 'off', players: [], code }); });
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
  return { start, stop, command, status: () => ({ ...st, lines: lines.slice(-200) }), get running() { return !!proc; } };
}

module.exports = { createRunner, EULA_URL, serverDownload, serverDir, serverProperties, eulaText, eulaAccepted, lanAddresses, parseLog, cleanCommand, javaArgs, ensureServerJar };
