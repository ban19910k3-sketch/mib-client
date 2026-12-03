// NeoForge i Quilt dla modów z MiB Hub (od 1.2.0) obok Fabric i Forge. NeoForge (od Minecrafta 1.20.2) uruchamia MCLC jak
// nowy Forge (instalator przez ForgeWrapper), Quilt — jak Fabric (profil wersji z meta.quiltmc.org; mody Fabric też działają).
// Mod MiB jest na Fabric, więc w instalacji z NeoForge albo Quilt gra startuje bez niego (planMod: loader_conflict).
const fs = require('fs');
const path = require('path');

const LOADERS = ['fabric', 'forge', 'quilt', 'neoforge'];
const NAMES = { fabric: 'Fabric', forge: 'Forge', quilt: 'Quilt', neoforge: 'NeoForge' };

// Czy mod na `loader` zadziała w instalacji z `cur` (Quilt ładuje też mody Fabric)
const fits = (cur, loader) => !!loader && (cur ? cur === loader || (cur === 'quilt' && loader === 'fabric') : LOADERS.includes(loader));
// Loadery wersji z Modrinth, o które pytać dla instalacji z `cur` (null = każdy obsługiwany)
const queryLoaders = cur => (!cur ? LOADERS : cur === 'quilt' ? ['quilt', 'fabric'] : [cur]);

// Początek numeru NeoForge dla wersji gry: 1.21.1 → „21.1.”, 1.21 → „21.0.”, 26.1 → „26.1.0.”, 26.1.2 → „26.1.2.”
function neoPrefix(mc) {
  let m = /^1\.(\d+)(?:\.(\d+))?$/.exec(String(mc));
  if (m) return m[1] + '.' + (m[2] || '0') + '.';
  m = /^(\d{2,})\.(\d+)(?:\.(\d+))?$/.exec(String(mc));
  if (m) return m[1] + '.' + m[2] + '.' + (m[3] || '0') + '.';
  return null;
}
const numCmp = (a, b) => {
  const x = a.split(/[.-]/).map(n => parseInt(n, 10) || 0), y = b.split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
};
// Najnowsza wersja NeoForge dla wersji gry z listy Mavena (stabilna, a gdy jej nie ma — beta) albo null
function neoForgeVersion(list, mc) {
  const p = neoPrefix(mc);
  if (!p || (/^1\./.test(mc) && numCmp(mc.slice(2), '20.2') < 0)) return null; // NeoForge od 1.20.2
  const all = (Array.isArray(list) ? list : []).filter(v => typeof v === 'string' && v.startsWith(p) && /^\d/.test(v.slice(p.length)));
  const stable = all.filter(v => !/alpha|beta|rc/i.test(v));
  const pick = (stable.length ? stable : all).sort(numCmp);
  return pick.length ? pick[pick.length - 1] : null;
}

// Instalator NeoForge (w <folder gry>/forge-cache, jak Forge); MCLC uruchamia go przez ForgeWrapper
async function neoForgeInstaller({ root, mc, fetch, fsx = fs }) {
  const j = await (await fetch('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge')).json();
  const v = neoForgeVersion(j && j.versions, mc);
  if (!v) throw new Error('NeoForge nie obsługuje wersji ' + mc);
  const f = path.join(root, 'forge-cache', 'neoforge-' + v + '-installer.jar');
  if (fsx.existsSync(f)) return f;
  const r = await fetch('https://maven.neoforged.net/releases/net/neoforged/neoforge/' + v + '/neoforge-' + v + '-installer.jar');
  if (!r.ok) throw new Error('nie udało się pobrać NeoForge (' + r.status + ')');
  fsx.mkdirSync(path.dirname(f), { recursive: true });
  fsx.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  return f;
}

// Najnowszy stabilny Quilt z listy meta.quiltmc.org (bez beta/pre/rc; gdy tylko takie — pierwszy)
function quiltLoaderVersion(list) {
  const l = (Array.isArray(list) ? list : []).map(x => x && x.loader && x.loader.version).filter(v => typeof v === 'string');
  return l.find(v => !/beta|pre|rc|alpha/i.test(v)) || l[0] || null;
}
// Profil wersji Quilt w <instancja>/versions (jak Fabric); bez sieci — wcześniej pobrany
async function ensureQuilt({ root, mc, fetch, fsx = fs }) {
  try {
    const v = quiltLoaderVersion(await (await fetch('https://meta.quiltmc.org/v3/versions/loader/' + mc)).json());
    if (!v) throw new Error('Quilt nie obsługuje wersji ' + mc);
    const j = await (await fetch('https://meta.quiltmc.org/v3/versions/loader/' + mc + '/' + v + '/profile/json')).json();
    if (!j || typeof j.id !== 'string' || !/^[\w.+-]+$/.test(j.id)) throw new Error('zły profil Quilt');
    const d = path.join(root, 'versions', j.id);
    fsx.mkdirSync(d, { recursive: true });
    fsx.writeFileSync(path.join(d, j.id + '.json'), JSON.stringify(j));
    return j.id;
  } catch (e) {
    const vd = path.join(root, 'versions');
    let have = [];
    try { have = fsx.readdirSync(vd).filter(n => n.startsWith('quilt-loader-') && n.endsWith('-' + mc) && fsx.existsSync(path.join(vd, n, n + '.json'))); } catch {}
    if (have.length) return have.sort().pop();
    throw e;
  }
}

module.exports = { LOADERS, NAMES, fits, queryLoaders, neoPrefix, neoForgeVersion, neoForgeInstaller, quiltLoaderVersion, ensureQuilt };
