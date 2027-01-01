// Konsola w osobnym oknie (od 1.4.0, console.html): podział logów gry i launchera na linie z godziną i rodzajem (ostrzeżenie,
// błąd, launcher), pamięć ostatnich linii i tekst do skopiowania. Bez Electrona i sieci.
'use strict';

const two = n => String(n).padStart(2, '0');
const clock = ms => { const d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); };

/** Rodzaj linii gry: 'w' ostrzeżenie, 'e' błąd, '' zwykła, null = dalszy ciąg poprzedniej (np. ślad wyjątku). */
function kindOf(x) {
  const m = /^\[[^\]]*?\/?(INFO|WARN|WARNING|ERROR|FATAL|DEBUG|TRACE|SEVERE)\]/.exec(x);
  if (m) return /WARN/.test(m[1]) ? 'w' : /ERROR|FATAL|SEVERE/.test(m[1]) ? 'e' : '';
  if (/^(Exception in thread|Caused by:|#\s+A fatal error|(?:[\w$]+\.)+[\w$]*(?:Exception|Error)\b)/.test(x)) return 'e';
  if (/^(\s+at |\s*\.\.\. \d+ more|\t)/.test(x)) return null;
  return x.startsWith('[') ? '' : null;
}

/** Linie logu: { n: numer, t: godzina, k: '' | 'w' | 'e' | 'm' (launcher), x: tekst }; najwyżej max ostatnich. */
function createLog({ max = 20000, now = Date.now, clean = s => s, onLines = () => {} } = {}) {
  const lines = []; let n = 0, tail = '', last = '', lastT = '';
  const add = (x, k, t) => { const l = { n: ++n, t, k, x: x.slice(0, 4000) }; lines.push(l); if (lines.length > max) lines.splice(0, lines.length - max); return l; };
  const gameLine = raw => {
    let x = raw.replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+$/, ''), t = clock(now());
    if (!x) return null;
    // gra sama dopisuje godzinę na początku linii — zostaje jedna
    const m = /^\[(\d\d:\d\d:\d\d)(?:\.\d+)?\]\s*(?=\[)/.exec(x);
    if (m) { t = m[1]; x = x.slice(m[0].length); }
    const k = kindOf(x);
    // ślad wyjątku ma godzinę błędu, do którego należy
    if (m) lastT = t; else if (lastT && (k === null || k === 'e') && !x.startsWith('[')) t = lastT;
    last = k === null ? last : k;
    return add(clean(x), last, t);
  };
  const flush = () => { if (!tail) return; const x = tail; tail = ''; const l = gameLine(x); if (l) onLines([l]); };
  return {
    lines, flush,
    /** Kawałek wyjścia gry: może się urwać w połowie linii — reszta czeka na następny kawałek albo flush. */
    game(chunk) {
      const parts = (tail + String(chunk)).split(/\r?\n/); tail = parts.pop();
      if (tail.length > 20000) { parts.push(tail); tail = ''; }
      const out = parts.map(gameLine).filter(Boolean);
      if (out.length) onLines(out);
    },
    launcher(text) {
      flush();
      const k = /^(Błąd|Nie udało się|Gra zamknięta \(kod (?!0\)))/.test(text) ? 'e' : 'm', out = [];
      for (const x of String(text).split(/\r?\n/)) if (x.trim()) out.push(add(clean(x.trimEnd()), k, clock(now())));
      if (out.length) onLines(out);
    }
  };
}

/** Czy linia pasuje do filtra (all, w, e) i szukanego tekstu. */
const fits = (l, kind, q) => (kind === 'all' || l.k === kind) && (!q || l.x.toLowerCase().includes(q));
const asText = (lines, kind = 'all', q = '') => lines.filter(l => fits(l, kind, String(q).toLowerCase())).map(l => '[' + l.t + '] ' + l.x).join('\n');

module.exports = { createLog, kindOf, fits, asText, clock };
