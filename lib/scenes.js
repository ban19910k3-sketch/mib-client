// Scena święta w grze (od 1.3.0, tylko w czasie święta): obraz motywy/gra/<id>.jpg dla moda MiB — ekran tytułowy (scene.png) i przyciemniony ekran
// ładowania (scene-load.png) w folderze mib; mod czyta je przy starcie, gdy dostanie -Dmib.scene=<id> (Scenes.java).
const path = require('path');

const DARK = 0.3;

// Piksele BGRA z nativeImage przyciemnione (przezroczystość bez zmian)
function darken(buf, k = DARK) {
  const out = Buffer.from(buf);
  for (let i = 0; i < out.length; i++) if (i % 4 !== 3) out[i] = Math.round(out[i] * k);
  return out;
}

// Zapisuje oba pliki i zwraca argumenty Javy; [] poza świętami albo gdy coś się nie uda
function sceneArgs({ id, dir, mibDir, nativeImage, fs = require('fs') }) {
  if (!/^[a-z]{2,24}$/.test(String(id || ''))) return [];
  const src = path.join(dir, 'motywy', 'gra', id + '.jpg');
  if (!fs.existsSync(src)) return [];
  const img = nativeImage.createFromPath(src);
  if (img.isEmpty()) return [];
  const s = img.getSize(), half = img.resize({ width: Math.round(s.width / 2), quality: 'good' }), hs = half.getSize();
  fs.mkdirSync(mibDir, { recursive: true });
  fs.writeFileSync(path.join(mibDir, 'scene.png'), img.toPNG());
  fs.writeFileSync(path.join(mibDir, 'scene-load.png'), nativeImage.createFromBitmap(darken(half.toBitmap()), { width: hs.width, height: hs.height }).toPNG());
  return ['-Dmib.scene=' + id];
}

module.exports = { sceneArgs, darken };
