// NeoForge i Quilt dla modów z MiB Hub (od 1.2.0, lib/loaders.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const L = require('../lib/loaders');

test('wersja NeoForge dla wersji gry (Maven NeoForged)', () => {
  const list = ['20.2.3-beta', '20.2.86', '20.2.93', '21.0.167', '21.1.5', '21.1.268', '21.10.1', '21.11.0-beta', '21.11.41-beta', '21.11.42', '21.11.48', '26.1.0.5-beta', '26.1.2.128', '26.1.2.99', '26.3.0.119', '0.25w14craftmine.3-beta'];
  assert.equal(L.neoForgeVersion(list, '1.21.1'), '21.1.268');
  assert.equal(L.neoForgeVersion(list, '1.21'), '21.0.167');
  assert.equal(L.neoForgeVersion(list, '1.21.11'), '21.11.48', 'stabilna przed betą');
  assert.equal(L.neoForgeVersion(list, '1.21.10'), '21.10.1', '21.1 to nie 21.10');
  assert.equal(L.neoForgeVersion(list, '1.20.2'), '20.2.93');
  assert.equal(L.neoForgeVersion(list, '26.1.2'), '26.1.2.128', 'porównanie liczb, nie napisów');
  assert.equal(L.neoForgeVersion(list, '26.1'), '26.1.0.5-beta', 'tylko beta: beta');
  assert.equal(L.neoForgeVersion(list, '26.3'), '26.3.0.119');
  assert.equal(L.neoForgeVersion(list, '1.20.1'), null, 'NeoForge od 1.20.2');
  assert.equal(L.neoForgeVersion(list, '1.8.9'), null);
  assert.equal(L.neoPrefix('1.21'), '21.0.');
  assert.equal(L.neoPrefix('26.1.2'), '26.1.2.');
});

test('zgodność loaderów i pytania do Modrinth', () => {
  assert.ok(L.fits('quilt', 'fabric'), 'Quilt ładuje mody Fabric');
  assert.ok(!L.fits('fabric', 'quilt'));
  assert.ok(!L.fits('forge', 'neoforge'));
  assert.ok(L.fits(null, 'neoforge'));
  assert.ok(!L.fits(null, 'liteloader'));
  assert.deepEqual(L.queryLoaders('quilt'), ['quilt', 'fabric']);
  assert.deepEqual(L.queryLoaders(null), ['fabric', 'forge', 'quilt', 'neoforge']);
});

test('Quilt: najnowszy stabilny, profil wersji, bez sieci wcześniej pobrany', async () => {
  assert.equal(L.quiltLoaderVersion([{ loader: { version: '0.30.0-beta.1' } }, { loader: { version: '0.29.2' } }]), '0.29.2');
  assert.equal(L.quiltLoaderVersion([{ loader: { version: '0.30.0-beta.1' } }]), '0.30.0-beta.1');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-quilt-'));
  const fetch = async u => ({ json: async () => (/\/profile\/json$/.test(u) ? { id: 'quilt-loader-0.29.2-1.21.1', inheritsFrom: '1.21.1' } : [{ loader: { version: '0.29.2' } }]) });
  assert.equal(await L.ensureQuilt({ root, mc: '1.21.1', fetch }), 'quilt-loader-0.29.2-1.21.1');
  assert.ok(fs.existsSync(path.join(root, 'versions', 'quilt-loader-0.29.2-1.21.1', 'quilt-loader-0.29.2-1.21.1.json')));
  assert.equal(await L.ensureQuilt({ root, mc: '1.21.1', fetch: async () => { throw new Error('offline'); } }), 'quilt-loader-0.29.2-1.21.1');
  await assert.rejects(L.ensureQuilt({ root, mc: '1.20.1', fetch: async () => { throw new Error('offline'); } }), /offline/);
  fs.rmSync(root, { recursive: true, force: true });
});
