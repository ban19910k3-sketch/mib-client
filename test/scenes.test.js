const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { sceneArgs, darken } = require('../lib/scenes');

test('sceny w grze: przyciemnienie kolorów bez zmiany przezroczystości', () => {
  assert.deepEqual([...darken(Buffer.from([100, 200, 50, 255, 10, 0, 255, 128]), 0.5)], [50, 100, 25, 255, 5, 0, 128, 128]);
});

test('sceny w grze: pliki dla moda i argument, brak sceny = nic', () => {
  const mibDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mib-scena-')), 'mib'), dir = path.join(__dirname, '..');
  const img = (w, h, tag) => ({ isEmpty: () => false, getSize: () => ({ width: w, height: h }), resize: o => img(o.width, Math.round(h * o.width / w), tag), toPNG: () => Buffer.from(tag + w + 'x' + h), toBitmap: () => Buffer.alloc(w * h * 4, 255) });
  let used = null;
  const nativeImage = { createFromPath: p => { used = p; return img(16, 8, 'pelna'); }, createFromBitmap: (b, s) => { assert.equal(b[0], 77); return img(s.width, s.height, 'ciemna'); } };
  assert.deepEqual(sceneArgs({ id: 'boze', dir, mibDir, nativeImage }), ['-Dmib.scene=boze']);
  assert.equal(used, path.join(dir, 'motywy', 'gra', 'boze.jpg'));
  assert.equal(fs.readFileSync(path.join(mibDir, 'scene.png'), 'utf8'), 'pelna16x8');
  assert.equal(fs.readFileSync(path.join(mibDir, 'scene-load.png'), 'utf8'), 'ciemna8x4');
  for (const id of ['', 'mib', 'custom', 'neon', 'las', '../boze', undefined]) assert.deepEqual(sceneArgs({ id, dir, mibDir, nativeImage }), []);
});
