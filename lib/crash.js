// Rozpoznawanie najczęstszych przyczyn awarii gry z logu / raportu awarii Minecrafta.
const RULES = [
  ['memory', /OutOfMemoryError|GC overhead limit exceeded/i],
  ['java', /UnsupportedClassVersionError|compiled by a more recent version of the Java|requires Java \d+/i],
  ['jvm', /Could not create the Java Virtual Machine|Invalid maximum heap size|Unrecognized VM option|Error occurred during initialization of VM/i],
  ['mods', /incompatible mod set|Mod resolution|MissingModsException|DuplicateModsFoundException|requires (?:mod |version )?\S+ (?:of|which is missing)|Mixin apply failed|ModLoadingException/i],
  ['gpu', /Pixel format not accelerated|does not appear to support OpenGL|GLFW error|No OpenGL context|OpenGL 3\.2/i],
];

function diagnoseCrash(text) {
  const t = String(text || '');
  for (const [key, re] of RULES) if (re.test(t)) return key;
  return 'unknown';
}

// mody, które Fabric / raport awarii wskazuje jako winne: [{id, name}] (id z nawiasu albo komunikatu; najwyżej 3)
const SKIP_MOD = /^(minecraft|java|fabric ?loader|fabricloader|fabric-loader|mixinextras|none|unknown)$/i;
function crashMods(text) {
  const t = String(text || ''), out = [];
  const add = (name, id) => {
    const m = /^(.*?)\s*\(([\w.-]+)\)\s*$/.exec(String(name || '').trim());
    if (m) { name = m[1]; id = id || m[2]; }
    name = String(name || '').trim() || id;
    if (!name || SKIP_MOD.test(name) || (id && SKIP_MOD.test(id)) || out.some(x => x.name === name || (id && x.id === id))) return;
    out.push({ id: id || null, name });
  };
  for (const m of t.matchAll(/Mod '([^'\n]+)' \(([\w.-]+)\)[^\n]*?(?:requires|is incompatible|conflicts|breaks)/g)) add(m[1], m[2]);
  for (const m of t.matchAll(/Mixin apply for mod ([\w.-]+) failed/g)) add(m[1], m[1]);
  for (const m of t.matchAll(/Suspected Mods?: ([^\n]+)/g)) for (const n of m[1].split(/,\s*/)) add(n);
  if (!out.length) for (const m of t.matchAll(/due to errors, provided by '([\w.-]+)'/g)) add(m[1], m[1]);
  return out.slice(0, 3);
}

// Błąd launchera do zgłoszenia twórcy (od 0.47.3, main.js reportError → panel admina „Błędy”). Bez danych osobowych:
// ścieżki z nazwą użytkownika (Windows, Mac, Linux), adresy e-mail, tokeny i długie identyfikatory wycięte, ścieżki plików
// launchera skrócone do nazwy pliku. hash: ten sam błąd (bez liczb i numerów linii, które się zmieniają) = ten sam wiersz w bazie.
function cleanErr(t) {
  return String(t || '')
    .replace(/file:\/\/[^\s'"()]*[\\/]([^\\/\s'"()]+\.(?:js|html|css))/gi, '$1')
    .replace(/[^\s'"()]*app\.asar(?:\.unpacked)?[\\/](?:[^\s'"()]*[\\/])?([^\\/\s'"()]+)/gi, '$1')
    .replace(/[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/'"\n]+/gi, '~')
    .replace(/\/(?:Users|home)\/[^/'"\n]+/g, '~')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[token]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[id]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]');
}
const ERR_KINDS = ['ui', 'promise', 'main', 'gl'];
function errReport(kind, message, stack) {
  if (!ERR_KINDS.includes(kind)) return null;
  const m = cleanErr(message).trim().slice(0, 500), st = stack ? cleanErr(stack).trim().slice(0, 2000) || null : null;
  if (!m) return null;
  const frame = st ? (st.split('\n').find(l => /^\s*at\s/.test(l)) || st.split('\n')[0]).replace(/:\d+(:\d+)?/g, '').trim() : '';
  const key = kind + '|' + m.replace(/\d+/g, '#') + '|' + frame;
  return { kind, message: m, stack: st, hash: require('crypto').createHash('sha1').update(key).digest('hex').slice(0, 16) };
}

// ===== Raport awarii dla twórcy (od 1.1.0) =====
// Kod wyjścia jak w Javie: Windows podaje kody 32-bitowe bez znaku (−1 jako 4294967295, 0xC0000005 jako 3221225477)
const exitCode = c => (Number.isInteger(c) && c > 2147483647 && c <= 4294967295 ? c - 4294967296 : c);
// Co znaczy kod (klucz dla okna awarii i opis do zgłoszenia): Minecraft po awarii z zapisanym raportem kończy się −1,
// bez zapisanego −2; 1 = błąd Javy albo loadera przy starcie; kody Windows 0xC… = awaria poza Javą (zwykle sterownik
// grafiki); 137/143 na Linuksie i Macu = gra zamknięta przez system (zwykle brak pamięci)
const EXIT_INFO = { crash: 'Minecraft się wysypał i zapisał raport awarii', crash_nosave: 'Minecraft się wysypał, raport awarii się nie zapisał',
  error: 'Java albo loader zakończyły się błędem przy starcie', native: 'awaria poza Javą — najczęściej sterownik karty graficznej', killed: 'system zamknął grę — zwykle brak pamięci' };
function exitInfo(code) {
  const c = exitCode(code);
  if (c === -1) return 'crash';
  if (c === -2) return 'crash_nosave';
  if (c === 1) return 'error';
  if (Number.isInteger(c) && c < 0 && ((c + 4294967296) >>> 28) === 0xC) return 'native';
  if (c === 137 || c === 143 || c === 9) return 'killed';
  return null;
}
// Krótka przyczyna do tytułu zgłoszenia i okna awarii: wyjątek (klasa bez pakietu i komunikat) z raportu awarii (zaraz
// po „Description:”), a bez raportu ostatni wyjątek z logu; do tego winne mody (crashMods). Bez danych osobowych (cleanErr).
const EX_RE = /^\s*(?:Caused by: )?((?:[a-z_$][\w$]*\.)+[A-Z][\w$]*(?:Exception|Error|Throwable))(?::\s*([^\n]*))?$/gm;
function crashSummary(report, log) {
  const t = String(report || ''), l = String(log || '');
  const from = Math.max(0, t.indexOf('Description:'));
  let m = [...t.slice(from).matchAll(EX_RE)][0];
  if (!m) { const all = [...l.matchAll(EX_RE)]; m = all[all.length - 1]; }
  const desc = (/^Description: ([^\n]+)$/m.exec(t) || [])[1];
  const ex = m ? m[1].split('.').pop() + (m[2] && m[2].trim() ? ': ' + m[2].trim() : '') : '';
  const mods = crashMods(t + '\n' + l).map(x => x.name);
  const out = cleanErr([ex || (desc ? desc.trim() : ''), mods.length ? 'mod: ' + mods.join(', ') : ''].filter(Boolean).join(' — ')).replace(/\s+/g, ' ').trim();
  return out ? (out.length > 180 ? out.slice(0, 177) + '…' : out) : null;
}
// Fragment raportu awarii do zgłoszenia: początek (opis, wyjątek, stos) i koniec (system, lista modów), środek pominięty
function crashExcerpt(report, head = 4500, tail = 2500) {
  const t = String(report || '');
  if (t.length <= head + tail + 100) return t;
  return t.slice(0, head) + '\n\n[… pominięto ' + (t.length - head - tail) + ' znaków …]\n\n' + t.slice(-tail);
}

module.exports = { diagnoseCrash, crashMods, cleanErr, errReport, exitCode, exitInfo, EXIT_INFO, crashSummary, crashExcerpt };
