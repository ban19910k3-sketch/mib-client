// „Napraw grę” (od 1.2.0): sprawdza pliki pobranej wersji gry (plik gry, biblioteki, zasoby) z sumami SHA-1 z plików
// Mojanga i usuwa uszkodzone — launcher (MCLC) pobierze brakujące przy następnym GRAJ. Zamiast pobierania całej gry od nowa.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sha1File(p) {
  return new Promise((ok, no) => {
    const h = crypto.createHash('sha1'), s = fs.createReadStream(p);
    s.on('error', no); s.on('data', d => h.update(d)); s.on('end', () => ok(h.digest('hex')));
  });
}

// Lista plików do sprawdzenia: [{file, sha1, size?}] z JSON-a wersji (i indeksu zasobów)
function expectedFiles(inst, version, read = p => JSON.parse(fs.readFileSync(p, 'utf8'))) {
  const vj = read(path.join(inst, 'versions', version, version + '.json'));
  const out = [];
  const c = vj.downloads && vj.downloads.client;
  if (c && c.sha1) out.push({ file: path.join(inst, 'versions', version, version + '.jar'), sha1: c.sha1, size: c.size });
  for (const l of vj.libraries || []) {
    const a = l.downloads && l.downloads.artifact;
    if (a && a.path && a.sha1 && !a.path.includes('..')) out.push({ file: path.join(inst, 'libraries', ...a.path.split('/')), sha1: a.sha1, size: a.size });
  }
  const ai = vj.assetIndex && vj.assetIndex.id;
  if (ai && /^[\w.-]+$/.test(ai)) {
    const idxFile = path.join(inst, 'assets', 'indexes', ai + '.json');
    if (vj.assetIndex.sha1) out.push({ file: idxFile, sha1: vj.assetIndex.sha1, size: vj.assetIndex.size });
    let idx = null;
    try { idx = read(idxFile); } catch {}
    const seen = new Set();
    for (const o of Object.values((idx && idx.objects) || {})) {
      const h = o && o.hash;
      if (!/^[0-9a-f]{40}$/.test(h || '') || seen.has(h)) continue;
      seen.add(h);
      out.push({ file: path.join(inst, 'assets', 'objects', h.slice(0, 2), h), sha1: h, size: o.size });
    }
  }
  return out;
}

// { installed: false } albo { installed: true, checked, missing, broken: [usunięte pliki] }
async function verifyGame({ inst, version, onProgress = () => {}, remove = true }) {
  let list;
  try { list = expectedFiles(inst, version); } catch { return { installed: false }; }
  let missing = 0, done = 0;
  const broken = [];
  for (const f of list) {
    done++;
    if (done % 200 === 0) onProgress(Math.round(done / list.length * 100));
    let st;
    try { st = fs.statSync(f.file); } catch { missing++; continue; }
    const bad = (Number.isFinite(f.size) && st.size !== f.size) || (await sha1File(f.file).catch(() => '')) !== f.sha1;
    if (!bad) continue;
    broken.push(f.file);
    if (remove) { try { fs.unlinkSync(f.file); } catch {} }
  }
  onProgress(100);
  return { installed: true, checked: list.length, missing, broken };
}

module.exports = { expectedFiles, verifyGame, sha1File };
