'use strict';
// Okno konsoli (od 1.4.0): podział logów na linie, rodzaje, kopiowanie, RAM i procesor, słownik angielski okna
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { createLog, kindOf, asText } = require('../lib/console'), stat = require('../lib/procstat');

test('linie gry: urwane kawałki, jedna godzina, ostrzeżenia i błędy ze śladem wyjątku', () => {
  const got = [], log = createLog({ now: () => new Date(2027, 0, 1, 19, 2, 3).getTime(), clean: s => s.replace(/tajne/g, '[token]'), onLines: l => got.push(...l) });
  log.launcher('Uruchamianie 1.21.11…');
  log.game('[19:02:05] [main/INFO]: Loading taj'); assert.equal(got.length, 1, 'urwana linia czeka');
  log.game('ne\r\n[19:02:06] [Worker-1/WARN]: brak dźwięku\n[19:02:07] [Render thread/ERROR]: Reported exception\njava.lang.NullPointerException: x\n\tat a.b.C(D.java:1)\n[19:02:08] [main/INFO]: dalej\nzwykły tekst');
  log.flush();
  assert.deepEqual(got.map(l => [l.t, l.k, l.x]), [['19:02:03', 'm', 'Uruchamianie 1.21.11…'], ['19:02:05', '', '[main/INFO]: Loading [token]'], ['19:02:06', 'w', '[Worker-1/WARN]: brak dźwięku'],
    ['19:02:07', 'e', '[Render thread/ERROR]: Reported exception'], ['19:02:07', 'e', 'java.lang.NullPointerException: x'], ['19:02:07', 'e', '\tat a.b.C(D.java:1)'], ['19:02:08', '', '[main/INFO]: dalej'], ['19:02:08', '', 'zwykły tekst']]);
  assert.deepEqual(got.map(l => l.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  log.launcher('Gra zamknięta (kod 0)'); log.launcher('Gra zamknięta (kod -1)');
  assert.deepEqual(got.slice(-2).map(l => l.k), ['m', 'e']);
  assert.equal(asText(log.lines, 'w'), '[19:02:06] [Worker-1/WARN]: brak dźwięku');
  assert.equal(asText(log.lines, 'all', 'LOADING').split('\n').length, 1);
});
test('linie: limit najstarszych, rodzaje z 1.8.9 i Forge', () => {
  const log = createLog({ max: 100 });
  for (let i = 0; i < 250; i++) log.game('[main/INFO]: ' + i + '\n');
  assert.equal(log.lines.length, 100); assert.equal(log.lines[0].n, 151);
  assert.equal(kindOf('[Client thread/WARN]: x'), 'w'); assert.equal(kindOf('[Client thread/ERROR] [FML]: x'), 'e'); assert.equal(kindOf('[CHAT] hej'), ''); assert.equal(kindOf('Caused by: x'), 'e'); assert.equal(kindOf('   at x'), null);
});
test('RAM i procesor: /proc, ps, procent wszystkich rdzeni', () => {
  const f = Array(50).fill('0'); f[11] = '250'; f[12] = '50';
  assert.deepEqual(stat.parseProc('12 (java (x)) ' + f.join(' '), '9 1000 3'), { cpu: 3000, ram: 4096000 });
  assert.deepEqual(stat.parsePs(' 2048 1:02:03\n'), { ram: 2097152, cpu: 3723000 });
  assert.deepEqual(stat.parsePs(' 2048 2:03.50'), { ram: 2097152, cpu: 123500 }); assert.equal(stat.parsePs(''), null);
  assert.equal(stat.cpuPercent({ cpu: 0, at: 0 }, { cpu: 4000, at: 2000 }, 8), 25); assert.equal(stat.cpuPercent({ cpu: 0, at: 5 }, { cpu: 9, at: 5 }, 8), 0);
});
test('RAM prawdziwego procesu na tym systemie', { timeout: 30000 }, async () => {
  let stop; const v = await new Promise(r => { stop = stat.watch(process.pid, r, { every: 300 }); }); stop();
  assert.ok(v.ram > 10e6 && v.ram < 20e9, 'RAM ' + v.ram);
});
test('okno konsoli ma angielskie napisy', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'console.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'console.html'), 'utf8');
  const en = new Set([...js.slice(js.indexOf('const EN'), js.indexOf('let lang')).matchAll(/'([^']+)': '/g)].map(m => m[1]));
  const phases = [...js.slice(js.indexOf('const PHASE'), js.indexOf('function top5')).matchAll(/\['([^']+)'/g)].map(m => m[1]);
  const used = [...html.matchAll(/data-(?:t|tt|p|l)="([^"]+)"/g), ...js.matchAll(/\b(?:tr|say)\([^'()]*(?:\('c-\w+'\), )?'([^']+)'/g)].map(m => m[1]).concat(phases);
  assert.ok(phases.length === 7 && used.length > 25);
  assert.deepEqual(used.filter(t => !en.has(t)), []);
});
