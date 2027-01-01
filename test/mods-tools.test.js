// Etap 2 (1.2.0): wspólne ustawienia gry (lib/options.js), kopie i cofanie modów, konflikty, przenoszenie (lib/modtools.js),
// sprawdzanie plików gry (lib/gamefiles.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const O = require('../lib/options');
const T = require('../lib/modtools');
const G = require('../lib/gamefiles');
const AdmZip = require('adm-zip');

test('options: rodzina klawiszy i język według wersji', () => {
  assert.equal(O.family('1.8.9'), 'lwjgl2');
  assert.equal(O.family('1.12.2'), 'lwjgl2');
  assert.equal(O.family('1.13'), 'glfw');
  assert.equal(O.family('26.1'), 'glfw');
  assert.equal(O.langFor('1.8.9', 'pl_pl'), 'pl_PL');
  assert.equal(O.langFor('1.12.2', 'pl_PL'), 'pl_pl');
  assert.equal(O.langFor('1.21.11', 'en_US'), 'en_us');
});

test('options: capture → mergeShared → apply między wersjami', () => {
  const v121 = 'version:3953\nfov:0.25\nmouseSensitivity:0.7\nlang:pl_pl\nkey_key.forward:key.keyboard.w\nkey_key.jump:key.keyboard.space\nrenderDistance:12\nsoundCategory_master:0.6\nresourcePacks:["vanilla"]\n';
  let shared = O.mergeShared(null, O.capture(v121, '1.21.11'));
  assert.equal(shared.common.fov, '0.25');
  assert.equal(shared.keys.glfw['key_key.forward'], 'key.keyboard.w');
  assert.equal(shared.common.resourcePacks, undefined, 'paczki zasobów nie są wspólne');
  // 1.8.9: klawisze LWJGL 2 zostają swoje, wspólne wartości przechodzą, język z wielką literą kraju
  const v189 = 'fov:0.0\nmouseSensitivity:0.5\nlang:en_US\nkey_key.forward:17\nrenderDistance:8\n';
  const out = O.apply(v189, shared, '1.8.9');
  assert.match(out, /^fov:0\.25$/m);
  assert.match(out, /^mouseSensitivity:0\.7$/m);
  assert.match(out, /^lang:pl_PL$/m);
  assert.match(out, /^key_key\.forward:17$/m, 'klawisze innej rodziny bez zmian');
  assert.match(out, /^renderDistance:12$/m);
  assert.match(out, /^soundCategory_master:0\.6$/m, 'dopisany brakujący wspólny');
  // zapis z 1.8.9 dokłada klawisze LWJGL 2 i nie kasuje GLFW
  shared = O.mergeShared(shared, O.capture('key_key.forward:200\nfov:0.1\n', '1.8.9'));
  assert.equal(shared.keys.lwjgl2['key_key.forward'], '200');
  assert.equal(shared.keys.glfw['key_key.forward'], 'key.keyboard.w');
  assert.equal(shared.common.fov, '0.1');
  assert.equal(O.apply('x:1\n', null, '1.8.9'), 'x:1\n');
});

test('options: copyFor bez klawiszy innej rodziny', () => {
  const t = 'version:3953\nlang:pl_pl\nkey_key.forward:key.keyboard.w\nfov:0.2\n';
  assert.equal(O.copyFor(t, '1.21.11', '1.8.9'), 'version:3953\nlang:pl_PL\nfov:0.2\n');
  assert.equal(O.copyFor(t, '1.21.11', '1.20.1'), t);
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mib-mt-'));
function jar(id, version, extra = {}) {
  const z = new AdmZip();
  z.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id, version, name: id, ...extra })));
  return z.toBuffer();
}

test('kopie modów: zapis, najwyżej 3, przywrócenie', () => {
  const d = tmp(), mods = path.join(d, 'mods'), bk = path.join(d, 'mods-backups');
  fs.mkdirSync(mods);
  fs.writeFileSync(path.join(mods, 'a.jar'), jar('a', '1.0'));
  fs.writeFileSync(path.join(mods, 'b.jar.disabled'), jar('b', '1.0'));
  fs.writeFileSync(path.join(mods, 'mib-client-mod.jar'), 'mib');
  const s1 = T.snapshotMods(mods, bk, { now: new Date('2026-12-01T10:00:00Z') });
  assert.deepEqual(s1, { id: '2026-12-01-10-00-00', count: 2 });
  for (const h of ['11', '12', '13']) T.snapshotMods(mods, bk, { now: new Date('2026-12-01T' + h + ':00:00Z') });
  const l = T.listSnapshots(bk);
  assert.deepEqual(l.map(x => x.id), ['2026-12-01-13-00-00', '2026-12-01-12-00-00', '2026-12-01-11-00-00'], 'najwyżej 3, najnowsza pierwsza');
  fs.unlinkSync(path.join(mods, 'a.jar'));
  fs.writeFileSync(path.join(mods, 'c.jar'), jar('c', '1.0'));
  assert.equal(T.restoreSnapshot(mods, bk, l[0].id), 2);
  assert.deepEqual(fs.readdirSync(mods).sort(), ['a.jar', 'b.jar.disabled', 'mib-client-mod.jar']);
  assert.equal(T.restoreSnapshot(mods, bk, '../x'), 0);
  assert.equal(T.snapshotMods(path.join(d, 'brak'), bk), null);
});

test('cofnięcie aktualizacji jednego moda', () => {
  const d = tmp(), mods = path.join(d, 'mods'), old = path.join(d, 'mods-old');
  fs.mkdirSync(mods);
  fs.writeFileSync(path.join(mods, 'sodium-0.5.jar'), 'stary');
  assert.ok(T.keepOld(mods, old, 'sodium-0.5.jar'));
  fs.unlinkSync(path.join(mods, 'sodium-0.5.jar'));
  fs.writeFileSync(path.join(mods, 'sodium-0.6.jar'), 'nowy');
  const next = T.rollback(mods, old, { 'sodium-0.6.jar': 'sodium-0.5.jar', 'x.jar': 'y.jar' }, 'sodium-0.6.jar');
  assert.deepEqual(next, { 'x.jar': 'y.jar' });
  assert.deepEqual(fs.readdirSync(mods), ['sodium-0.5.jar']);
  assert.equal(fs.readFileSync(path.join(mods, 'sodium-0.5.jar'), 'utf8'), 'stary');
  assert.equal(T.rollback(mods, old, { 'a.jar': '../../etc.jar' }, 'a.jar'), null);
  assert.equal(T.rollback(mods, old, {}, 'sodium-0.5.jar'), null);
  assert.equal(T.keepOld(mods, old, '../x.jar'), false);
});

test('znane konflikty', () => {
  const inst = [{ id: 'sodium', file: 'sodium.jar', on: true }, { id: 'lithium', file: 'l.jar', on: true }, { id: 'iris', file: 'i.jar', on: false }];
  assert.deepEqual(T.knownConflicts('vulkanmod', inst).map(x => x.name), ['Sodium']);
  assert.deepEqual(T.knownConflicts('canvas-renderer', inst).map(x => x.id), ['sodium']);
  assert.deepEqual(T.knownConflicts('sodium', inst), [], 'ten sam mod to nie konflikt');
  assert.deepEqual(T.knownConflicts('canary', inst).map(x => x.id), ['lithium']);
  assert.deepEqual(T.knownConflicts('oculus', inst), [], 'wyłączony mod się nie liczy');
  assert.deepEqual(T.knownConflicts('jei', inst), []);
});

test('przeniesienie modów: które mają wersję dla nowej gry', async () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'zoomify.jar'), jar('zoomify', '2.0'));
  fs.writeFileSync(path.join(d, 'stary.jar'), jar('starymod', '1.0'));
  fs.writeFileSync(path.join(d, 'sodium.jar'), jar('sodium', '0.6'));
  fs.writeFileSync(path.join(d, 'off.jar.disabled'), jar('off', '1.0'));
  const sha = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(d, f))).digest('hex');
  let sent = null;
  const fetch = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ [sha('zoomify.jar')]: { id: 'v1', game_versions: ['1.21.11'], files: [] }, [sha('stary.jar')]: { id: 'v0', game_versions: ['1.21.10'], files: [] } }) }; };
  const p = await T.migratePlan({ fromDir: d, gv: '1.21.11', loader: 'fabric', fetch });
  assert.equal(p.total, 2, 'bez modów MiB (sodium) i wyłączonych');
  assert.deepEqual(p.ok.map(x => x.id), ['zoomify']);
  assert.deepEqual(p.missing.map(x => x.id), ['starymod'], 'wersja dla innej gry = brak');
  assert.deepEqual(sent.game_versions, ['1.21.11']);
  assert.deepEqual(sent.loaders, ['fabric']);
});

test('gamefiles: sprawdzenie sum i usunięcie uszkodzonych', async () => {
  const inst = tmp(), v = '1.8.9';
  const put = (rel, data) => { const p = path.join(inst, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return crypto.createHash('sha1').update(data).digest('hex'); };
  const client = put('versions/1.8.9/1.8.9.jar', 'gra');
  const lib = put('libraries/org/x/1.0/x-1.0.jar', 'lib');
  const objGood = Buffer.from('dźwięk'), hGood = crypto.createHash('sha1').update(objGood).digest('hex');
  put('assets/objects/' + hGood.slice(0, 2) + '/' + hGood, objGood);
  const hBad = crypto.createHash('sha1').update('obrazek').digest('hex');
  put('assets/objects/' + hBad.slice(0, 2) + '/' + hBad, 'zepsuty');
  const hMiss = crypto.createHash('sha1').update('brak').digest('hex');
  const idx = JSON.stringify({ objects: { 'a.ogg': { hash: hGood, size: objGood.length }, 'b.png': { hash: hBad, size: 7 }, 'c.png': { hash: hMiss, size: 4 } } });
  const idxSha = put('assets/indexes/1.8.json', idx);
  put('versions/1.8.9/1.8.9.json', JSON.stringify({ downloads: { client: { sha1: client, size: 3 } }, assetIndex: { id: '1.8', sha1: idxSha, size: Buffer.byteLength(idx) },
    libraries: [{ downloads: { artifact: { path: 'org/x/1.0/x-1.0.jar', sha1: lib, size: 3 } } }, { downloads: { artifact: { path: '../../evil.jar', sha1: lib } } }] }));
  const r = await G.verifyGame({ inst, version: v });
  assert.equal(r.installed, true);
  assert.equal(r.checked, 6, 'gra, biblioteka, indeks i 3 zasoby (ścieżka z „..” pominięta)');
  assert.equal(r.missing, 1);
  assert.deepEqual(r.broken.map(f => path.basename(f)), [hBad]);
  assert.ok(!fs.existsSync(r.broken[0]), 'uszkodzony usunięty');
  assert.deepEqual(await G.verifyGame({ inst, version: '1.12.2' }), { installed: false });
});

// ===== Etap 6 (1.2.0): zdalna lista złych modów i id modów starego Forge z mcmod.info =====
test('modMeta: stary Forge z mcmod.info (lista i modList, wersja ${version} = nieznana)', () => {
  const M = require('../lib/mibmod');
  const z = new AdmZip(); z.addFile('mcmod.info', Buffer.from(JSON.stringify([{ modid: 'OptiFine', version: '1.8.9_HD_U_M5' }])));
  assert.deepEqual(M.modMeta(z.toBuffer()), { loader: 'forge', id: 'optifine', version: '1.8.9_HD_U_M5' });
  const y = new AdmZip(); y.addFile('mcmod.info', Buffer.from(JSON.stringify({ modListVersion: 2, modList: [{ modid: 'keystrokes', version: '${version}' }] })));
  assert.deepEqual(M.modMeta(y.toBuffer()), { loader: 'forge', id: 'keystrokes', version: '' });
});

test('złe mody: reguły z bazy, wersja gry, wersje moda poniżej, wyłączanie przed GRAJ', () => {
  const rules = T.cleanRules([
    { mod_id: 'zlymod', game: null, below: null, reason: 'Kradnie konta' },
    { mod_id: 'sodium', game: '1.21', below: '0.6.0', reason: 'Wysypuje grę' },
    { mod_id: 'ZLE ID', reason: 'x' }, null, { mod_id: 'iris', game: '1.2x', reason: 'zła wersja gry pominięta' },
  ]);
  assert.equal(rules.length, 3);
  assert.equal(rules[2].game, null, 'zła wersja gry = każda');
  assert.equal(T.badRule(rules, { id: 'ZlyMod', version: '9.9' }, '1.8.9').reason, 'Kradnie konta', 'id bez wielkości liter, każda wersja');
  assert.ok(T.badRule(rules, { id: 'sodium', version: '0.5.8+mc1.21.1' }, '1.21.1'), '1.21 obejmuje 1.21.1');
  assert.equal(T.badRule(rules, { id: 'sodium', version: '0.6.13+mc1.21.11' }, '1.21.11'), null, 'nowsza wersja moda dobra');
  assert.equal(T.badRule(rules, { id: 'sodium', version: '0.5.8' }, '1.20.1'), null, 'inna wersja gry');
  assert.equal(T.badRule(rules, { id: 'sodium', version: '0.5.8' }, '1.210'), null, '1.210 to nie 1.21.x');
  assert.equal(T.badRule(rules, { id: 'sodium', version: '' }, '1.21'), null, 'nieznana wersja moda nie pasuje do „poniżej”');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-bad-'));
  fs.writeFileSync(path.join(dir, 'zly.jar'), jar('zlymod', '1.0.0'));
  fs.writeFileSync(path.join(dir, 'sodium.jar'), jar('sodium', '0.5.8+mc1.21.1'));
  fs.writeFileSync(path.join(dir, 'lithium.jar'), jar('lithium', '0.14.0'));
  fs.writeFileSync(path.join(dir, 'fabric-api.jar'), jar('fabric-api', '0.1.0'));
  // Fabric API dodane przez MiB (ours) jest usuwane — MiB pobierze je od nowa w wersji spoza listy
  const off = T.disableBad(dir, '1.21.1', [...rules, { mod_id: 'fabric-api', below: '0.2.0', reason: 'Wysypuje mod MiB' }], { ours: ['fabric-api.jar'] });
  assert.deepEqual(off.map(o => o.id + ':' + o.removed).sort(), ['fabric-api:true', 'sodium:false', 'zlymod:false']);
  assert.ok(fs.existsSync(path.join(dir, 'zly.jar.disabled')) && fs.existsSync(path.join(dir, 'sodium.jar.disabled')) && fs.existsSync(path.join(dir, 'lithium.jar')));
  assert.ok(!fs.existsSync(path.join(dir, 'fabric-api.jar')) && !fs.existsSync(path.join(dir, 'fabric-api.jar.disabled')));
  assert.deepEqual(T.disableBad(dir, '1.21.1', rules), [], 'już wyłączone nie liczą się drugi raz');
  assert.deepEqual(T.disableBad(dir, '1.21.1', []), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('złe mody: instalacja z Modrinth pomija złą wersję i bierze starszą', async () => {
  const M = require('../lib/mibmod');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-badinst-'));
  const files = { 'sodium-0.7.0.jar': jar('sodium', '0.7.0'), 'sodium-0.6.9.jar': jar('sodium', '0.6.9') };
  const cand = n => ({ id: n, game_versions: ['1.21.11'], dependencies: [], files: [{ primary: true, filename: n, url: 'https://cdn.modrinth.com/' + n }] });
  const fetch = async u => ({ arrayBuffer: async () => files[u.split('/').pop()] });
  M.setBadRules([{ mod_id: 'sodium', game: '1.21', below: '0.7.1', reason: 'zepsuta' }]);
  try {
    const done = []; done.gv = '1.21.11'; done.loader = 'fabric';
    assert.equal(await M.installFirstFit({ candidates: [cand('sodium-0.7.0.jar')], dest: dir, done, mr: async () => [], fetch }), null);
    assert.match(done.why, /na liście złych modów MiB \(zepsuta\)/);
    M.setBadRules([{ mod_id: 'sodium', game: null, below: '0.7.0', reason: 'tylko stare' }]);
    const d2 = []; d2.gv = '1.21.11'; d2.loader = 'fabric';
    assert.equal(await M.installFirstFit({ candidates: [cand('sodium-0.6.9.jar'), cand('sodium-0.7.0.jar')], dest: dir, done: d2, mr: async () => [], fetch }), 'sodium-0.7.0.jar', 'stara pominięta, nowa dobra');
  } finally { M.setBadRules([]); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tune: grafika dobrana do komputera zmienia tylko klucze znane tej wersji gry', () => {
  const t = 'version:4325\nrenderDistance:12\nmaxFps:120\ngraphicsMode:1\nfov:0.0\n';
  assert.equal(O.tune(t, { renderDistance: '8', maxFps: '260', graphicsMode: '0', fancyGraphics: 'false', particles: '1' }), 'version:4325\nrenderDistance:8\nmaxFps:260\ngraphicsMode:0\nfov:0.0\n');
  assert.equal(O.tune(t, null), t);
});
