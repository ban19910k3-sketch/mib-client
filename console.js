// Okno konsoli (od 1.4.0): dane gry u góry i całe logi. Logi dzieli i pamięta main.js (lib/console.js), tu tylko rysowanie.
'use strict';
const $ = i => document.getElementById(i), root = document.documentElement;
// Słownik tego okna (ui.js się tu nie ładuje); pilnuje go test/console.test.js
const EN = { 'Konsola MiB Client': 'MiB Client console', 'RAM': 'RAM', 'Czas gry': 'Play time', 'Procesor': 'CPU', 'Wersja': 'Version', 'Stan': 'Status', 'Wszystko': 'All', 'Ostrzeżenia': 'Warnings',
  'Błędy': 'Errors', 'Szukaj w logach': 'Search logs', 'Kopiuj logi': 'Copy logs', 'Skopiowano': 'Copied', 'Folder z logami': 'Logs folder', 'Nie ma jeszcze folderu': 'No folder yet', 'Wróć na dół': 'Back to bottom', 'Logi gry': 'Game logs',
  'Minimalizuj': 'Minimize', 'Maksymalizuj': 'Maximize', 'Zamknij': 'Close', 'z': 'of', 'mody': 'mods', 'Gra nie jest uruchomiona': 'The game is not running', 'Przygotowywanie gry': 'Preparing the game',
  'Pobieranie plików': 'Downloading files', 'Gra działa': 'Game is running', 'Gra zamknięta': 'Game closed', 'Gra zamknięta przez błąd': 'Game closed by an error', 'Nie udało się uruchomić gry': 'The game failed to start', 'Anulowano': 'Cancelled',
  'Nic nie pasuje do tego szukania.': 'Nothing matches this search.', 'Nie ma tu żadnych wpisów.': 'There are no entries here.', 'Cała pamięć gry. Może być większa niż przydział z Ustawień, bo gra używa też pamięci poza nim.': 'Total game memory. It can exceed the amount set in Settings, because the game also uses memory outside of it.' };
let lang = 'pl';
const tr = s => lang === 'en' && EN[s] ? EN[s] : s;

// ===== Wygląd jak w launcherze (te same zapisy co skrypt w <head> index.html), zmienia się razem z nim =====
const json = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
function sheet(id, css) { let e = $(id); if (!e) { e = document.createElement('style'); e.id = id; } e.textContent = css || ''; document.head.append(e); }
function look() {
  const P = MibProfile, m = localStorage.getItem('mibmode') || 'dark', a = localStorage.getItem('mibaccent'), s = P.styleOf(json('mibstyle')), l = P.lookOf(json('miblook'));
  root.className = '';
  for (const k of ['accent', 'style', 'radius', 'font']) delete root.dataset[k];
  root.dataset.mode = m === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : m;
  if (s) { root.dataset.mode = P.stylePalette(s).light ? 'light' : 'dark'; root.dataset.style = s.p; } else if (a && a !== 'violet') root.dataset.accent = a;
  sheet('mib-style', s ? P.styleCss(s) : '');
  if (l && l.r !== 'soft') root.dataset.radius = l.r;
  if (l && l.f !== 'geist') root.dataset.font = l.f;
  sheet('mib-parts', P.partsCss(json('mibparts')));
  const id = localStorage.getItem('mibthemes') === '0' ? '' : P.themeShown(json('mib-themes'), json('mibthemeskip'));
  if (id) root.classList.add('t-' + id, ...(id === 'halloween' ? [] : ['themed']));
  root.classList.toggle('nomotion', localStorage.getItem('mibmotion') === '0');
  const z = parseFloat(localStorage.getItem('mibzoom'));
  root.style.setProperty('--cz', z >= 0.5 && z <= 2 ? z : z >= 50 && z <= 200 ? z / 100 : 1);
  lang = localStorage.getItem('mibLang') === 'en' ? 'en' : 'pl'; root.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = tr(e.dataset.t);
  for (const e of document.querySelectorAll('[data-tt]')) { e.title = tr(e.dataset.tt); e.setAttribute('aria-label', e.title); }
  $('c-q').placeholder = tr('Szukaj w logach'); $('c-q').setAttribute('aria-label', $('c-q').placeholder);
  $('c-log').setAttribute('aria-label', tr('Logi gry')); document.title = tr('Konsola MiB Client');
  $('c-ram-b').title = tr('Cała pamięć gry. Może być większa niż przydział z Ustawień, bo gra używa też pamięci poza nim.');
  top5();
}

// ===== Pasek z danymi =====
let st = { phase: 'idle' }, stat = null;
const two = n => String(n).padStart(2, '0');
const dur = s => (s >= 3600 ? Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60);
const gb = b => (b / 1073741824).toFixed(1).replace('.', lang === 'en' ? '.' : ',') + ' GB';
const PHASE = { idle: ['Gra nie jest uruchomiona', ''], prep: ['Przygotowywanie gry', 'wait'], run: ['Gra działa', 'ok'], closed: ['Gra zamknięta', ''], crash: ['Gra zamknięta przez błąd', 'bad'], failed: ['Nie udało się uruchomić gry', 'bad'], cancel: ['Anulowano', ''] };
function top5() {
  const run = st.phase === 'run', s = run && stat, p = PHASE[st.phase] || PHASE.idle, max = st.ram ? st.ram * 1048576 : 0;
  $('c-ram').textContent = s ? gb(s.ram) : '–'; $('c-max').textContent = max ? tr('z') + ' ' + gb(max).replace(/[.,]0 /, ' ') : '';
  $('c-ram-p').style.width = s && max ? Math.min(100, s.ram / max * 100) + '%' : 0;
  $('c-cpu').textContent = s && s.cpu !== null ? s.cpu + '%' : '–'; $('c-cpu-p').style.width = s && s.cpu !== null ? s.cpu + '%' : 0;
  $('c-time').textContent = dur(st.since ? Math.max(0, Math.floor(((st.ended || Date.now()) - st.since) / 1000)) : 0);
  $('c-ver').textContent = st.version || '–';
  $('c-mods').textContent = st.version ? [st.loader, st.mods ? tr('mody') + ': ' + st.mods : ''].filter(Boolean).join(', ') : '';
  $('c-st').textContent = st.phase === 'prep' && st.pct > 0 && st.pct < 100 ? tr('Pobieranie plików') + ', ' + st.pct + '%' : tr(p[0]); $('c-dot').className = p[1];
}
setInterval(() => { if (st.phase === 'run') top5(); }, 1000);

// ===== Logi: nowe linie dopisywane na końcu, najstarsze znikają powyżej limitu; szukanie i filtry chowają resztę =====
// (linie w blokach po 250: bloki poza ekranem nie są liczone przez przeglądarkę, więc nowa linia kosztuje tyle samo przy długich logach)
const MAX = 20000, PART = 250, box = $('c-log'), cnt = { w: 0, e: 0 };
let kind = 'all', q = '', seen = 0, stick = true;
function paint(d) {
  const x = d.mibX, i = q ? x.toLowerCase().indexOf(q) : -1, s = d.lastChild;
  d.hidden = !!q && i < 0;
  if (i < 0) { if (s.childElementCount) s.textContent = x; return; }
  const m = document.createElement('mark'); m.textContent = x.slice(i, i + q.length);
  s.replaceChildren(x.slice(0, i), m, x.slice(i + q.length));
}
function add(lines) {
  for (const l of lines) {
    if (l.n <= seen) continue;
    seen = l.n;
    const d = document.createElement('div'), t = document.createElement('time'), s = document.createElement('span');
    d.className = l.k; d.mibX = l.x; t.textContent = l.t; s.textContent = l.x; d.append(t, s);
    if (q) paint(d);
    if (l.k in cnt) cnt[l.k]++;
    let p = box.lastElementChild;
    if (!p || p.childElementCount >= PART) { p = document.createElement('section'); box.append(p); }
    p.append(d);
  }
  while (box.childElementCount > MAX / PART + 1) { for (const d of box.firstElementChild.children) if (d.className in cnt) cnt[d.className]--; box.firstElementChild.remove(); }
  $('n-w').textContent = cnt.w; $('n-e').textContent = cnt.e;
  after();
}
function after() {
  let any = false;
  for (let p = box.lastElementChild; p && !any; p = p.previousElementSibling) for (let d = p.lastElementChild; d && !any; d = d.previousElementSibling) any = !d.hidden && (kind === 'all' || d.className === kind);
  $('c-empty').hidden = any; $('c-empty').textContent = tr(q ? 'Nic nie pasuje do tego szukania.' : 'Nie ma tu żadnych wpisów.');
  if (stick) box.scrollTop = box.scrollHeight;
  $('c-down').hidden = stick;
}
function setKind(k) { kind = k; box.dataset.k = k; for (const b of document.querySelectorAll('[data-k].chip')) { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', b.dataset.k === k); } stick = true; after(); }
let boxH = 0;
box.addEventListener('scroll', () => {
  // zmiana rozmiaru okna albo skali też przewija — to nie gracz
  if (box.clientHeight !== boxH) { boxH = box.clientHeight; if (stick) { box.scrollTop = box.scrollHeight; return; } }
  stick = box.scrollHeight - box.scrollTop - box.clientHeight < 30; $('c-down').hidden = stick;
});
new ResizeObserver(() => { if (stick) box.scrollTop = box.scrollHeight; }).observe(box);
$('c-down').onclick = () => { stick = true; after(); };
for (const b of document.querySelectorAll('[data-k].chip')) b.onclick = () => setKind(b.dataset.k);
for (const b of document.querySelectorAll('[data-w]')) b.onclick = () => mib.win(b.dataset.w);
let qT = 0;
$('c-q').oninput = () => { clearTimeout(qT); qT = setTimeout(() => { q = $('c-q').value.trim().toLowerCase(); for (const d of box.querySelectorAll('div')) paint(d); stick = true; after(); }, 120); };
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('c-q').focus(); $('c-q').select(); } });
const say = (b, t) => { b.textContent = tr(t); setTimeout(() => { b.textContent = tr(b.dataset.t); }, 1400); };
$('c-copy').onclick = async () => { if (await mib.call('con:copy', { kind, q })) say($('c-copy'), 'Skopiowano'); };
$('c-dir').onclick = async () => { if (!await mib.call('con:folder')) say($('c-dir'), 'Nie ma jeszcze folderu'); };

// linie, które przyjdą przed całą historią, czekają na nią (inaczej starsze by przepadły)
let early = [];
mib.on('con:lines', l => { if (early) early.push(...l); else add(l); });
mib.on('con:state', s => { st = s; if (s.phase !== 'run') stat = null; top5(); });
mib.on('con:stat', s => { stat = s; top5(); });
addEventListener('storage', look);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', look);
look(); setKind('all');
mib.call('con:init').then(d => { const e = early; early = null; if (d) { st = d.state; stat = d.stat; add(d.lines); } add(e); top5(); });
