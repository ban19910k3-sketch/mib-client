// Ustawienia gry wspólne dla wersji (od 1.2.0): czułość myszy, FOV, jasność, skala GUI, zasięg, głośność, język i klawisze
// z options.txt przenoszone między instancjami (instances/<wersja>/options.txt). Wspólny zapis w <folder gry>/mib/
// options-shared.json: po zamknięciu gry z jej options.txt, przed startem do options.txt uruchamianej wersji (tylko gdy plik
// już jest — nowy zapisuje gra sama, z polem version, którego DataFixer potrzebuje). Klawisze mają dwa zapisy: do 1.12 kody
// LWJGL 2 (key_key.forward:17), od 1.13 nazwy GLFW (key.keyboard.w), więc są pamiętane osobno dla każdej rodziny.
// Język do 1.10 z wielką literą kraju (pl_PL), od 1.11 małymi (pl_pl).
const fs = require('fs');
const path = require('path');

const COMMON = new Set(['fov', 'mouseSensitivity', 'gamma', 'guiScale', 'renderDistance', 'maxFps', 'enableVsync', 'chatScale', 'chatWidth',
  'chatOpacity', 'invertYMouse', 'bobView', 'autoJump', 'toggleCrouch', 'toggleSprint', 'lang']);
const isCommon = k => COMMON.has(k) || /^soundCategory_[a-z_]+$/.test(k);
const isKey = k => /^key_[\w.-]+$/.test(k);

function cmp(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
const family = v => (/^\d+\./.test(v) && !/^1\./.test(v) ? 'glfw' : cmp(v, '1.13') < 0 ? 'lwjgl2' : 'glfw');
const langFor = (v, lang) => {
  const m = /^([a-z]{2,3})_([a-z]{2,3})$/i.exec(String(lang || ''));
  if (!m) return lang;
  return /^1\./.test(v) && cmp(v, '1.11') < 0 ? m[1].toLowerCase() + '_' + m[2].toUpperCase() : (m[1] + '_' + m[2]).toLowerCase();
};

// options.txt → [[klucz, wartość]] (kolejność zachowana; linie bez dwukropka pomijane)
function parse(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) out.push([line.slice(0, i), line.slice(i + 1)]);
  }
  return out;
}
const serialize = rows => rows.map(([k, v]) => k + ':' + v).join('\n') + '\n';

// Wspólne wartości z options.txt danej wersji
function capture(text, version) {
  const common = {}, keys = {};
  for (const [k, v] of parse(text)) {
    if (isCommon(k)) common[k] = k === 'lang' ? String(v).toLowerCase() : v;
    else if (isKey(k)) keys[k] = v;
  }
  return { common, keys: { [family(version)]: keys } };
}

// shared ← nowe wartości (klawisze innej rodziny zostają)
function mergeShared(shared, cap) {
  const s = shared && typeof shared === 'object' ? shared : {};
  return { common: { ...(s.common || {}), ...cap.common }, keys: { ...(s.keys || {}), ...Object.fromEntries(Object.entries(cap.keys).map(([f, k]) => [f, { ...((s.keys || {})[f] || {}), ...k }])) } };
}

// options.txt wersji z wartościami ze wspólnego zapisu; zmienia tylko klucze, które plik już ma (i dopisuje brakujące wspólne)
function apply(text, shared, version) {
  if (!shared || !shared.common) return text;
  const rows = parse(text), fam = family(version), keys = (shared.keys || {})[fam] || {};
  const have = new Set(rows.map(r => r[0]));
  const val = (k, v) => (k === 'lang' ? langFor(version, v) : v);
  const out = rows.map(([k, v]) => (isCommon(k) && k in shared.common ? [k, val(k, shared.common[k])] : isKey(k) && k in keys ? [k, keys[k]] : [k, v]));
  for (const [k, v] of Object.entries(shared.common)) if (!have.has(k) && k !== 'autoJump' && k !== 'toggleCrouch' && k !== 'toggleSprint') out.push([k, val(k, v)]);
  return serialize(out);
}

// Grafika dobrana do komputera (od 1.3.0, „Dobierz ustawienia za mnie”): tylko klucze, które plik tej wersji już ma
function tune(text, values) {
  const v = values && typeof values === 'object' ? values : {};
  return serialize(parse(text).map(([k, old]) => (Object.prototype.hasOwnProperty.call(v, k) ? [k, String(v[k])] : [k, old])));
}

// Całe options.txt z innej wersji (pierwsze uruchomienie): bez klawiszy, gdy rodzina inna; język dopasowany
function copyFor(text, fromVersion, toVersion) {
  const same = family(fromVersion) === family(toVersion);
  return serialize(parse(text).filter(([k]) => same || !isKey(k)).map(([k, v]) => [k, k === 'lang' ? langFor(toVersion, v) : v]));
}

// Ostatnio grana inna wersja z options.txt (do „Skopiować ustawienia z …?”)
function lastOptions(instancesDir, except) {
  let best = null;
  let vs = [];
  try { vs = fs.readdirSync(instancesDir); } catch { return null; }
  for (const v of vs) {
    if (v === except) continue;
    try { const t = fs.statSync(path.join(instancesDir, v, 'options.txt')).mtimeMs; if (!best || t > best.time) best = { version: v, time: t }; } catch {}
  }
  return best;
}

module.exports = { parse, serialize, capture, mergeShared, apply, tune, copyFor, family, langFor, lastOptions, isCommon };
