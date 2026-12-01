// Gra 1.8.9 albo 1.12.2 z modem MiB tak jak u gracza (od 1.1.0): mod przygotowany kodem launchera (prepareMibMod — Forge bez bibliotek),
// instalator Forge (forgeInstaller), Java 8 z Adoptium i start przez MCLC jak w launcherze. Mod sam przechodzi test
// uruchomienia (-Dmib.smoketest: ekran tytułowy, menu, edytor HUD, płaski świat, kosmetyki z mod/fabric/smoke, pauza,
// motyw) w zwykłej grze z nazwami SRG — sprawdza więc też pola gry czytane przez refleksję (peleryna, warstwy, przyciski).
// Uruchom: xvfb-run -a -s "-screen 0 1280x720x24" node test/e2e/forge.e2e.js <plik mib-mod-forge-<wersja>.jar> [motyw]
// (wersja gry z nazwy pliku: mib-mod-forge-1.12.2.jar → 1.12.2)
// (Linux: LWJGL 2 potrzebuje xrandr — pakiet x11-xserver-utils)
const path = require('path'), fs = require('fs'), os = require('os');
const m = require('../../lib/mibmod'), { ensureJava } = require('../../lib/java');

const [JAR, THEME = 'halloween'] = process.argv.slice(2);
const GV = (/mib-mod-forge-([0-9.]+)\.jar$/.exec(JAR || '') || [])[1] || '1.8.9';
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mib-forge-')));
const INST = path.join(TMP, 'instances', GV), MODS = path.join(INST, 'mods'), MIB = path.join(TMP, 'mib');
const fail = t => { console.log('::error::' + GV + ': ' + String(t).replace(/\n/g, '%0A')); process.exitCode = 1; };

(async () => {
  if (!JAR || !fs.existsSync(JAR)) throw new Error('podaj plik mib-mod-forge-<wersja>.jar');
  const res = path.join(TMP, 'res');
  fs.mkdirSync(res);
  fs.copyFileSync(JAR, path.join(res, m.TARGETS[GV].jar));
  const inst = {};
  const r = await m.prepareMibMod({ gv: GV, inst, settings: { mibMod: true }, modsDir: MODS, resDir: res, mibDir: MIB,
    ensureDep: () => { throw new Error(GV + ' nie ma bibliotek'); }, setInst: o => Object.assign(inst, o), log: t => console.log('MiB: ' + t) });
  if (!r.active || inst.loader !== 'forge') throw new Error('prepareMibMod: ' + JSON.stringify({ r, inst }));
  const forge = await m.forgeInstaller({ root: TMP, mc: GV, fetch });
  console.log('Forge: ' + path.basename(forge));
  const javaPath = await ensureJava({ base: path.join(TMP, 'java'), major: 8, fetch, log: () => {} });
  const { Client, Authenticator } = require('minecraft-launcher-core');
  const auth = await Authenticator.getAuth('MiBTest');
  const c = new Client(), log = [];
  const done = new Promise(resolve => {
    const t = setTimeout(() => resolve('brak końca testu w 15 min'), 15 * 60000);
    c.on('data', d => {
      const s = String(d);
      log.push(...s.split('\n').map(x => x.trimEnd()).filter(Boolean));
      if (/\[MIB-SMOKE\] ok/.test(s)) { clearTimeout(t); resolve(null); }
    });
    c.on('close', code => { clearTimeout(t); resolve(log.some(l => /\[MIB-SMOKE\] ok/.test(l)) ? null : 'gra zamknięta, kod ' + code); });
  });
  const proc = await c.launch({ authorization: auth, root: INST, version: { number: GV, type: 'release' }, forge, javaPath,
    memory: { max: '2G', min: '1G' }, window: { width: 854, height: 480 },
    customArgs: [...r.jvmArgs, '-Dmib.smoketest=true', '-Dmib.smokeworld=true', '-Dmib.smokecos=' + path.join(__dirname, '..', '..', 'mod', 'fabric', 'smoke'),
      '-Dmib.theme=' + THEME] });
  const why = await done;
  await new Promise(x => setTimeout(x, 3000));
  try { proc.kill('SIGKILL'); } catch {}
  const smoke = log.filter(l => /\[MIB-SMOKE\]/.test(l)).map(l => l.replace(/^.*\[MIB-SMOKE\]/, '[MIB-SMOKE]'));
  console.log(smoke.filter(l => !/ shot /.test(l)).join('\n'));
  const need = ['menu true', 'hud true', 'world true', 'menu-game true', 'hud-game true', 'modules true', 'cosmetics true', 'ok'];
  const missing = need.filter(n => !smoke.some(l => l.includes('[MIB-SMOKE] ' + n)));
  if (!smoke.some(l => /\[MIB-SMOKE\] theme \S+ true/.test(l))) missing.push('theme true');
  const shots = path.join(INST, 'screenshots');
  if (fs.existsSync(shots)) {
    const out = process.env.MIB_SHOTS;
    if (out) { fs.mkdirSync(out, { recursive: true }); for (const f of fs.readdirSync(shots)) fs.copyFileSync(path.join(shots, f), path.join(out, f)); }
  }
  if (why || missing.length) {
    const errs = log.filter(l => /Exception|Error|FATAL|Caused by/.test(l) && !/OpenAL|LibraryLWJGL|Realms|CLASS_NOT_FOUND/.test(l)).slice(0, 15);
    fail('mod MiB na ' + GV + ' nie przeszedł testu (' + (why || 'brak: ' + missing.join(', ')) + ')\n' + errs.join('\n'));
  } else console.log('::notice::' + GV + ': PASS mod MiB w grze z launchera (Forge, nazwy SRG): menu, HUD, świat, kosmetyki, motyw ' + THEME);
})().catch(e => fail(e.stack || e.message));
