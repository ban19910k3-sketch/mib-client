// Mniejszy instalator (od 1.2.0, lib/modfetch.js): plik moda z instalatora, z pamięci albo pobrany z wydania i sprawdzony
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const F = require('../lib/modfetch');

test('plik moda: instalator, pobranie z sumą, pamięć, zła suma, brak w spisie', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-mf-')), res = path.join(root, 'res'), cache = path.join(root, 'cache');
  fs.mkdirSync(res);
  const jar = Buffer.from('mod 1.20.1'), name = 'mib-mod-fabric-1.20.1.jar';
  fs.writeFileSync(path.join(res, 'mib-mod-forge-1.8.9.jar'), 'mod 1.8.9');
  fs.writeFileSync(path.join(res, F.MANIFEST), JSON.stringify({ [name]: F.sha256(jar), 'zly.jar': 'x' }));
  const urls = [];
  const fetch = async u => { urls.push(u); return { ok: true, arrayBuffer: async () => jar }; };
  assert.deepEqual(await F.ensureModJar({ jar: 'mib-mod-forge-1.8.9.jar', resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch }), { dir: res, downloaded: false });
  fs.mkdirSync(path.join(cache, '1.1.1'), { recursive: true });
  const r = await F.ensureModJar({ jar: name, resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch });
  assert.deepEqual(r, { dir: path.join(cache, '1.2.0'), downloaded: true });
  assert.equal(urls[0], 'https://github.com/' + F.REPO + '/releases/download/v1.2.0/' + name);
  assert.ok(!fs.existsSync(path.join(cache, '1.1.1')), 'stara wersja launchera sprzątnięta');
  assert.deepEqual(await F.ensureModJar({ jar: name, resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch }), { dir: path.join(cache, '1.2.0'), downloaded: false });
  assert.equal(urls.length, 1, 'drugi raz z pamięci');
  fs.rmSync(path.join(cache, '1.2.0'), { recursive: true, force: true });
  assert.deepEqual(await F.ensureModJar({ jar: name, resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch: async () => ({ ok: true, arrayBuffer: async () => Buffer.from('podmieniony') }) }), { dir: null, error: 'checksum' });
  assert.ok(!fs.existsSync(path.join(cache, '1.2.0', name)), 'zły plik nie trafia na dysk');
  assert.deepEqual(await F.ensureModJar({ jar: name, resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch: async () => { throw new Error('x'); } }), { dir: null, error: 'offline' });
  assert.deepEqual(await F.ensureModJar({ jar: 'mib-mod-fabric-1.19.jar', resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch }), { dir: null, error: 'not_listed' });
  assert.deepEqual(await F.ensureModJar({ jar: '../x.jar', resDir: res, cacheRoot: cache, appVersion: '1.2.0', fetch }), { dir: null, error: 'bad_name' });
  assert.deepEqual(F.readManifest(res), { [name]: F.sha256(jar) }, 'spis bez złych wpisów');
  fs.rmSync(root, { recursive: true, force: true });
});

test('spis z build/mod-manifest.js i pliki w instalatorze', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-mm-'));
  fs.writeFileSync(path.join(d, 'mib-mod-fabric-1.21.11.jar'), 'a');
  fs.writeFileSync(path.join(d, 'mib-dock.jar'), 'b');
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'build', 'mod-manifest.js'), d]);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(d, F.MANIFEST), 'utf8'))), ['mib-mod-fabric-1.21.11.jar']);
  // w instalatorze tylko BUNDLED, spis i agent Docka (package.json build.extraResources)
  const pkg = require('../package.json'), filter = pkg.build.extraResources.find(r => r.from === 'mod-dist').filter;
  for (const f of [...F.BUNDLED, F.MANIFEST, 'mib-dock.jar']) assert.ok(filter.includes(f), 'w instalatorze: ' + f);
  assert.ok(!filter.includes('*.jar'), 'nie wszystkie pliki moda');
  const { TARGETS } = require('../lib/mibmod');
  for (const b of F.BUNDLED) assert.ok(Object.values(TARGETS).some(t => t.jar === b), 'BUNDLED to prawdziwy plik moda: ' + b);
  fs.rmSync(d, { recursive: true, force: true });
});
