// Spis plików moda MiB z sumami SHA-256 (od 1.2.0, lib/modfetch.js): node build/mod-manifest.js <folder z plikami moda>
// → mib-mods.json w tym folderze. Wchodzi do instalatora (resources/mod), a pliki moda — poza BUNDLED — do wydania na GitHubie.
const fs = require('fs'), path = require('path');
const { JAR_RE, MANIFEST, sha256 } = require('../lib/modfetch');
const dir = process.argv[2];
if (!dir) { console.error('użycie: node build/mod-manifest.js <folder>'); process.exit(1); }
const out = {};
for (const f of fs.readdirSync(dir).filter(f => JAR_RE.test(f)).sort()) out[f] = sha256(fs.readFileSync(path.join(dir, f)));
if (!Object.keys(out).length) { console.error('brak plików moda w ' + dir); process.exit(1); }
fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify(out, null, 1) + '\n');
console.log(Object.keys(out).length + ' plików moda w ' + MANIFEST);
