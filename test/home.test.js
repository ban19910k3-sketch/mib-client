// Strona główna (1.2.0): lib/home.js — status Mojanga, miejsce na dysku, „Wyczyść stare pliki”, ostatni zrzut, foldery
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const H = require('../lib/home');

const fakeFetch = map => async url => { const s = map(url); if (s instanceof Error) throw s; return { status: s }; };

test('mojangStatus: działa, awaria jednej usługi, brak internetu', async () => {
  assert.deepEqual(await H.mojangStatus({ fetch: fakeFetch(u => (/xboxlive|minecraftservices/.test(u) ? 401 : 200)) }), { online: true, down: [] });
  assert.deepEqual(await H.mojangStatus({ fetch: fakeFetch(u => (/sessionserver/.test(u) ? 503 : 200)) }), { online: true, down: ['session'] });
  assert.deepEqual(await H.mojangStatus({ fetch: fakeFetch(u => (/modrinth/.test(u) ? 200 : new Error('ECONNRESET'))) }), { online: true, down: ['xbox', 'services', 'session'] });
  assert.deepEqual(await H.mojangStatus({ fetch: fakeFetch(() => new Error('ENOTFOUND')) }), { online: false, down: [] });
});

test('needBytes i freeBytes', () => {
  const MB = 1024 * 1024;
  assert.equal(H.needBytes({ installed: false, java: false }), 1150 * MB);
  assert.equal(H.needBytes({ installed: true, java: true }), 200 * MB);
  const f = H.freeBytes(path.join(os.tmpdir(), 'nie', 'ma', 'takiego', 'folderu'));
  assert.ok(Number.isFinite(f) && f > 0);
});

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-clean-')), inst = path.join(root, 'instances'), java = path.join(root, 'java');
  const put = (p, n) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(n)); };
  put(path.join(inst, '1.8.9', 'versions', '1.8.9', '1.8.9.jar'), 1000);
  put(path.join(inst, '1.8.9', 'versions', '1.8.9', '1.8.9.json'), 10);
  put(path.join(inst, '1.8.9', 'assets', 'objects', 'ab', 'abc'), 500);
  put(path.join(inst, '1.8.9', 'logs', 'latest.log'), 20);
  put(path.join(inst, '1.8.9', 'saves', 'Świat', 'level.dat'), 300);
  put(path.join(inst, '1.8.9', 'mods', 'mod.jar'), 300);
  put(path.join(inst, '1.8.9', 'screenshots', 'a.png'), 30);
  put(path.join(inst, '1.21.11', 'libraries', 'x.jar'), 2000);
  put(path.join(inst, '1.21.11', 'screenshots', 'b.png'), 30);
  put(path.join(inst, '1.21.11', 'options.txt'), 5);
  put(path.join(java, '21', 'jdk', 'bin', 'java'), 4000);
  put(path.join(java, 'tmp', 'x'), 1);
  return { root, inst, java };
}

test('cleanList: tylko pliki do ponownego pobrania i Java', async () => {
  const t = tree();
  const l = await H.cleanList({ instancesDir: t.inst, javaDir: t.java });
  const v189 = l.find(x => x.id === '1.8.9'), v121 = l.find(x => x.id === '1.21.11'), j = l.find(x => x.kind === 'java');
  assert.equal(v189.size, 1530, 'wersja: versions + assets + logs, bez światów, modów i zrzutów');
  assert.equal(v121.size, 2000);
  assert.ok(v189.last > 0);
  assert.deepEqual([j.id, j.size], ['21', 4000]);
  assert.equal(l.length, 3, 'folder Javy o dziwnej nazwie pominięty');
});

test('cleanRun: światy, mody i zrzuty zostają; zła nazwa i wersja w grze pominięte', async () => {
  const t = tree();
  const freed = await H.cleanRun({ instancesDir: t.inst, javaDir: t.java, busy: ['1.21.11'],
    items: [{ kind: 'version', id: '1.8.9' }, { kind: 'version', id: '1.21.11' }, { kind: 'version', id: '../..' }, { kind: 'java', id: '21' }, { kind: 'java', id: 'tmp' }, null] });
  assert.equal(freed, 1530 + 4000);
  for (const keep of ['saves/Świat/level.dat', 'mods/mod.jar', 'screenshots/a.png']) assert.ok(fs.existsSync(path.join(t.inst, '1.8.9', keep)), keep);
  for (const gone of ['versions', 'assets', 'logs']) assert.ok(!fs.existsSync(path.join(t.inst, '1.8.9', gone)), gone);
  assert.ok(fs.existsSync(path.join(t.inst, '1.21.11', 'libraries', 'x.jar')), 'wersja w grze zostaje');
  assert.ok(!fs.existsSync(path.join(t.java, '21')) && fs.existsSync(path.join(t.java, 'tmp')));
  assert.ok(fs.existsSync(t.root));
});

test('latestShot i folderOf', () => {
  const t = tree();
  const old = new Date(Date.now() - 86400000);
  fs.utimesSync(path.join(t.inst, '1.8.9', 'screenshots', 'a.png'), old, old);
  const b = H.latestShot(t.inst);
  assert.equal(b.version, '1.21.11');
  assert.equal(path.basename(b.file), 'b.png');
  assert.equal(H.latestShot(path.join(t.root, 'brak')), null);
  assert.equal(H.folderOf('screenshots', { root: '/g', version: '1.8.9' }), path.join('/g', 'instances', '1.8.9', 'screenshots'));
  assert.equal(H.folderOf('game', { root: '/g', version: null }), '/g');
  assert.equal(H.folderOf('mods', { root: '/g', version: '../x' }), null);
  assert.equal(H.folderOf('etc', { root: '/g', version: '1.8.9' }), null);
});

test('ikona i kolor wersji (pomysł „Ikona instancji”, lib/profile.js verLooks)', () => {
  const P = require('../lib/profile');
  assert.deepEqual(P.verLooks({ '1.21.11': { i: 'sword', c: 'red' }, '1.8.9': { i: 'nope', c: 'blue' }, '../x': { i: 'sword' }, '26.1': { i: 'x', c: 'y' }, '1.20.1': null }),
    { '1.21.11': { i: 'sword', c: 'red' }, '1.8.9': { c: 'blue' } });
  assert.deepEqual(P.verLooks('zły'), {});
  assert.deepEqual(P.verLooks([1, 2]), {});
  assert.deepEqual(P.verLooks({ '1.21': { i: 'toString' } }), {}, 'tylko własne ikony, nie z prototypu');
  assert.match(P.verIconPath('heart'), /^M4 4h6v2h-6z/);
  assert.equal(P.verIconPath('nope'), '');
  for (const [k, rects] of Object.entries(P.VER_ICONS)) for (const [x, y, w, h] of rects) assert.ok(x >= 0 && y >= 0 && x + w <= 12 && y + h <= 12, 'ikona ' + k + ' w siatce 12×12');
  for (const c of Object.values(P.VER_COLORS)) assert.match(c, /^#[0-9a-f]{6}$/);
});
