// Skrót SHA-256 pliku app.asar zbudowanego launchera (od 1.2.0): release.yml wysyła go do wydania jako
// mib-integrity-<system>.txt, a launcher po starcie porównuje go ze swoim app.asar (main.js, „Czy launcher jest oryginalny”).
// Uruchom: node build/integrity.js <ścieżka do app.asar>
const fs = require('fs'), crypto = require('crypto');
const f = process.argv[2];
if (!f || !fs.existsSync(f)) { console.error('Brak pliku app.asar: ' + f); process.exit(1); }
process.stdout.write(crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') + '\n');
