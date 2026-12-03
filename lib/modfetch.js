// Mniejszy instalator (od 1.2.0): w instalatorze jest mod MiB tylko dla najczęściej granych wersji gry (BUNDLED) i spis
// wszystkich plików moda z sumami SHA-256 (resources/mod/mib-mods.json, build/mod-manifest.js). Plik moda dla innej wersji
// launcher pobiera przy pierwszym GRAJ z wydania na GitHubie tej samej wersji launchera (v<wersja>/<plik>) do
// <dane launchera>/mod-cache/<wersja>/ i sprawdza sumę ze spisu — plik z inną sumą jest odrzucany. Bez Electrona — testy
// w test/modfetch.test.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'ban19910k3-sketch/mib-client';
const MANIFEST = 'mib-mods.json';
// w instalatorze (package.json build.extraResources filter — te same nazwy)
const BUNDLED = ['mib-mod-forge-1.8.9.jar', 'mib-mod-fabric-1.21.11.jar'];
const JAR_RE = /^mib-mod-(fabric|forge)-[\d.]+\.jar$/;

// Spis z instalatora: { "<plik>": "<sha256>" } albo {} (tryb deweloperski albo stary instalator)
function readManifest(resDir, fsx = fs) {
  try {
    const j = JSON.parse(fsx.readFileSync(path.join(resDir, MANIFEST), 'utf8'));
    return j && typeof j === 'object' ? Object.fromEntries(Object.entries(j).filter(([f, h]) => JAR_RE.test(f) && /^[0-9a-f]{64}$/.test(h))) : {};
  } catch { return {}; }
}

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const assetUrl = (version, jar) => 'https://github.com/' + REPO + '/releases/download/v' + version + '/' + jar;

// Folder z plikiem moda: instalator, gdy go ma; inaczej pamięć podręczna (pobrany wcześniej, suma się zgadza) albo pobranie.
// Zwraca { dir, downloaded } albo { dir: null, error } (brak w spisie, brak sieci, zła suma).
async function ensureModJar({ jar, resDir, cacheRoot, appVersion, fetch, fs: fsx = fs, log = () => {} }) {
  if (!JAR_RE.test(String(jar || ''))) return { dir: null, error: 'bad_name' };
  if (fsx.existsSync(path.join(resDir, jar))) return { dir: resDir, downloaded: false };
  const want = readManifest(resDir, fsx)[jar];
  if (!want) return { dir: null, error: 'not_listed' };
  const dir = path.join(cacheRoot, appVersion), file = path.join(dir, jar);
  try { if (sha256(fsx.readFileSync(file)) === want) return { dir, downloaded: false }; } catch {}
  log('Pobieranie moda MiB dla tej wersji gry…');
  let buf;
  try {
    const r = await fetch(assetUrl(appVersion, jar), { redirect: 'follow' });
    if (!r.ok) return { dir: null, error: 'http_' + r.status };
    buf = Buffer.from(await r.arrayBuffer());
  } catch (e) { return { dir: null, error: 'offline' }; }
  if (sha256(buf) !== want) return { dir: null, error: 'checksum' };
  fsx.mkdirSync(dir, { recursive: true });
  fsx.writeFileSync(file + '.tmp', buf);
  fsx.renameSync(file + '.tmp', file);
  // pliki ze starszych wersji launchera nie są już potrzebne
  try { for (const v of fsx.readdirSync(cacheRoot)) if (v !== appVersion) fsx.rmSync(path.join(cacheRoot, v), { recursive: true, force: true }); } catch {}
  return { dir, downloaded: true };
}

module.exports = { REPO, MANIFEST, BUNDLED, JAR_RE, readManifest, assetUrl, ensureModJar, sha256 };
