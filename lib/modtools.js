// Mody gracza (od 1.2.0): kopie folderu mods przed aktualizacją wszystkich, cofanie aktualizacji jednego moda, znane
// konflikty przed instalacją z MiB Hub i przeniesienie modów na inną wersję gry. Bez Electrona — test/modtools.test.js.
const path = require('path');
const { modFiles, isMibFile, MOD_FILE } = require('./mibmod');

// ===== Kopie folderu mods (<instancja>/mods-backups/<data>) — najwyżej KEEP, najstarsze znikają =====
const KEEP = 3;
const stamp = (now = new Date()) => now.toISOString().replace(/[:T]/g, '-').replace(/\..*$/, '');
const modJar = f => /\.jar(\.disabled)?$/.test(f) && !isMibFile(f);

function snapshotMods(dir, backups, { fs = require('fs'), now = new Date(), keep = KEEP } = {}) {
  let names = [];
  try { names = fs.readdirSync(dir).filter(modJar); } catch { return null; }
  if (!names.length) return null;
  let id = stamp(now);
  for (let i = 2; fs.existsSync(path.join(backups, id)); i++) id = stamp(now) + '-' + i;
  const to = path.join(backups, id);
  fs.mkdirSync(to, { recursive: true });
  for (const f of names) fs.copyFileSync(path.join(dir, f), path.join(to, f));
  const all = listSnapshots(backups, fs);
  for (const old of all.slice(keep)) { try { fs.rmSync(path.join(backups, old.id), { recursive: true, force: true }); } catch {} }
  return { id, count: names.length };
}

function listSnapshots(backups, fs = require('fs')) {
  let ids = [];
  try { ids = fs.readdirSync(backups).filter(d => /^\d{4}-\d{2}-\d{2}-[\d-]+$/.test(d)); } catch { return []; }
  return ids.sort().reverse().map(id => {
    let count = 0;
    try { count = fs.readdirSync(path.join(backups, id)).filter(modJar).length; } catch {}
    return { id, count };
  });
}

// Przywraca kopię: mody gracza w folderze (bez moda MiB) zastępuje plikami z kopii. Zwraca liczbę przywróconych.
function restoreSnapshot(dir, backups, id, fs = require('fs')) {
  if (!/^\d{4}-\d{2}-\d{2}-[\d-]+$/.test(String(id || ''))) return 0;
  const from = path.join(backups, id);
  let files = [];
  try { files = fs.readdirSync(from).filter(modJar); } catch { return 0; }
  if (!files.length) return 0;
  for (const f of fs.readdirSync(dir).filter(modJar)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  for (const f of files) fs.copyFileSync(path.join(from, f), path.join(dir, f));
  return files.length;
}

// ===== Cofnięcie aktualizacji jednego moda: stary plik w <instancja>/mods-old, mapa nowy → stary w mib-instance.json =====
function keepOld(dir, oldDir, file, fs = require('fs')) {
  if (!modJar(file) || file.includes('/') || file.includes('\\')) return false;
  fs.mkdirSync(oldDir, { recursive: true });
  fs.copyFileSync(path.join(dir, file), path.join(oldDir, file.replace(/\.disabled$/, '')));
  return true;
}
// map: { nowyPlik: staryPlik }. Zwraca nową mapę albo null, gdy nie ma czego cofnąć.
function rollback(dir, oldDir, map, file, fs = require('fs')) {
  const base = String(file || '').replace(/\.disabled$/, ''), old = map && map[base];
  if (!old || !modJar(old) || old.includes('/') || old.includes('\\') || !fs.existsSync(path.join(oldDir, old))) return null;
  for (const f of [base, base + '.disabled']) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  fs.copyFileSync(path.join(oldDir, old), path.join(dir, old));
  try { fs.unlinkSync(path.join(oldDir, old)); } catch {}
  const next = { ...map };
  delete next[base];
  return next;
}

// ===== Znane konflikty (mody, które się gryzą, choć nie zawsze piszą to w fabric.mod.json) =====
// Grupy: dwa mody z tej samej grupy naraz = gra się nie uruchomi albo nie działa poprawnie
const CONFLICTS = [
  ['sodium', 'embeddium', 'rubidium', 'vulkanmod', 'canvas', 'optifabric', 'magnesium'],
  ['iris', 'oculus', 'optifabric', 'canvas', 'vulkanmod'],
  ['lithium', 'canary', 'radium'],
  ['phosphor', 'starlight'],
  ['entityculling', 'moreculling-forge'],
];
const NAMES = { sodium: 'Sodium', embeddium: 'Embeddium', rubidium: 'Rubidium', vulkanmod: 'VulkanMod', canvas: 'Canvas', optifabric: 'OptiFabric (OptiFine)',
  magnesium: 'Magnesium', iris: 'Iris', oculus: 'Oculus', lithium: 'Lithium', canary: 'Canary', radium: 'Radium', phosphor: 'Phosphor', starlight: 'Starlight', entityculling: 'Entity Culling' };
const ALIAS = { 'canvas-renderer': 'canvas', 'iris-shaders': 'iris', 'sodium-fabric': 'sodium' };
const norm = s => { const x = String(s || '').toLowerCase(); return ALIAS[x] || x; };

// Mody z folderu, z którymi gryzie się mod `slug` (adres z Modrinth albo id moda): [{id, name, file}]
function knownConflicts(slug, installed) {
  const me = norm(slug), out = [];
  for (const g of CONFLICTS) {
    if (!g.includes(me)) continue;
    for (const m of installed) {
      const id = norm(m.id);
      if (id !== me && g.includes(id) && m.on !== false && !out.some(o => o.id === id)) out.push({ id, name: NAMES[id] || m.name || id, file: m.file });
    }
  }
  return out;
}

// ===== Mody z jednej wersji gry na drugą: które mają wersję dla nowej (Modrinth version_files/update po SHA-1) =====
async function migratePlan({ fromDir, ours = [], gv, loader, fetch, fs = require('fs'), ua = 'MiB-Client' }) {
  const crypto = require('crypto');
  const mine = modFiles(fromDir, fs).filter(m => m.on && !ours.includes(m.file) && !require('./mibmod').MANAGED_IDS.includes(m.id));
  if (!mine.length) return { total: 0, ok: [], missing: [] };
  const byHash = {};
  for (const m of mine) { try { byHash[crypto.createHash('sha1').update(fs.readFileSync(path.join(fromDir, m.file))).digest('hex')] = m; } catch {} }
  const r = await fetch('https://api.modrinth.com/v2/version_files/update', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': ua },
    body: JSON.stringify({ hashes: Object.keys(byHash), algorithm: 'sha1', loaders: [loader || 'fabric'], game_versions: [gv] }) });
  const j = r && r.ok !== false ? await r.json() : {};
  const ok = [], missing = [];
  for (const [h, m] of Object.entries(byHash)) {
    const v = j && j[h];
    if (v && Array.isArray(v.game_versions) && v.game_versions.includes(gv)) ok.push({ id: m.id, name: m.name || m.id, version: v });
    else missing.push({ id: m.id, name: m.name || m.id });
  }
  return { total: mine.length, ok, missing };
}

// ===== Zdalna lista złych modów (od 1.2.0, tabela public.bad_mods w bazie MiB) =====
// Reguły z bazy sprawdzone i przycięte; dopasowanie (badModRule) w lib/mibmod.js — używa go też instalacja modów.
function cleanRules(rows) {
  return (Array.isArray(rows) ? rows : []).filter(r => r && typeof r.mod_id === 'string' && /^[a-z0-9_.-]{1,64}$/.test(r.mod_id)).slice(0, 500)
    .map(r => ({ mod_id: r.mod_id, game: typeof r.game === 'string' && /^\d+(\.\d+){0,2}$/.test(r.game) ? r.game : null,
      below: typeof r.below === 'string' && r.below.length <= 40 ? r.below : null, reason: String(r.reason || '').slice(0, 200) }));
}
const badRule = (rules, mod, gv) => require('./mibmod').badModRule(cleanRules(rules), mod, gv);
// Przed GRAJ (przed przygotowaniem moda MiB): włączone mody z listy → .disabled; plik dodany przez MiB (`ours`, np. Sodium
// albo Fabric API) jest usuwany — MiB pobierze go od nowa w wersji spoza listy. Zwraca [{file, id, reason, removed}].
function disableBad(dir, gv, rules, { ours = [], fs = require('fs') } = {}) {
  const out = [], list = cleanRules(rules);
  if (!list.length) return out;
  for (const m of modFiles(dir, fs)) {
    if (!m.on) continue;
    const r = badRule(list, m, gv);
    if (!r) continue;
    const removed = ours.includes(m.file);
    try {
      if (removed) fs.unlinkSync(path.join(dir, m.file)); else fs.renameSync(path.join(dir, m.file), path.join(dir, m.file + '.disabled'));
      out.push({ file: m.file, id: m.id, reason: r.reason, removed });
    } catch {}
  }
  return out;
}

module.exports = { snapshotMods, listSnapshots, restoreSnapshot, keepOld, rollback, knownConflicts, CONFLICTS, migratePlan, MOD_FILE, cleanRules, badRule, disableBad };
