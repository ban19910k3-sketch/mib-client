// Strona główna launchera (od 1.2.0): status usług Mojanga, miejsce na dysku, sprawdzenie przed grą, czyszczenie plików
// gry, którą da się pobrać ponownie, i ostatni zrzut ekranu. Bez Electrona — testy w test/home.test.js.
const fs = require('fs');
const path = require('path');

// Usługi potrzebne do gry. Każdy adres odpowiada, gdy usługa działa (także 401/404 — serwer żyje); błąd sieci, 5xx albo brak
// odpowiedzi w 6 s = awaria. Internet sprawdza Modrinth (launcher i tak z niego korzysta): gdy nie odpowiada, to nie awaria
// Mojanga, tylko brak połączenia.
const MOJANG = [
  { id: 'xbox', url: 'https://user.auth.xboxlive.com/' },
  { id: 'services', url: 'https://api.minecraftservices.com/minecraft/profile' },
  { id: 'session', url: 'https://sessionserver.mojang.com/session/minecraft/profile/069a79f444e94726a5befca90e38aaf5' },
];
const NET = 'https://api.modrinth.com/';

async function up(fetch, url, ms = 6000) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => ac && ac.abort(), ms);
  try { const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: ac ? ac.signal : undefined }); return r.status > 0 && r.status < 500; }
  catch { return false; }
  finally { clearTimeout(t); }
}

// { online: false } bez internetu, inaczej { online: true, down: [...] } z usługami, które nie odpowiadają
async function mojangStatus({ fetch }) {
  const [net, ...res] = await Promise.all([up(fetch, NET), ...MOJANG.map(m => up(fetch, m.url))]);
  const down = MOJANG.filter((m, i) => !res[i]).map(m => m.id);
  if (!net && down.length === MOJANG.length) return { online: false, down: [] };
  return { online: true, down };
}

// Wolne miejsce (bajty) na dysku z folderem p — pierwszy istniejący folder w górę ścieżki
function freeBytes(p) {
  let d = path.resolve(p);
  for (;;) {
    try { const s = fs.statfsSync(d); return Number(s.bavail) * Number(s.bsize); } catch {}
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

// Ile miejsca potrzeba przed GRAJ: nowa wersja gry ok. 700 MB (biblioteki, zasoby, mody MiB), Java ok. 250 MB,
// pobrana wersja tylko zapas na zapis świata i logi
const MB = 1024 * 1024;
function needBytes({ installed, java }) {
  return (installed ? 200 : 900) * MB + (java ? 0 : 250 * MB);
}
const installedVersion = (inst, v) => fs.existsSync(path.join(inst, 'versions', v, v + '.json'));

// Rozmiar folderu (bajty), bez dowiązań; nieczytelne pliki pomija
async function dirSize(p) {
  let sum = 0;
  let list;
  try { list = await fs.promises.readdir(p, { withFileTypes: true }); } catch { return 0; }
  for (const e of list) {
    const f = path.join(p, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) sum += await dirSize(f);
    else { try { sum += (await fs.promises.stat(f)).size; } catch {} }
  }
  return sum;
}

// Pliki wersji, które launcher pobierze ponownie przy następnym GRAJ. Światy, mody, ustawienia gry, paczki zasobów i zrzuty
// ekranu zostają (są w saves/, mods/, config/, options.txt, resourcepacks/, screenshots/).
const GAME_FILES = ['versions', 'libraries', 'assets', 'natives', 'logs', 'crash-reports'];

// Kiedy grano ostatnio: najnowszy z logs/latest.log, options.txt i folderu
function lastPlayed(inst) {
  let t = 0;
  for (const f of ['logs/latest.log', 'options.txt', '']) { try { t = Math.max(t, fs.statSync(path.join(inst, f)).mtimeMs); } catch {} }
  return t || null;
}

// Lista do „Wyczyść stare pliki”: wersje gry (tylko pliki do ponownego pobrania) i Java, której żadna wersja nie potrzebuje
async function cleanList({ instancesDir, javaDir, javaInUse = [] }) {
  const out = [];
  let vs = [];
  try { vs = fs.readdirSync(instancesDir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch {}
  for (const v of vs) {
    const inst = path.join(instancesDir, v);
    let size = 0;
    for (const d of GAME_FILES) size += await dirSize(path.join(inst, d));
    if (size > 0) out.push({ kind: 'version', id: v, size, last: lastPlayed(inst) });
  }
  let js = [];
  try { js = fs.readdirSync(javaDir, { withFileTypes: true }).filter(e => e.isDirectory() && /^\d{1,2}$/.test(e.name)).map(e => e.name); } catch {}
  for (const j of js) {
    const size = await dirSize(path.join(javaDir, j));
    if (size > 0) out.push({ kind: 'java', id: j, size, inUse: javaInUse.includes(Number(j)), last: null });
  }
  return out;
}

const safeName = s => typeof s === 'string' && /^[0-9A-Za-z._-]{1,40}$/.test(s) && !s.startsWith('.');

// Usuwa wybrane z listy: wersja → tylko pliki do ponownego pobrania, Java → cały folder tej Javy. Zwraca zwolnione bajty.
async function cleanRun({ instancesDir, javaDir, items, busy = [] }) {
  let freed = 0;
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || !safeName(it.id)) continue;
    if (it.kind === 'version') {
      if (busy.includes(it.id)) continue;
      for (const d of GAME_FILES) {
        const p = path.join(instancesDir, it.id, d);
        const n = await dirSize(p);
        try { await fs.promises.rm(p, { recursive: true, force: true }); freed += n; } catch {}
      }
    } else if (it.kind === 'java' && /^\d{1,2}$/.test(it.id)) {
      const p = path.join(javaDir, it.id), n = await dirSize(p);
      try { await fs.promises.rm(p, { recursive: true, force: true }); freed += n; } catch {}
    }
  }
  return freed;
}

// Najnowszy zrzut ekranu ze wszystkich wersji gry (instances/<wersja>/screenshots/*.png)
function latestShot(instancesDir) {
  let best = null;
  let vs = [];
  try { vs = fs.readdirSync(instancesDir); } catch { return null; }
  for (const v of vs) {
    const d = path.join(instancesDir, v, 'screenshots');
    let fsl = [];
    try { fsl = fs.readdirSync(d); } catch { continue; }
    for (const f of fsl) {
      if (!/\.png$/i.test(f)) continue;
      try { const st = fs.statSync(path.join(d, f)); if (!best || st.mtimeMs > best.time) best = { file: path.join(d, f), dir: d, version: v, time: st.mtimeMs }; } catch {}
    }
  }
  return best;
}

// Foldery do otwarcia ze strony głównej
function folderOf(kind, { root, version }) {
  const inst = version && safeName(version) ? path.join(root, 'instances', version) : null;
  const sub = { game: '', screenshots: 'screenshots', logs: 'logs', mods: 'mods' };
  if (!(kind in sub)) return null;
  if (!inst) return kind === 'game' ? root : null;
  return path.join(inst, sub[kind]);
}

module.exports = { MOJANG, mojangStatus, freeBytes, needBytes, installedVersion, dirSize, GAME_FILES, cleanList, cleanRun, latestShot, folderOf, lastPlayed };
