// Test interfejsu profilu: prawdziwy launcher (Electron) + atrapa Supabase.
// Uruchom: xvfb-run -a node test/e2e/profile.e2e.js [katalog_na_zrzuty]
const path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const { createFake } = require('../fake-supabase');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mib-shots-'));
const ok = m => console.log('PASS', m);
// czeka, aż warunek po stronie atrapy (proces testu) będzie spełniony
// czeka, aż f() (także async) da prawdę
async function until(f, ms = 8000) {
  for (const end = Date.now() + ms; !(await f()); await new Promise(r => setTimeout(r, 50))) if (Date.now() > end) throw new Error('until: ' + f);
}
// Skin 64×64 (fioletowy) jako PNG do atrapy Mojanga
const pngSkin = () => png(64, 64, x => [124 + (x % 8) * 8, 58, 237, 255]);
// PNG w×h, kolor piksela z px(x, y) jako [r, g, b, a]
function png(w, h, px) {
  const zlib = require('zlib'), raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 4 + 1) + 1 + x * 4);
  const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  const fake = createFake();
  await new Promise(r => fake.server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + fake.server.address().port;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-home-'));
  const app = await _electron.launch({ executablePath: path.join(ROOT, 'node_modules/electron/dist/electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, MIB_SUPA_URL: url, XDG_CONFIG_HOME: home, MIB_TEST_HOOKS: '1' } });
  const w = await app.firstWindow();
  const errors = [];
  w.on('pageerror', e => errors.push(e.message));
  // od 0.38.0 żadnych systemowych okienek (confirm/alert psują pisanie w polach w Electronie na Windowsie)
  w.on('dialog', d => { errors.push('systemowe okienko: ' + d.message()); d.dismiss().catch(() => {}); });
  const shot = n => w.screenshot({ path: path.join(OUT, n) });
  // wybór przedmiotu w panelu admina (0.37.0): przycisk obok ukrytej listy otwiera okno z kafelkami
  const pickItem = async (sel, id) => {
    await w.click(sel + ' + .ipick');
    await w.waitForSelector('#ipk .ipk-t');
    await w.click(`#ipk .ipk-t[data-id="${id}"]`);
    await w.waitForSelector('#ipk', { state: 'detached' });
  };
  try {
    await w.waitForSelector('#app.on', { timeout: 15000 });
    // numer wersji dla gracza (od 1.0.0: „Beta 1.0”) w pasku bocznym i w Aktualnościach
    const verLabel = require('../../lib/profile').versionLabel(require('../../package.json').version);
    await w.waitForFunction(v => document.getElementById('brand-v').textContent === v && document.getElementById('u-cur').textContent === v, verLabel);
    await w.click('#w-go', { timeout: 5000 }).catch(() => {});
    await w.evaluate(() => localStorage.setItem('mibtour', 'done')); // samouczek (1.1.0) sprawdza anim.e2e.js
    // Okno logowania przy starcie (0.35.0): bez konta Microsoft logo MiB Client, logowanie, PL/EN, bezpieczeństwo, „Później”
    await w.waitForSelector('#gate.on #g-go', { timeout: 15000 });
    assert.match(await w.textContent('#gate'), /MiB Client.*Zaloguj się przez Microsoft.*Nie zapamiętuj mnie na tym komputerze.*szkolnym albo cudzym.*oficjalnej stronie Microsoftu.*Później/s);
    assert.equal(await w.isChecked('#g-temp'), false, 'domyślnie zapamiętuje');
    await w.waitForTimeout(800);
    await shot('gate.png');
    await w.click('#gate .g-lang [data-l="en"]');
    await w.waitForFunction(() => /Sign in with Microsoft/.test(document.getElementById('g-go').textContent) && /Don't remember me/.test(document.getElementById('gate').textContent));
    await w.click('#gate .g-lang [data-l="pl"]');
    await w.waitForFunction(() => /Zaloguj się przez Microsoft/.test(document.getElementById('g-go').textContent));
    ok('(ar) okno logowania przy starcie: logo, Microsoft, nie zapamiętuj mnie, bezpieczeństwo, PL/EN');
    // „Później”: Strona główna, Kosmetyki, Sklep (oglądanie i przymierzanie) i Aktualności działają, reszta z kartą logowania
    await w.click('#g-later');
    await w.waitForFunction(() => document.getElementById('gate').hidden && document.documentElement.classList.contains('nolog'));
    for (const p of ['friends', 'ideas', 'prof', 'set']) {
      await w.evaluate(x => document.querySelector(`.nav[data-p="${x}"]`).click(), p); // Profil MiB nie ma pozycji w menu (od 1.3.0)
      await w.waitForSelector(`#p-${p}.on .lockcard`, { state: 'visible' });
      assert.equal(await w.$$eval(`#p-${p} > :not(.lockcard)`, l => l.filter(e => e.offsetParent).length), 0, 'reszta strony ukryta: ' + p);
    }
    assert.match(await w.textContent('#p-friends .lockcard'), /Znajomi.*Zaloguj się, żeby to zobaczyć/s);
    assert.ok(await w.isVisible('.nav[data-p="friends"] .lki'), 'kłódka w pasku bocznym');
    assert.equal(await w.isVisible('.nav[data-p="news"] .lki'), false, 'Aktualności bez kłódki');
    await w.evaluate(() => document.querySelector('.nav[data-p="news"]').click());
    assert.equal(await w.$('#p-news .lockcard'), null);
    fake.cosmetics.cape_start.price = 120;
    fake.cosmetics.cape_start.texture = 'data:image/png;base64,' + png(64, 32, (x, y) => [120, 40, 200, 255]).toString('base64');
    await w.evaluate(() => document.querySelector('#side .nav[data-tab="shop"]').click());
    await w.waitForSelector('#cos-cta .b');
    await w.waitForSelector('#cos-box .cosi[data-id="cape_start"]');
    assert.match(await w.textContent('#cos-box .cosi[data-id="cape_start"]'), /Peleryna Start.*120/s, 'sklep do oglądania z ceną');
    assert.equal(await w.$('#cos-tabs'), null, 'bez zakładek Moje przedmioty i Historia');
    await w.click('#cos-box .cosi[data-id="cape_start"]');
    await w.waitForSelector('#cos-box .cosi[data-id="cape_start"].try');
    await shot('gate-later-shop.png');
    delete fake.cosmetics.cape_start.price; delete fake.cosmetics.cape_start.texture;
    ok('(as) bez logowania: zablokowane strony z kartą logowania, Sklep do oglądania i przymierzania');
    // konto Microsoft bez kupionego Minecrafta (1.1.0): czytelny komunikat zamiast błędu msmc, „Kup Minecraft” otwiera minecraft.net
    await app.evaluate(({ ipcMain }) => {
      const msmc = globalThis.__mibRequire('msmc');
      msmc.Auth.prototype.launch = async function () { return { getMinecraft: async () => { throw { ts: 'error.auth.minecraft.profile' }; }, save: () => 'x' }; };
      global.bought = 0; ipcMain.removeHandler('buy:minecraft'); ipcMain.handle('buy:minecraft', () => { global.bought++; return true; });
    });
    await w.evaluate(() => mibGate.open());
    await w.waitForSelector('#gate.on #g-go');
    await w.click('#g-go');
    await w.waitForFunction(() => /Logowanie nieudane: To konto Microsoft nie ma kupionego Minecrafta\./.test(document.getElementById('g-st').textContent));
    assert.equal(await w.evaluate(() => document.documentElement.classList.contains('nolog')), true, 'konto bez gry nie zostaje dodane');
    await w.click('#g-buy');
    await until(async () => (await app.evaluate(() => global.bought)) === 1);
    await w.click('#g-later');
    await w.waitForFunction(() => document.getElementById('gate').hidden);
    ok('(bd) konto bez kupionego Minecrafta: czytelny komunikat w oknie logowania i „Kup Minecraft”');
    // logowanie (atrapa okna Microsoftu w procesie głównym): „Nie zapamiętuj mnie” idzie do main.js, potem „Witaj, <nick>!”
    await app.evaluate(({ ipcMain }) => { global.loginArgs = []; ipcMain.removeHandler('login'); ipcMain.handle('login', async (_, o) => { global.loginArgs.push(o); await new Promise(r => setTimeout(r, 400)); return { name: 'Steve', id: 'acc0', temp: o && o.remember === false }; }); });
    await w.click('#p-cos #cos-cta .b');
    await w.waitForSelector('#gate.on #g-go');
    await w.check('#g-temp');
    await w.click('#g-go');
    await w.waitForSelector('#g-st.busy .spin');
    await w.waitForFunction(() => /Witaj, Steve!/.test(document.getElementById('g-st').textContent));
    await shot('gate-ok.png');
    await w.waitForFunction(() => document.getElementById('gate').hidden && !document.documentElement.classList.contains('nolog'));
    assert.deepEqual(await app.evaluate(() => global.loginArgs), [{ remember: false }]);
    await w.waitForSelector('.toast:has-text("Nie zapamiętamy Cię")');
    assert.equal(await w.textContent('#accn'), 'Steve');
    ok('(at) logowanie z okna: kółko, „Witaj, Steve!”, okno znika, strony odblokowane');
    await w.click('.nav[data-p="home"]');
    // wersje bez moda MiB (1.1.0): dopisek na liście wersji i w karcie wersji, wersja z modem bez dopisku
    {
      const vs = await w.$$eval('#sel option', os => os.map(o => [o.value, o.textContent]));
      const mibV = require('../../lib/mibmod').MIB_VERSIONS;
      // wersja bez moda z rodziny, w której żadna wersja go nie ma (np. 1.9) — rodzina mieszana nie ma dopisku w nagłówku
      const fam = v => v.split('.').slice(0, v.startsWith('1.') ? 2 : 1).join('.'); // jak vpFam: 1.21, ale 26
      const no = vs.find(([v]) => !vs.some(([x]) => fam(x) === fam(v) && mibV.includes(x))), yes = vs.find(([v]) => mibV.includes(v));
      assert.ok(no && yes, 'na liście są wersje z modem MiB i bez niego: ' + JSON.stringify(vs.slice(0, 6)));
      assert.equal(no[1], no[0] + ' · bez moda MiB');
      assert.equal(yes[1], yes[0]);
      const pick = async v => { await w.evaluate(x => { const s = document.getElementById('sel'); s.value = x; s.dispatchEvent(new Event('change')); }, v); await w.waitForTimeout(100); return w.$eval('#c-nomib', e => !e.hidden && e.getBoundingClientRect().height > 0); };
      const was = await w.inputValue('#sel');
      assert.equal(await pick(no[0]), true, 'karta wersji: „Bez moda MiB w grze”');
      await shot('ver-nomib.png');
      assert.equal(await pick(yes[0]), false);
      await pick(was);
      // okno wyboru wersji (1.1.0) zamiast systemowej listy: rodziny, znaczek MiB, szukanie, „Tylko z modem MiB”, klawiatura
      await w.click('.vchg');
      await w.waitForSelector('#vp.on .vp-v');
      assert.equal(await w.evaluate(() => document.activeElement.id), 'vp-q', 'kursor w wyszukiwarce');
      assert.ok(await w.$eval('#vp-list', l => l.querySelector('.vp-v.on') !== null), 'wybrana wersja zaznaczona');
      // znaczek MiB przy rodzinie wersji z modem, „bez moda MiB” przy rodzinie bez niego
      assert.equal(await w.$eval(`#vp .vp-sec:not(:first-child) .vp-v[data-v="${yes[0]}"]`, b => !!b.closest('.vp-sec').querySelector('h4 .vp-badge')), true, 'znaczek MiB przy wersji z modem');
      assert.equal(await w.$eval(`#vp .vp-sec:not(:first-child) .vp-v[data-v="${no[0]}"]`, b => b.classList.contains('nomib') && !!b.closest('.vp-sec').querySelector('h4 .vp-tag')), true);
      await w.waitForTimeout(300);
      await shot('ver-picker.png');
      await w.$eval('#vp-list', l => { l.scrollTop = 0; });
      await w.mouse.move(5, 5);
      await shot('ver-picker-top.png');
      await w.click('#vp-only');
      assert.equal(await w.$$eval('#vp .vp-v', bs => bs.every(b => !b.classList.contains('nomib'))), true, '„Tylko z modem MiB” chowa wersje bez moda');
      await w.click('#vp-only');
      await w.fill('#vp-q', yes[0]);
      await w.waitForFunction(v => [...document.querySelectorAll('#vp .vp-v')].every(b => b.dataset.v.includes(v)), yes[0]);
      await shot('ver-picker-search.png');
      await w.press('#vp-q', 'Enter');
      await w.waitForFunction(() => !document.getElementById('vp').classList.contains('on'));
      assert.equal(await w.inputValue('#sel'), yes[0], 'Enter wybiera pierwszą znalezioną wersję');
      assert.equal(await w.textContent('#c-ver'), yes[0]);
      assert.equal(await w.textContent('#ver'), 'MiB ' + yes[0], 'napis pod GRAJ idzie za wybraną wersją');
      await w.click('.vchg');
      await w.waitForSelector('#vp.on');
      await w.fill('#vp-q', 'zzz');
      await w.waitForSelector('#vp .vp-empty');
      await w.press('#vp-q', 'Escape');
      await w.waitForFunction(() => !document.getElementById('vp').classList.contains('on'));
      await w.click('.vchg');
      await w.click(`#vp .vp-v[data-v="${was}"]`);
      await w.waitForFunction(v => document.getElementById('sel').value === v && !document.getElementById('vp').classList.contains('on'), was);
    }
    ok('(bh) wersje bez moda MiB oznaczone na liście i w karcie wersji; okno wyboru wersji');

    // Etap 8 (1.2.0): serwer dla znajomych — okno z adresami, bez zgody na EULA serwer nie rusza; e4mc w Ustawieniach
    await w.click('#q-server');
    await w.waitForSelector('#srv-go');
    assert.match(await w.textContent('#srv-addr'), /W domu.*localhost/);
    assert.ok(await w.isChecked('#srv-net'), 'znajomi z innych domów (przez internet) domyślnie włączone (od 1.2.1)');
    assert.equal(await w.textContent('#srv-st'), 'Wyłączony');
    assert.ok(!(await w.$eval('#srv-eula', e => e.checked)), 'EULA nie jest zaznaczona za gracza');
    await w.click('#srv-go');
    await w.waitForSelector('.toast:has-text("EULA")');
    const srvSt = await w.evaluate(() => mib.call('server:status', document.getElementById('srv-ver').value));
    assert.equal(srvSt.state, 'off', 'serwer nie ruszył bez EULA');
    assert.equal(srvSt.eula, false);
    await shot('server.png');
    // adres dla znajomych z innych domów (od 1.2.1): stan jak po „Domain assigned” z e4mc — adres i „Kopiuj”
    await w.evaluate(() => srvShow({ state: 'on', version: '1.21.11', players: ['Kolega'], net: 'e4mc', netState: 'ok', publicAddr: 'kot.eu.e4mc.link', code: 4821 }));
    assert.equal(await w.textContent('#srv-pub'), 'kot.eu.e4mc.link');
    assert.equal(await w.textContent('#srv-mib'), 'MiBClient#4821', 'kod MiB obok adresu (od 1.2.2)');
    assert.ok(await w.isDisabled('#srv-net'), 'przełącznik zablokowany, gdy serwer działa');
    await w.click('#srv-copy');
    await w.waitForSelector('.toast:has-text("Skopiowano")');
    await shot('server-net.png');
    await w.evaluate(() => srvShow({ state: 'on', version: '1.8.9', players: [], net: 'upnp', netState: 'fail', netWhy: 'cgnat' }));
    assert.match(await w.textContent('#srv-addr'), /publicznego adresu IP/);
    await w.evaluate(() => srvShow({ state: 'off', players: [] }));
    await w.click('#cfm-ok');
    await w.waitForFunction(() => !document.getElementById('srv-go'));
    const set0 = await w.evaluate(() => mib.call('settings:get'));
    assert.notEqual(set0.openWorld, true, 'e4mc domyślnie wyłączony');
    await w.evaluate(() => { document.getElementById('s-e4mc').checked = true; document.getElementById('s-save').click(); });
    await until(async () => (await w.evaluate(() => mib.call('settings:get'))).openWorld === true);
    await w.evaluate(() => { document.getElementById('s-e4mc').checked = false; document.getElementById('s-save').click(); });
    await until(async () => (await w.evaluate(() => mib.call('settings:get'))).openWorld === false);
    ok('(bk) serwer dla znajomych: okno, adresy, EULA wymagana przed startem; „Otwórz świat przez internet” w Ustawieniach');
    // po zalogowaniu kontem Microsoft profil MiB loguje się sam (0.37.0): dolny blok „Logowanie…”
    await w.waitForFunction(() => document.getElementById('plname').textContent === 'Profil MiB' && document.getElementById('plsub').textContent === 'Logowanie…');
    ok('(a) dolny blok zachęca do założenia profilu');
    assert.equal(await w.evaluate(() => document.documentElement.classList.contains('t-halloween')), require('../../lib/profile').season() === 'halloween', 'motyw według daty');
    // animacja startowa (od 0.47.0): oficjalny wygląd MiB — w święto świąteczna (dni z wbudowanej listy albo z bazy), poza świętem fiolet MiB
    const splashHol = await w.evaluate(() => { let t = null; try { t = JSON.parse(localStorage.getItem('mib-themes')) } catch {} return { want: MibProfile.themeNow(t), cls: document.getElementById('splash').className }; });
    if (splashHol.want) assert.match(splashHol.cls, new RegExp('\\bt-' + splashHol.want + '\\b'), 'splash w kolorach święta');
    else assert.doesNotMatch(splashHol.cls, /\bt-|themed/, 'poza świętem splash MiB');
    ok('(ao) motyw Halloween według daty, animacja startowa w oficjalnym wyglądzie');
    await w.click('.nav[data-p="ideas"]');
    await w.waitForFunction(() => /Załóż profil MiB/.test(document.getElementById('ideas-box').textContent));
    assert.equal(await w.$('#id-body'), null, 'bez profilu nie ma formularza pomysłów');
    assert.match(await w.textContent('#id-reward'), /ekskluzywny kosmetyk.*musi naprawdę występować/, 'informacja o nagrodzie za błąd');
    ok('(m) pomysły bez profilu: zachęta do założenia profilu');
    await w.click('#plbox');
    // zamiast formularzy: „Loguję do profilu MiB…”, a przy błędzie powód i „Spróbuj ponownie” (stan z main.js)
    await w.waitForSelector('#p-prof.on #pf-auto .spin');
    assert.match(await w.textContent('#pf-auto'), /Loguję do profilu MiB.*loguje się sam/s);
    assert.equal(await w.isVisible('#pf-nick'), false, 'formularze e-mail schowane');
    await shot('prof-auto.png');
    await app.evaluate(({ ipcMain, BrowserWindow }) => { global.mcRetry = 0; ipcMain.removeHandler('profile:mc'); ipcMain.handle('profile:mc', () => { global.mcRetry++; return true; });
      BrowserWindow.getAllWindows()[0].webContents.send('profile:status', { state: 'error', error: 'mojang_unavailable', message: 'Mojang nie odpowiada', retryIn: 15000 }); });
    await w.waitForSelector('#pf-auto.err #pf-retry');
    assert.match(await w.textContent('#pf-auto'), /Nie udało się zalogować do profilu MiB.*Serwery Mojanga nie odpowiadają.*spróbuje też sam/s);
    await shot('prof-auto-err.png');
    await w.click('#pf-retry');
    await until(async () => (await app.evaluate(() => global.mcRetry)) === 1);
    await w.waitForSelector('#pf-auto .spin');
    ok('(av) profil MiB loguje się sam po koncie Microsoft: „Loguję…”, błąd z powodem i „Spróbuj ponownie”');
    await w.click('#pf-other summary');
    await w.waitForSelector('#p-prof.on #pf-nick');
    await shot('prof-out.png');

    await w.fill('#pf-nick', 'Łukasz'); await w.fill('#pf-email', 'tester@mib.pl'); await w.fill('#pf-pass', 'haslo1234');
    await w.click('#pf-go');
    await w.waitForFunction(() => /bez polskich znaków/.test(document.querySelector('#prof-box .err').textContent));
    assert.equal(fake.st.calls.filter(c => c.path === '/auth/v1/signup').length, 0);
    ok('(f) zły nick zatrzymany przed wysłaniem');

    // Supabase z włączonym „Confirm email”: jasny komunikat zamiast fałszywego sukcesu
    fake.st.confirm = true;
    await w.fill('#pf-nick', 'Tester_1');
    await w.click('#pf-go');
    await w.waitForFunction(() => /Confirm email/.test(document.querySelector('#prof-box .err').textContent));
    await shot('prof-confirm.png');
    fake.st.confirm = false;
    ok('(i) włączone potwierdzanie e-maila daje jasny komunikat');

    await w.click('#pf-go');
    await w.waitForSelector('.toast:has-text("pomyślnie założony. Twoje ID: MIB-000001")');
    assert.ok(!Object.keys(fake.st.recovery).length, 'bez kodów odzyskiwania');
    ok('(b) rejestracja: potwierdzenie z ID, bez kodów odzyskiwania');

    await w.waitForFunction(() => /MIB-000001/.test(document.getElementById('prof-box').textContent) && /Założyciel/.test(document.getElementById('prof-box').textContent));
    assert.equal(await w.textContent('#plsub'), 'MIB-000001');
    await w.waitForTimeout(600);
    assert.ok(fake.st.users[0].settings, 'ustawienia wysłane na nowy profil');
    await shot('prof-in.png');
    ok('(c) profil z ID i odznaką Założyciel, ustawienia zsynchronizowane');
    // Kopiuj ID: przez schowek Electrona (navigator.clipboard na Windows potrafił po cichu odmówić)
    await app.evaluate(({ clipboard }) => clipboard.writeText(''));
    await w.click('#pf-copy');
    await w.waitForSelector('.toast:has-text("Skopiowano")');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'MIB-000001', 'MiB ID w schowku');
    ok('(as) Kopiuj ID kopiuje MiB ID do schowka');
    // wizytówka (1.1.0): opis i ulubiony serwer na stronie Profil MiB, zły adres z czytelnym błędem
    await w.waitForSelector('#pf-card #pf-bio');
    await w.fill('#pf-bio', '  Szukam   drużyny  ');
    await w.fill('#pf-server', 'nie serwer');
    await w.click('#pf-card-save');
    await w.waitForFunction(() => /nie wygląda na adres serwera/.test(document.querySelector('#pf-card .err').textContent));
    await w.fill('#pf-server', 'Mc.Hypixel.NET');
    await w.click('#pf-card-save');
    await w.waitForSelector('.toast:has-text("Wizytówka zapisana")');
    assert.deepEqual([fake.st.users[0].bio, fake.st.users[0].favServer], ['Szukam drużyny', 'mc.hypixel.net']);
    assert.equal(await w.inputValue('#pf-server'), 'mc.hypixel.net');
    ok('(bf) wizytówka: opis i ulubiony serwer zapisane, zły adres odrzucony');
    // Profil z konta Minecraft (0.26.0): bez połączenia podpowiedź, po połączeniu nazwa konta; komunikat z main.js
    assert.match(await w.textContent('#pf-mc'), /Zaloguj się w launcherze kontem Microsoft/);
    fake.st.users[0].mcName = 'Steve';
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('profile:changed', { linked: 'Steve' }));
    await w.waitForFunction(() => /Konto Minecraft: Steve/.test(document.getElementById('pf-mc').textContent));
    await w.waitForSelector('.toast:has-text("Profil MiB połączony z kontem Minecraft Steve")');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('profile:changed', { created: true, nick: 'Steve' }));
    await w.waitForSelector('.toast:has-text("Utworzyliśmy Twój profil MiB: Steve")');
    delete fake.st.users[0].mcName;
    ok('(ar) profil połączony z kontem Minecraft: podpowiedź, nazwa konta i komunikaty');
    assert.equal(await w.isHidden('.nav[data-p="admin"]'), true, 'zwykły gracz nie widzi panelu admina');

    fake.st.backups.push({ user: fake.st.users[0].id, game_version: '1.8.9', loader: null, skipped: 1,
      mods: [{ project: 'P1', version: 'V1', file: 'a.jar', on: true }, { project: 'P2', version: 'V2', file: 'b.jar', on: false }] });
    await w.click('#side .nav[data-p="hub"]'); await w.click('.nav[data-p="mods"]'); // Mody → zakładka Zainstalowane
    await w.waitForFunction(() => !document.getElementById('mbk').hidden && /Przywróć mody z profilu \(2\)/.test(document.getElementById('mbk').textContent));
    assert.match(await w.textContent('#mbk'), /spoza Modrinth: 1/);
    await shot('mods-backup.png');
    ok('(h) baner kopii modów z profilu');

    await w.click('.nav[data-p="cos"]');
    await w.waitForSelector('#cos-code');
    await w.fill('#cos-code', ' start ');
    await w.press('#cos-code', 'Enter');
    await w.waitForFunction(() => /Peleryna Start/.test(document.querySelector('#cos-box .cos-grid') ? document.querySelector('#cos-box .cos-grid').textContent : ''));
    await w.waitForTimeout(400);
    await shot('cos.png');
    await w.fill('#cos-code', 'START'); await w.press('#cos-code', 'Enter');
    await w.waitForFunction(() => /odebrany|Masz już/.test(document.querySelector('#cos-box .err').textContent));
    ok('(d) kod prezentowy dodaje przedmiot, drugi raz daje czytelny błąd');
    // kod na MiB Coins (0.47.4): saldo od razu w górnym pasku, wpis „Kod” w historii coinsów
    fake.st.codes.COINS100 = { cosmetic: null, coins: 100, max: 10, used: 0 };
    await w.fill('#cos-code', 'coins100'); await w.press('#cos-code', 'Enter');
    await w.waitForFunction(() => /\+100 MiB Coins/.test(document.body.textContent));
    const fromCode = fake.st.coinLog.find(l => l.kind === 'code' && l.item === 'COINS100');
    assert.ok(fromCode && fromCode.delta === 100, 'coinsy z kodu w historii');
    await w.waitForFunction(b => document.getElementById('tb-coins-n').textContent.replace(/\D/g, '') === String(b), fromCode.balance);
    await w.waitForSelector('#unlock', { state: 'detached', timeout: 5000 });
    ok('(d2) kod na MiB Coins: coinsy od razu w górnym pasku i w historii');

    await w.click('.cosi .b');
    await w.waitForFunction(() => /Założona/.test(document.querySelector('.cosi').textContent) && document.querySelector('.cosi .b').textContent === 'Zdejmij');
    assert.deepEqual(fake.st.users[0].equipped, { cape: 'cape_start' });
    await shot('cos-equipped.png');
    await w.click('.cosi .b');
    await w.waitForFunction(() => document.querySelector('.cosi .b').textContent === 'Załóż');
    assert.deepEqual(fake.st.users[0].equipped, {});
    ok('(q) peleryna: Załóż i Zdejmij');

    await w.click('.nav[data-p="ideas"]');
    await w.waitForSelector('#id-body');
    await w.fill('#id-body', 'za mało');
    await w.click('#id-send');
    await w.waitForFunction(() => /co najmniej 10 znaków/.test(document.querySelector('#ideas-box .err').textContent));
    assert.equal(fake.st.ideas.length, 0, 'za krótki pomysł nie trafia na serwer');
    await w.selectOption('#id-cat', 'cosmetic');
    await w.fill('#id-body', 'Peleryna z ogniem dla zwycięzców turnieju');
    await w.click('#id-send');
    await w.waitForFunction(() => /Peleryna z ogniem/.test(document.getElementById('id-list').textContent));
    assert.equal(await w.inputValue('#id-body'), '', 'pole wyczyszczone po wysłaniu');
    assert.match(await w.textContent('#id-list'), /Kosmetyk.*Wysłany|Wysłany.*Kosmetyk/s);
    assert.equal(fake.st.ideas[0].category, 'cosmetic');
    await w.waitForTimeout(400);
    await shot('ideas.png');
    ok('(n) gracz wysyła pomysł i widzi go na liście');

    // Skin: odpowiedzi Mojanga z atrapy w procesie głównym (zalogowane konto Microsoft)
    const skinPng = 'data:image/png;base64,' + pngSkin().toString('base64');
    await app.evaluate(({ ipcMain }, png) => {
      global.skinCalls = [];
      for (const ch of ['skin:current', 'skin:pick', 'skin:set', 'skin:history']) ipcMain.removeHandler(ch);
      ipcMain.handle('skin:current', () => ({ variant: 'classic', dataUrl: png }));
      ipcMain.handle('skin:pick', () => ({ dataUrl: png, variant: 'slim' }));
      ipcMain.handle('skin:set', (_, a) => { global.skinCalls.push(a.variant); return { ok: true }; });
      ipcMain.handle('skin:history', () => [{ id: 'a1', variant: 'classic', dataUrl: png }]);
    }, skinPng);
    await w.click('.nav[data-p="cos"]');
    await w.click('#cos-tabs [data-t="skin"]'); // ustawienia skina w zakładce Skin (od 0.32.0)
    await w.waitForSelector('#skin-pick');
    assert.equal(await w.isDisabled('#skin-set'), true, 'bez wybranego pliku nie da się ustawić');
    await w.click('#skin-pick');
    await w.waitForFunction(() => document.getElementById('skin-var').value === 'slim' && !document.getElementById('skin-set').disabled);
    await w.click('#skin-set');
    await w.waitForFunction(() => document.getElementById('skin-set').disabled);
    assert.deepEqual(await app.evaluate(() => global.skinCalls), ['slim']);
    await w.waitForSelector('#skin-hist .skh');
    await w.waitForTimeout(500);
    await shot('skin.png');
    ok('(s) skin: wybór pliku, model postaci i ustawienie przez Mojanga');

    // Przymiarka: klik w przedmiot pokazuje go na postaci bez zakładania (animowana peleryna: 2 klatki), czapka też;
    // „Załóż” zakłada naprawdę, a po zdjęciu postać jest bez peleryny
    fake.cosmetics.cape_start.texture = 'data:image/png;base64,' + png(64, 64, (x, y) => (x < 22 && y % 32 < 17 ? (y < 32 ? [255, 210, 74, 255] : [157, 78, 221, 255]) : [0, 0, 0, 0])).toString('base64');
    fake.cosmetics.hat_mib = { id: 'hat_mib', name: 'Korona MiB', type: 'hat', image_url: null, texture: 'data:image/png;base64,' + png(64, 32, (x, y) => (y < 16 ? [255, 210, 74, 255] : [0, 0, 0, 0])).toString('base64') };
    const tester = fake.st.users.find(u => u.nick === 'Tester_1');
    fake.st.owned.push({ user: tester.id, cosmetic: 'hat_mib', at: new Date().toISOString() });
    await w.click('.nav[data-p="home"]');
    await w.click('.nav[data-p="cos"]');
    await w.waitForSelector('.cosi[data-id="hat_mib"]');
    await w.click('.cosi[data-id="cape_start"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.back === 'cape' && document.getElementById('skin3d').dataset.frames === '2');
    assert.ok(await w.$('.cosi[data-id="cape_start"].try'), 'karta przymierzanej peleryny wyróżniona');
    assert.deepEqual(tester.equipped || {}, {}, 'przymiarka niczego nie zakłada');
    await w.click('.cosi[data-id="hat_mib"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.hat === '1');
    await w.waitForTimeout(1500);
    await shot('skin-try.png');
    await w.click('.cosi[data-id="cape_start"] .b');
    await w.waitForFunction(() => /Założona/.test(document.querySelector('.cosi[data-id="cape_start"]').textContent));
    assert.deepEqual(tester.equipped, { cape: 'cape_start' });
    assert.equal(await w.$('.cosi[data-id="cape_start"].try'), null, 'po założeniu już bez przymiarki');
    await w.click('.cosi[data-id="cape_start"] .b');
    await w.waitForFunction(() => document.querySelector('.cosi[data-id="cape_start"] .b').textContent === 'Załóż');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.back === '');
    ok('(t) przymiarka peleryny (animowanej) i czapki na podglądzie skina, Załóż i Zdejmij');

    // Halloween (0.22.0): skrzydła wróżki (tekstura 128×64, 8 klatek) i aura z ruchem z końcówki id — tekstury z supabase/schema.sql
    const seeded = id => new RegExp("\\('" + id + "', '[^']*', '\\w+', '(data:image/png;base64,[^']+)'\\)").exec(fs.readFileSync(path.join(__dirname, '../../supabase/schema.sql'), 'utf8'))[1];
    fake.cosmetics.wings_test = { id: 'wings_test', name: 'Skrzydła testowe', type: 'wings', image_url: null, texture: seeded('halloween_wings_fire') };
    fake.cosmetics.aura_test_magic = { id: 'aura_test_magic', name: 'Aura testowa', type: 'aura', image_url: null, texture: seeded('halloween_aura_magic') };
    fake.st.owned.push({ user: tester.id, cosmetic: 'wings_test', at: new Date().toISOString() }, { user: tester.id, cosmetic: 'aura_test_magic', at: new Date().toISOString() });
    await w.click('.nav[data-p="home"]');
    await w.click('.nav[data-p="cos"]');
    await w.waitForSelector('.cosi[data-id="aura_test_magic"] canvas.aurath');
    // element null w replaceChildren pokazuje się jako napis „null”
    const nullText = () => w.evaluate(() => { const t = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), bad = []; while (t.nextNode()) if (/^(null|undefined)$/.test(t.currentNode.textContent.trim())) bad.push(t.currentNode.parentElement.id || t.currentNode.parentElement.className); return bad; });
    assert.deepEqual(await nullText(), [], 'napis null na stronie');
    assert.ok(await w.$('.cosi[data-id="wings_test"] canvas.wingth'), 'miniatura skrzydeł wróżki');
    await w.click('.cosi[data-id="wings_test"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.fairy === '1' && document.getElementById('skin3d').dataset.back === '');
    await w.click('.cosi[data-id="aura_test_magic"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.aura === 'magic' && document.getElementById('skin3d').dataset.fairy === '1');
    await w.$eval('#skin3d', el => el.scrollIntoView({ block: 'start' }));
    await w.waitForTimeout(1500);
    await shot('halloween.png');
    await w.click('.cosi[data-id="aura_test_magic"] .b');
    await w.waitForFunction(() => /Założona/.test(document.querySelector('.cosi[data-id="aura_test_magic"]').textContent));
    assert.equal(tester.equipped.aura, 'aura_test_magic');
    await w.click('.cosi[data-id="aura_test_magic"] .b');
    await w.waitForFunction(() => document.querySelector('.cosi[data-id="aura_test_magic"] .b').textContent === 'Załóż');
    await w.click('.cosi[data-id="wings_test"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.fairy === '' && document.getElementById('skin3d').dataset.aura === '');
    ok('(t2) skrzydła wróżki i aura na podglądzie, zakładanie aury');

    // MiB Coins: stan konta w Kosmetykach, „Kup MiB Coins” otwiera link sklepu z numerem MiB (w przeglądarce)
    await app.evaluate(({ shell }) => { global.opened = []; shell.openExternal = async u => { global.opened.push(u); }; });
    tester.coins = 1250;
    await w.click('.nav[data-p="home"]');
    await w.click('.nav[data-p="cos"]');
    await w.waitForFunction(() => document.getElementById('cos-coins') && /^1250$/.test(document.getElementById('cos-coins').textContent));
    assert.equal(await w.isVisible('#cos-shop'), false, 'bez linku do sklepu nie ma przycisku');
    assert.equal(await w.isVisible('#cos-wallet .soon'), true, '„Sklep już wkrótce”');
    fake.st.config.shop_url = 'https://sklep.mib.pl/coins';
    tester.coins = 13250;
    await w.evaluate(() => window.dispatchEvent(new Event('focus')));
    await w.waitForFunction(() => /^13\s250$/.test(document.getElementById('cos-coins').textContent) && !document.getElementById('cos-shop').hidden);
    await w.locator('#cos-wallet').scrollIntoViewIfNeeded();
    await shot('coins.png');
    await w.click('#cos-shop');
    for (let i = 0; i < 100 && !(await app.evaluate(() => global.opened.length)); i++) await w.waitForTimeout(50);
    assert.deepEqual(await app.evaluate(() => global.opened), ['https://sklep.mib.pl/coins?mib=MIB-000001']);
    delete fake.st.config.shop_url;
    tester.coins = 0;
    ok('(am) MiB Coins w Kosmetykach i przycisk do sklepu');

    // Sklep za MiB Coins (0.24.0): przymiarka, za mało coinsów, zakup, prezent dla znajomego, pakiet taniej o to, co gracz
    // już ma, historia coinsów i nagroda dzienna (launcher odebrał ją sam po zalogowaniu)
    assert.ok(fake.st.coinLog.some(l => l.user === tester.id && l.kind === 'daily'), 'nagroda dzienna odebrana po zalogowaniu');
    fake.cosmetics.hat_shop = { id: 'hat_shop', name: 'Czapka sklepowa', type: 'hat', image_url: null, price: 500, texture: fake.cosmetics.hat_mib.texture };
    fake.cosmetics.cape_shop = { id: 'cape_shop', name: 'Peleryna sklepowa', type: 'cape', image_url: null, price: 800, texture: fake.cosmetics.cape_start.texture };
    fake.cosmetics.wings_test.price = 700;
    fake.st.offers.push({ id: ++fake.st.offerId, name: 'Pakiet testowy', items: ['hat_shop', 'cape_shop', 'wings_test'], price: 1000, ends_at: new Date(Date.now() + 3 * 864e5 + 36e5).toISOString() });
    tester.coins = 600;
    await w.click('.nav[data-p="home"]');
    await w.click('.nav[data-p="cos"]');
    await w.click('#cos-tabs [data-t="shop"]');
    await w.waitForSelector('#shop-grid .cosi[data-id="hat_shop"]');
    assert.equal(await w.textContent('#cos-tabs .on'), 'Sklep');
    const offer = await w.textContent('.card.offer');
    assert.match(offer, /Pakiet.*−50%.*jeszcze 3 dni.*Pakiet testowy/s, 'pakiet: zniżka i ile zostało');
    assert.match(offer, /2000.*650.*Kup pakiet.*Taniej, bo masz już część/s, 'zwykła cena przekreślona, cena dla mnie (mam skrzydła)');
    assert.match(await w.textContent('#cos-daily'), /Seria 1\/7/, 'seria nagród dziennych');
    await w.click('#shop-grid .cosi[data-id="hat_shop"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.hat === '1');
    assert.ok(await w.$('#shop-grid .cosi[data-id="hat_shop"].try'), 'przymiarka w sklepie');
    await w.click('#shop-grid .cosi[data-id="cape_shop"] button:has-text("Kup")');
    await w.waitForSelector('#buy #buy-short');
    assert.match(await w.textContent('#buy-short'), /Brakuje.*200/s, 'za mało coinsów: ile brakuje');
    assert.equal(await w.$('#buy-go'), null, 'zamiast Kup jest Kup MiB Coins');
    await w.press('#buy', 'Escape');
    await w.click('#shop-grid .cosi[data-id="hat_shop"] button:has-text("Kup")');
    await w.waitForSelector('#buy-go');
    assert.match(await w.textContent('#buy .buy-sum'), /Cena.*500.*Twoje coinsy.*600.*Zostanie.*100/s);
    await w.waitForTimeout(800);
    await shot('shop-buy.png');
    await w.click('#buy-go');
    await until(() => fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'hat_shop' && o.source === 'shop'));
    assert.equal(tester.coins, 100);
    await w.waitForFunction(() => /^100$/.test(document.getElementById('cos-coins').textContent) && /Masz/.test(document.querySelector('#shop-grid .cosi[data-id="hat_shop"]').textContent));
    // 0.47.0: górny pasek od razu z nowym saldem (wcześniej stare do 90 s albo przełączenia okna)
    await w.waitForFunction(() => !document.getElementById('tb-coins').hidden && document.getElementById('tb-coins-n').textContent === '100', null, { timeout: 3000 });
    await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
    // prezent: bez znajomych nie ma komu, potem znajomy dostaje okno „Masz prezent!” z nickiem kupującego
    await w.click('#shop-grid .cosi[data-id="cape_shop"] button:has-text("Podaruj")');
    await w.waitForFunction(() => /tylko znajomemu/.test(document.querySelector('#buy .err').textContent));
    assert.equal(await w.isDisabled('#buy-to'), true);
    await w.press('#buy', 'Escape');
    const kumpel = { id: 'u-kumpel', email: 'kumpel@mib.pl', password: 'x', nick: 'Kumpel', num: 60, created: new Date().toISOString() };
    fake.st.users.push(kumpel);
    fake.st.friends.push({ from: tester.id, to: kumpel.id, accepted: true });
    tester.coins = 2000;
    await w.click('#shop-grid .cosi[data-id="cape_shop"] button:has-text("Podaruj")');
    await w.waitForSelector('#buy-to option[value="u-kumpel"]', { state: 'attached' });
    await w.selectOption('#buy-to', 'u-kumpel');
    await w.fill('#buy-msg', 'Wszystkiego najlepszego!');
    await w.waitForTimeout(800);
    await shot('shop-gift.png');
    await w.click('#buy-go');
    await until(() => fake.st.gifts.some(g => g.user === kumpel.id && g.cosmetic === 'cape_shop' && g.from === tester.id && g.message === 'Wszystkiego najlepszego!'));
    await w.waitForSelector('.toast:has-text("Prezent wysłany")');
    assert.equal(tester.coins, 1200);
    await w.waitForFunction(() => document.getElementById('tb-coins-n').textContent.replace(/\D/g, '') === '1200', null, { timeout: 3000 });
    assert.ok(!fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'cape_shop'), 'kupujący nie dostaje prezentu');
    // pakiet: brakuje już tylko peleryny (800 z 2000) → 400
    await w.waitForFunction(() => /400/.test(document.querySelector('.card.offer .price').textContent));
    await w.click('.card.offer button:has-text("Kup pakiet")');
    await w.waitForSelector('#buy-go');
    assert.match(await w.textContent('#buy h3'), /Pakiet testowy/);
    await w.click('#buy-go');
    await until(() => fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'cape_shop'));
    assert.equal(tester.coins, 800);
    await w.waitForFunction(() => /Masz wszystko/.test(document.querySelector('.card.offer').textContent));
    await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
    await w.$eval('#cos-tabs', el => el.scrollIntoView({ block: 'start' }));
    await shot('shop.png');
    await w.click('#cos-tabs [data-t="log"]');
    await w.waitForSelector('#cos-log .cl-row');
    const log = await w.$$eval('#cos-log .cl-row', l => l.map(r => r.textContent));
    assert.match(log[0], /Pakiet: Pakiet testowy.*−400.*800/s);
    assert.match(log[1], /Prezent dla Kumpel: Peleryna sklepowa.*−800/s);
    assert.match(log[2], /Zakup: Czapka sklepowa.*−500.*100/s);
    assert.ok(log.some(r => /Nagroda dzienna.*\+10/s.test(r)), 'nagroda dzienna w historii');
    await shot('shop-history.png');
    await w.click('#cos-tabs [data-t="mine"]');
    await w.waitForSelector('#cos-code');
    assert.match(await w.textContent('.cosi[data-id="cape_shop"]'), /Kupiono/);
    fake.st.friends = fake.st.friends.filter(f => f.to !== kumpel.id);
    fake.st.users = fake.st.users.filter(u => u !== kumpel);
    fake.st.gifts = fake.st.gifts.filter(g => g.user !== kumpel.id);
    tester.coins = 0;
    ok('(an) sklep: przymiarka, za mało coinsów, zakup, prezent dla znajomego, pakiet taniej, historia i nagroda dzienna');

    // (be) 1.2.0: rzadkość, lista życzeń, „Stać mnie”, potwierdzenie dużego zakupu, kolory i sortowanie w Moich przedmiotach
    {
      fake.cosmetics.cape_shop.rarity = 'legendary';
      fake.cosmetics.wings_big = { id: 'wings_big', name: 'Wielkie skrzydła', type: 'wings', price: 1200, rarity: 'epic', texture: fake.cosmetics.cape_shop.texture || null, created_at: new Date().toISOString() };
      fake.st.colors = [{ cosmetic_id: 'cape_shop', idx: 1, name: 'Zielona', texture: fake.cosmetics.cape_shop.texture || 'data:image/png;base64,AAAA' }];
      tester.coins = 1500;
      await w.click('#cos-tabs [data-t="shop"]');
      await w.waitForSelector('.cosi[data-id="wings_big"]');
      assert.match(await w.textContent('.cosi[data-id="wings_big"] .rar'), /Epicki/);
      await w.hover('.cosi[data-id="wings_big"]');
      await w.click('.cosi[data-id="wings_big"] .cfav.wish');
      await until(() => (fake.st.wishlist || []).some(x => x.user === tester.id && x.cosmetic === 'wings_big'));
      await w.click('#shop-wish');
      await w.waitForFunction(() => [...document.querySelectorAll('#cos-box .cosi.shopi')].map(e => e.dataset.id).join() === 'wings_big');
      await w.click('#shop-wish');
      await w.click('#shop-afford');
      await w.waitForFunction(() => !!document.querySelector('.cosi[data-id="wings_big"]') && !document.querySelector('.cosi.shopi.own'));
      await w.click('.cosi[data-id="wings_big"] button:has-text("Kup")');
      await w.waitForSelector('#buy-go');
      await w.click('#buy-go');
      await w.waitForFunction(() => /Na pewno/.test(document.getElementById('buy-go').textContent));
      assert.ok(!fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'wings_big'), 'pierwsze kliknięcie tylko pyta');
      await w.click('#buy-go');
      await until(() => fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'wings_big'));
      assert.equal(tester.coins, 300);
      await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
      await w.click('#shop-afford');
      await w.click('#cos-tabs [data-t="mine"]');
      await w.waitForSelector('.cosi[data-id="cape_shop"] .colb');
      assert.match(await w.textContent('.cosi[data-id="cape_shop"] .rar'), /Legendarny/);
      await w.click('.cosi[data-id="cape_shop"] .colb:has-text("Zielona")');
      await until(() => tester.colors && tester.colors.cape_shop === 1);
      await w.waitForSelector('.cosi[data-id="cape_shop"] .colb.on:has-text("Zielona")');
      await w.selectOption('#cos-sort', 'name');
      await w.waitForFunction(() => document.getElementById('cos-sort').value === 'name' && localStorage.getItem('mibcossort') === 'name');
      await w.hover('.cosi[data-id="hat_shop"]');
      await w.click('.cosi[data-id="hat_shop"] .cfav');
      await w.click('#cos-favs');
      await w.waitForFunction(() => [...document.querySelectorAll('#cos-box .cos-grid .cosi')].map(e => e.dataset.id).join() === 'hat_shop');
      await shot('cos-12.png');
      await w.click('#cos-favs');
      await w.selectOption('#cos-sort', 'new');
      delete fake.cosmetics.wings_big; fake.st.owned = fake.st.owned.filter(o => o.cosmetic !== 'wings_big'); fake.st.colors = []; delete tester.colors; tester.coins = 0;
      delete fake.cosmetics.cape_shop.rarity; fake.st.wishlist = [];
      ok('(be) sklep i przedmioty 1.2.0: rzadkość, lista życzeń, Stać mnie, potwierdzenie dużego zakupu, kolory, sortowanie, ulubione');

      // Etap 7 (1.2.0): emotka ze sklepu — rodzaj Emotki, miniatura z pozy, podgląd ruchu, zakup, „Pokaż” i pasek ruchu postaci
      fake.cosmetics.emote_robot = { id: 'emote_robot', name: 'Robot', type: 'emote', image_url: null, texture: null, price: 600, rarity: 'epic' };
      tester.coins = 700;
      await w.click('#cos-tabs [data-t="shop"]');
      await w.click('#cos-kinds [data-k="emote"]');
      await w.waitForFunction(() => [...document.querySelectorAll('#cos-box .cosi.shopi')].map(e => e.dataset.id).join() === 'emote_robot');
      assert.ok(await w.$('.cosi[data-id="emote_robot"] svg.emo-thumb'), 'miniatura emotki z pozy');
      await w.click('.cosi[data-id="emote_robot"] b');
      await w.waitForSelector('#cos-emotes[data-now="robot"]', { state: 'attached' });
      await w.click('.cosi[data-id="emote_robot"] button:has-text("Kup")');
      await w.waitForSelector('#buy-go');
      await shot('emote-buy.png');
      await w.click('#buy-go');
      await until(() => fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'emote_robot'));
      await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
      await w.click('#cos-tabs [data-t="mine"]');
      await w.waitForSelector('.cosi[data-id="emote_robot"] button[data-emote="robot"]');
      assert.match(await w.textContent('.cosi[data-id="emote_robot"]'), /W kole emotek w grze/);
      assert.ok(await w.$('#cos-emotes button[data-e="robot"]'), 'kupiona emotka na pasku ruchu postaci');
      await w.click('#cos-emotes button[data-e="stand"]');
      await w.click('.cosi[data-id="emote_robot"] button[data-emote="robot"]');
      await w.waitForSelector('#cos-emotes button.on[data-e="robot"]');
      await shot('emote-mine.png');
      await w.click('#cos-emotes button[data-e="stand"]');
      await w.click('#cos-kinds [data-k="all"]');
      delete fake.cosmetics.emote_robot; fake.st.owned = fake.st.owned.filter(o => o.cosmetic !== 'emote_robot'); tester.coins = 0;
      ok('(bj) emotka ze sklepu: rodzaj Emotki, miniatura z pozy, podgląd ruchu, zakup, „Pokaż” i pasek ruchu postaci');
    }

    // Postać w Kosmetykach (0.47.3): okna z postacią 3D od razu oddają kontekst WebGL (wcześniej po kilkunastu przeglądarka
    // zabierała go postaci w Kosmetykach — pusta, na Macu znikała i wracała), filtr i zakładki nie wczytują drugi raz skina
    // i stroju, a postać bez kontekstu powstaje od nowa w tym samym miejscu i w tym samym stroju
    const glLost = () => w.$eval('#skin3d', c => { const g = c.getContext('webgl2') || c.getContext('webgl'); return !g || g.isContextLost(); });
    fake.cosmetics.cape_view = { id: 'cape_view', name: 'Peleryna podgląd', type: 'cape', image_url: null, price: 50, texture: fake.cosmetics.cape_start.texture };
    await w.click('#cos-tabs [data-t="shop"]');
    await w.waitForSelector('#shop-grid .cosi[data-id="cape_view"]');
    for (let i = 0; i < 20; i++) {
      await w.click('#shop-grid .cosi[data-id="cape_view"] button:has-text("Kup")');
      await w.waitForSelector('#buy canvas');
      await w.waitForTimeout(150);
      await w.press('#buy', 'Escape');
      await w.waitForSelector('#buy', { state: 'detached' });
    }
    await w.click('#cos-tabs [data-t="mine"]');
    await w.waitForSelector('#cos-code');
    assert.equal(await glLost(), false, 'po 20 oknach zakupu postać w Kosmetykach dalej ma kontekst WebGL');
    await w.evaluate(() => {
      const P = skinview3d.SkinViewer.prototype; window.__sv = { skin: 0, cape: 0 };
      for (const [m, k] of [['loadSkin', 'skin'], ['loadCape', 'cape'], ['resetCape', 'cape']]) { const o = P[m]; P[m] = function (...a) { if (this.canvas.id === 'skin3d') window.__sv[k]++; return o.apply(this, a); }; }
    });
    for (const k of ['cape', 'all']) { await w.click(`#cos-kinds .kind[data-k="${k}"]`); await w.waitForSelector(`#cos-kinds .kind.on[data-k="${k}"]`); }
    await w.click('#cos-tabs [data-t="shop"]'); await w.waitForSelector('#shop-grid');
    await w.click('#cos-tabs [data-t="mine"]'); await w.waitForSelector('#cos-code');
    await w.waitForTimeout(500);
    assert.deepEqual(await w.evaluate(() => window.__sv), { skin: 0, cape: 0 }, 'filtr i zakładki nie wczytują skina i stroju od nowa');
    const worn = await w.$eval('#skin3d', c => JSON.stringify(c.dataset));
    await w.$eval('#skin3d', c => { c.dataset.old = '1'; (c.getContext('webgl2') || c.getContext('webgl')).getExtension('WEBGL_lose_context').loseContext(); });
    await w.waitForFunction(() => { const c = document.getElementById('skin3d'); return c && !c.dataset.old && c.isConnected; }, null, { timeout: 6000 });
    assert.equal(await glLost(), false, 'nowa postać ma kontekst WebGL');
    await w.waitForFunction(b => JSON.stringify(document.getElementById('skin3d').dataset) === b, worn, { timeout: 5000 });
    delete fake.cosmetics.cape_view;
    ok('(az) postać w Kosmetykach: 20 okien zakupu, filtr i zakładki bez wczytywania od nowa, nowa postać po utracie kontekstu WebGL');

    // Zestawy kosmetyków (0.47.3): założone pod nazwą, założenie jednym kliknięciem (zdejmuje resztę), usunięcie
    const eqOld = tester.equipped;
    tester.equipped = { hat: 'hat_shop' };
    await w.click('.nav[data-p="cos"]:not([data-tab="shop"])');
    await w.waitForSelector('#cos-outfits');
    assert.match(await w.textContent('#cos-outfits'), /Zestawy.*zapisz je jako zestaw/s, 'zachęta bez zestawów');
    await w.click('#of-save');
    await w.waitForFunction(() => /od 1 do 24 znaków/.test(document.querySelector('#cos-outfits .of-err').textContent), null, { timeout: 5000 });
    await w.fill('#of-name', 'Na co dzień');
    await w.click('#of-save');
    await w.waitForSelector('#cos-outfits .of-chip');
    assert.deepEqual(fake.st.outfits.map(o => [o.name, o.items]), [['Na co dzień', { hat: 'hat_shop' }]]);
    tester.equipped = { cape: 'cape_shop' };
    await w.click('.nav[data-p="cos"]:not([data-tab="shop"])');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.back === 'cape');
    await w.click('#cos-outfits .of-wear');
    await w.waitForFunction(() => { const d = document.getElementById('skin3d').dataset; return d.hat === '1' && d.back === ''; });
    assert.deepEqual(tester.equipped, { hat: 'hat_shop' }, 'zestaw zdjął pelerynę i założył czapkę');
    await w.waitForSelector('.toast:has-text("Założono zestaw")');
    await w.locator('#cos-outfits').scrollIntoViewIfNeeded();
    await shot('cos-outfits.png');
    await w.click('#cos-outfits .of-x');
    await w.click('#cfm-ok');
    await w.waitForFunction(() => !document.querySelector('#cos-outfits .of-chip'));
    assert.equal(fake.st.outfits.length, 0, 'usunięty');
    tester.equipped = eqOld;
    ok('(bb) zestawy kosmetyków: zapis założonych, założenie jednym kliknięciem, usunięcie');

    // Święta (0.25.0): maska i wysoka czapka na podglądzie, kolekcja w sklepie z datą końca, nagroda świąteczna i kalendarz
    // adwentowy na stronie głównej (dzień w atrapie: 5 grudnia), wyłączenie motywów w Ustawieniach. Tekstury z schema.sql.
    const seededP = id => new RegExp("\\('" + id + "', '[^']*', '\\w+', \\w+, '(data:image/png;base64,[^']+)'\\)").exec(fs.readFileSync(path.join(__dirname, '../../supabase/schema.sql'), 'utf8'))[1];
    for (const [id, name, type, price] of [['adwent_mask_broda', 'Broda Mikołaja', 'mask', null], ['zima_hat_renifer', 'Rogi renifera', 'hat', 600], ['zima_hat_elf', 'Czapka elfa', 'hat', 500], ['adwent_hat_pompon', 'Czapka z pomponem', 'hat', null], ['zima_hat_balwan', 'Bałwan', 'hat', 700]])
      fake.cosmetics[id] = { id, name, type, price, image_url: null, texture: seededP(id) };
    // wysoka czapka (dwie kostki, bez modelu): od 1.3.0 wszystkie czapki z schema.sql mają model 3D, więc tekstura z test/fixtures
    fake.cosmetics.zima_hat_balwan.texture = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '../fixtures/czapka-wysoka.png')).toString('base64');
    fake.st.owned.push({ user: tester.id, cosmetic: 'adwent_mask_broda', at: new Date().toISOString() }, { user: tester.id, cosmetic: 'zima_hat_renifer', at: new Date().toISOString() },
      { user: tester.id, cosmetic: 'zima_hat_balwan', at: new Date().toISOString() });
    await w.click('.nav[data-p="home"]');
    await w.click('.nav[data-p="cos"]');
    await w.waitForSelector('.cosi[data-id="adwent_mask_broda"] canvas.headth');
    assert.equal(await w.$eval('.cosi[data-id="zima_hat_balwan"] canvas.headth', c => c.height), 72, 'miniatura wysokiej czapki z drugą kostką');
    // rogi renifera mają model 3D w teksturze (0.33.0): miniatura modelu z boku i z góry
    assert.ok(await w.$eval('.cosi[data-id="zima_hat_renifer"] canvas.headth', c => c.classList.contains('modelth') && c.getContext('2d').getImageData(0, 0, 128, 128).data.some((v, i) => i % 4 === 3 && v > 0)), 'miniatura czapki z modelem');
    assert.match(await w.textContent('.cosi[data-id="adwent_mask_broda"]'), /Broda Mikołaja/);
    await w.click('.cosi[data-id="adwent_mask_broda"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.mask === '1');
    await w.click('.cosi[data-id="zima_hat_balwan"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.hat === 'tall' && document.getElementById('skin3d').dataset.mask === '1');
    await w.click('.cosi[data-id="zima_hat_renifer"] b');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.hat === 'model' && document.getElementById('skin3d').dataset.mask === '1');
    await w.$eval('#skin3d', el => el.scrollIntoView({ block: 'start' }));
    await w.waitForTimeout(1500);
    await shot('swieta-try.png');
    await w.click('.cosi[data-id="adwent_mask_broda"] .b');
    await w.waitForFunction(() => /Założona/.test(document.querySelector('.cosi[data-id="adwent_mask_broda"]').textContent));
    assert.equal(tester.equipped.mask, 'adwent_mask_broda', 'maska to osobne miejsce (razem z czapką)');
    await w.click('.cosi[data-id="adwent_mask_broda"] .b');
    await w.waitForFunction(() => document.querySelector('.cosi[data-id="adwent_mask_broda"] .b').textContent === 'Załóż');
    // 5 grudnia: Boże Narodzenie trwa — kolekcja w sklepie, nagroda świąteczna i 5 okienek kalendarza
    const boze = fake.st.themes.find(t => t.id === 'boze');
    Object.assign(boze, { items: ['zima_hat_renifer', 'zima_hat_elf'], gift_coins: 50, gift_cosmetic: 'adwent_hat_pompon' });
    fake.st.today = '2026-12-05';
    tester.coins = 0;
    // powiadomienie raz o nagrodzie świątecznej i o dzisiejszym okienku kalendarza (main.js sprawdza co minutę)
    const ud = await app.evaluate(({ app }) => app.getPath('userData'));
    const holidaySeen = () => { try { return JSON.parse(fs.readFileSync(path.join(ud, 'mib-state.json'), 'utf8')).holidaySeen || []; } catch { return []; } };
    await until(() => holidaySeen().includes('g:boze:2027-01-06') && holidaySeen().includes('a:2026:5'), 75000);
    await w.click('#cos-tabs [data-t="shop"]');
    await w.waitForSelector('.shop-col[data-theme="boze"] .cosi[data-id="zima_hat_elf"]');
    assert.match(await w.textContent('.shop-col[data-theme="boze"]'), /Kolekcja.*Boże Narodzenie.*do 6\.01\.2027.*jeszcze \d+ dni/s, 'kolekcja z datą końca');
    assert.match(await w.textContent('.shop-col[data-theme="boze"] .cosi[data-id="zima_hat_renifer"]'), /Masz/);
    await w.$eval('.shop-col', el => el.scrollIntoView({ block: 'start' }));
    await shot('swieta-shop.png');
    await w.click('#cos-tabs [data-t="mine"]');
    await w.click('.nav[data-p="home"]');
    await w.evaluate(() => mibProfileUI.holidays());
    // w adwencie jedna karta (od 1.2.2): kalendarz z informacją o nagrodzie, nagroda świąteczna w oknie kalendarza
    await w.waitForSelector('#hol-adv');
    assert.equal(await w.$$eval('#hol-home .card', l => l.length), 1, 'jedna karta zamiast dwóch');
    assert.match(await w.textContent('#hol-adv'), /Kalendarz adwentowy.*5 okienek do otwarcia.*nagroda świąteczna/s);
    await shot('swieta-home.png');
    await w.click('#hol-adv-go');
    await w.waitForSelector('#adv .adv-gift[data-theme="boze"]');
    assert.match(await w.textContent('#adv .adv-gift'), /Nagroda świąteczna.*Boże Narodzenie.*50 MiB Coins \+ Czapka z pomponem.*Odbierz do 6\.01\.2027/s);
    await w.click('#adv .adv-gift button');
    await until(() => tester.coins === 50 && fake.st.owned.some(o => o.user === tester.id && o.cosmetic === 'adwent_hat_pompon'));
    await w.waitForFunction(() => !document.querySelector('#adv .adv-gift'));
    await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
    await w.waitForFunction(() => !/nagroda świąteczna/.test(document.getElementById('hol-adv').textContent), null, { timeout: 5000 });
    await w.waitForSelector('#adv .adv-win.ready');
    assert.equal((await w.$$('#adv .adv-win.ready')).length, 5, 'okienka 1–5 do otwarcia');
    assert.equal(await w.isDisabled('#adv .adv-win[data-day="6"]'), true, 'jutrzejsze okienko zamknięte');
    await w.click('#adv .adv-win[data-day="5"]');
    await w.waitForSelector('#adv .adv-win[data-day="5"].open');
    assert.match(await w.textContent('#adv .adv-win[data-day="5"]'), /\+20/);
    assert.equal(tester.coins, 70);
    await w.waitForTimeout(600);
    await shot('swieta-advent.png');
    await w.press('#adv', 'Escape');
    await w.waitForFunction(() => /4 okienka do otwarcia/.test(document.getElementById('hol-adv').textContent));
    // zaległe okienko 26 grudnia, potem kalendarz zamknięty
    fake.st.today = '2026-12-27';
    await w.evaluate(() => mibProfileUI.holidays());
    await w.waitForFunction(() => !document.getElementById('hol-adv'));
    fake.st.today = null;
    // historia coinsów: nagroda świąteczna i okienko kalendarza
    await w.click('.nav[data-p="cos"]');
    await w.click('#cos-tabs [data-t="log"]');
    await w.waitForSelector('#cos-log .cl-row');
    const log2 = await w.$$eval('#cos-log .cl-row', l => l.map(r => r.textContent));
    assert.match(log2[0], /Kalendarz adwentowy · 5 grudnia.*\+20/s);
    assert.match(log2[1], /Nagroda świąteczna: Boże Narodzenie.*\+50/s);
    await w.click('#cos-tabs [data-t="mine"]');
    // Ustawienia: bez motywów świątecznych zwykły wygląd, po włączeniu wraca motyw z dzisiejszej daty
    const themeNow = require('../../lib/profile').themeNow(fake.st.themes);
    await w.click('.nav[data-p="set"]');
    await w.click('.stab[data-st="look"]');
    assert.equal(await w.isChecked('#s-themes'), true);
    await w.uncheck('#s-themes');
    await w.waitForFunction(() => !/\bt-|themed/.test(document.documentElement.className));
    assert.equal(await w.evaluate(() => document.querySelectorAll('#hero .hol, #hw .deco').length), 0, 'bez motywu bez ozdób');
    await w.check('#s-themes');
    await w.waitForFunction(id => !id || document.documentElement.classList.contains('t-' + id), themeNow);
    // 0.47.0: wybór motywu launchera w czasie święta działa od razu — święto chowa się do swojego końca, „Pokaż motyw świąteczny” wraca
    const walF = fake.st.themes.find(t => t.id === 'walentynki');
    walF.forced = true;
    await w.evaluate(() => MibThemes.refresh());
    await w.waitForFunction(() => document.documentElement.classList.contains('t-walentynki'));
    assert.match(await w.textContent('#s-hol'), /Teraz trwa motyw świąteczny: Walentynki/);
    // od 0.47.0 kafelek otwiera edytor motywu: podgląd drugiego launchera, launcher zmienia się dopiero po „Zapisz”
    await w.click('#s-style .sty[data-s="ocean"]');
    await w.waitForSelector('#ted.on');
    assert.match(await w.textContent('#ted-hol'), /Walentynki/);
    await w.waitForFunction(() => { const d = document.getElementById('ted-frame').contentDocument; return d && d.getElementById('app') && d.documentElement.dataset.style === 'ocean'; });
    assert.equal(await w.evaluate(() => document.documentElement.classList.contains('t-walentynki')), true, 'przed zapisem launcher bez zmian');
    await w.click('#ted-save');
    await w.waitForFunction(() => !document.getElementById('ted').classList.contains('on'));
    await w.waitForFunction(() => !document.documentElement.classList.contains('themed') && document.documentElement.dataset.style === 'ocean');
    assert.equal(await w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am').trim()), '#38bdf8', 'kolory Oceanu, nie święta');
    assert.match(await w.textContent('#s-hol'), /Motyw świąteczny Walentynki schowany do/);
    await w.waitForSelector('.toast:has-text("Motyw świąteczny schowany do końca święta")');
    await w.click('#s-hol-show');
    await w.waitForFunction(() => document.documentElement.classList.contains('t-walentynki') && document.documentElement.classList.contains('themed'));
    await w.evaluate(() => { setStyle(null); MibThemes.unskip(); });
    // 0.47.0: szczegóły wyglądu — zaokrąglenie rogów, czcionka, ilość cząsteczek (zapis w miblook, na profilu „look”)
    await w.evaluate(() => MibThemes.skipNow());
    const frameAttr = n => w.evaluate(k => document.getElementById('ted-frame').contentDocument.documentElement.dataset[k] || null, n);
    // Anuluj: zmiany tylko w podglądzie, launcher bez zmian
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on');
    await w.waitForFunction(() => document.getElementById('ted-frame').contentDocument?.getElementById('app'));
    await w.click('#s-radius button[data-r="round"]');
    assert.equal(await frameAttr('radius'), 'round', 'podgląd: mocno zaokrąglone');
    await w.click('#ted-cancel');
    await w.waitForFunction(() => !document.getElementById('ted').classList.contains('on'));
    assert.equal(await w.evaluate(() => document.documentElement.dataset.radius || null), null, 'Anuluj: bez zmian');
    // Zapisz
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on');
    await w.waitForFunction(() => document.getElementById('ted-frame').contentDocument?.getElementById('app'));
    await w.click('#s-radius button[data-r="square"]');
    await w.selectOption('#s-font', 'pixel');
    await w.click('#ted-tabs [data-tab="more"]'); await w.selectOption('#s-fxn', 'low');
    assert.equal(await frameAttr('font'), 'pixel');
    await w.click('#ted-save');
    assert.deepEqual(await w.evaluate(() => ({ r: getComputedStyle(document.documentElement).getPropertyValue('--r').trim(), pixel: /Pixelify/.test(getComputedStyle(document.querySelector('.nav')).fontFamily), look: JSON.parse(localStorage.getItem('miblook')) })),
      { r: '3px', pixel: true, look: { r: 'square', f: 'pixel', n: 'low', dim: 55, blur: 0 } });
    assert.equal((await w.$$('#s-style .sty')).length, 13, 'MiB, 11 gotowych i Własny');
    // Zresetuj: wygląd MiB w podglądzie, po „Zapisz” w launcherze
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on');
    await w.waitForFunction(() => document.getElementById('ted-frame').contentDocument?.getElementById('app'));
    await w.click('#ted-reset');
    assert.equal(await frameAttr('radius'), null);
    await w.click('#ted-save');
    await w.waitForFunction(() => !document.documentElement.dataset.radius && !document.documentElement.dataset.font);
    assert.deepEqual(await w.evaluate(() => JSON.parse(localStorage.getItem('miblook'))), { r: 'soft', f: 'geist', n: 'normal', dim: 55, blur: 0 });
    await w.evaluate(() => MibThemes.unskip());
    walF.forced = false;
    await w.evaluate(() => MibThemes.refresh());
    await w.waitForFunction(id => !id || document.documentElement.classList.contains('t-' + id), themeNow);
    tester.coins = 0;
    ok('(ap) święta: maska i wysoka czapka, kolekcja w sklepie, nagroda świąteczna, kalendarz adwentowy, wyłączenie motywów, własny motyw w czasie święta');

    // Pety, ogony i plecaki (0.34.0): filtr kategorii, wszystko naraz na postaci, ustawienia peta (tryb, strona, imię)
    for (const [id, name, type, price] of [['pet_kotek', 'Kotek', 'pet', 1500], ['tail_koci', 'Koci ogon', 'tail', 800], ['back_mib', 'Plecak MiB', 'back', 1000]])
      fake.cosmetics[id] = { id, name, type, price, image_url: null, texture: seededP(id) };
    for (const id of ['pet_kotek', 'tail_koci', 'back_mib']) fake.st.owned.push({ user: tester.id, cosmetic: id, at: new Date().toISOString() });
    await w.click('.nav[data-p="home"]');
    await w.click('.nav[data-p="cos"]');
    await w.waitForSelector('#cos-kinds [data-k="pet"]');
    // pasek rodzajów (0.35.0): jedna linia, ikona i liczba moich przedmiotów danego rodzaju
    assert.equal(await w.textContent('#cos-kinds [data-k="pet"] .kn'), '1', 'jeden pet');
    assert.equal(await w.textContent('#cos-kinds [data-k="all"] .kn'), String(fake.st.owned.filter(o => o.user === tester.id).length), 'wszystkie moje');
    assert.equal(new Set(await w.$$eval('#cos-kinds .kind', l => l.map(b => Math.round(b.getBoundingClientRect().top)))).size, 1, 'rodzaje w jednej linii');
    assert.equal(await w.$$eval('#cos-kinds .kind svg', l => l.length), 10, 'ikony (od 1.2.0 także Emotki)');
    await w.locator('#cos-kinds').screenshot({ path: path.join(OUT, 'cos-kinds.png') });
    await w.click('#cos-kinds [data-k="pet"]');
    await w.waitForFunction(() => [...document.querySelectorAll('.cosi')].every(c => c.dataset.id.startsWith('pet_')) && document.querySelector('.cosi[data-id="pet_kotek"] canvas.modelth'));
    await w.click('#cos-kinds [data-k="all"]');
    for (const id of ['pet_kotek', 'tail_koci', 'back_mib']) {
      await w.click(`.cosi[data-id="${id}"] .b`);
      await w.waitForFunction(i => /Założon/.test(document.querySelector(`.cosi[data-id="${i}"]`).textContent), id);
    }
    assert.deepEqual([tester.equipped.pet, tester.equipped.tail, tester.equipped.back], ['pet_kotek', 'tail_koci', 'back_mib'], 'pet, ogon i plecak naraz');
    await w.waitForFunction(() => { const d = document.getElementById('skin3d').dataset; return d.pet === 'fly' && d.tail === '1' && d.pack === '1'; });
    await w.waitForSelector('#pet-cfg');
    await w.click('#pet-cfg [data-k="mode"] [data-v="walk"]');
    await w.waitForFunction(() => document.getElementById('skin3d').dataset.pet === 'walk');
    await w.click('#pet-cfg [data-k="side"] [data-v="right"]');
    await w.waitForFunction(() => document.querySelector('#pet-cfg [data-k="side"] [data-v="right"]').classList.contains('on'));
    await w.fill('#pet-name', 'Mruczek');
    await w.click('#pet-name-save');
    await w.waitForSelector('.toast:has-text("Imię peta zapisane.")');
    assert.deepEqual(tester.pet, { mode: 'walk', side: 'right', name: 'Mruczek' }, 'ustawienia peta w bazie');
    await w.fill('#pet-name', 'x'.repeat(16) + 'y');
    assert.equal(await w.inputValue('#pet-name'), 'x'.repeat(16), 'pole przyjmuje najwyżej 16 znaków');
    await w.$eval('#skin3d', el => el.scrollIntoView({ block: 'start' }));
    await w.waitForTimeout(800);
    await shot('pety.png');
    for (const id of ['pet_kotek', 'tail_koci', 'back_mib']) await w.click(`.cosi[data-id="${id}"] .b`);
    await w.waitForFunction(() => !document.getElementById('pet-cfg'));
    ok('(at) pety, ogony i plecaki: kategoria, wszystko naraz, tryb, strona i imię peta');

    // Znajomi: zaproszenie po nicku, zaproszenie od kogoś innego, znajomy w grze z serwerem
    const now = new Date().toISOString();
    const kolega = { id: 'u-kolega', email: 'k@mib.pl', password: 'x', nick: 'Kolega', num: 50, created: now, mcName: 'Kolega_MC' };
    const ziomek = { id: 'u-ziomek', email: 'z@mib.pl', password: 'x', nick: 'Ziomek', num: 51, created: now };
    fake.st.users.push(kolega, ziomek);
    const me = fake.st.users.find(u => u.nick === 'Tester_1');
    fake.st.friends.push({ from: ziomek.id, to: me.id, accepted: false });
    fake.st.presence[kolega.id] = { at: Date.now(), playing: true, version: '1.21.11', server: 'play.mib.pl' };
    await w.click('.nav[data-p="friends"]');
    await w.waitForSelector('#fr-who');
    await w.waitForFunction(() => /Ziomek/.test(document.getElementById('fr-list').textContent));
    assert.equal(await w.textContent('.nav[data-p="friends"] .cnt'), '1', 'licznik zaproszeń przy Znajomi');
    await w.fill('#fr-who', 'Nikt');
    await w.click('#fr-add');
    await w.waitForFunction(() => /Nie ma gracza/.test(document.querySelector('#friends-box .err').textContent));
    await w.fill('#fr-who', 'kolega');
    await w.click('#fr-add');
    await w.waitForFunction(() => /Wysłane zaproszenia/.test(document.getElementById('fr-list').textContent));
    fake.st.friends.find(f => f.to === kolega.id).accepted = true; // Kolega przyjął zaproszenie
    await w.click('#fr-list .frow:has-text("Ziomek") button:has-text("Przyjmij")');
    await w.waitForFunction(() => /Twoi znajomi \(2\)/.test(document.getElementById('fr-list').textContent));
    assert.match(await w.textContent('#fr-list .frow.st-game'), /Kolega.*W grze · play\.mib\.pl · 1\.21\.11.*Dołącz/);
    assert.equal(await w.isVisible('.nav[data-p="friends"] .cnt'), false, 'po przyjęciu licznik znika');
    assert.ok(fake.st.presence[me.id] && fake.st.presence[me.id].playing === false, 'launcher zgłasza obecność gracza');
    await w.waitForTimeout(300);
    await shot('friends.png');
    ok('(r) znajomi: zaproszenia, przyjęcie, znajomy w grze z serwerem i przyciskiem Dołącz');

    // Zaproszenie do gry od znajomego: sekcja na górze, licznik, Odrzuć
    assert.equal(await w.$('#fr-list button:has-text("Zaproś do gry")'), null, 'bez gry na serwerze nie ma „Zaproś do gry”');
    fake.st.invites.push({ from: kolega.id, to: me.id, server: 'play.mib.pl', version: '1.21.11', at: Date.now() });
    await w.click('.nav[data-p="friends"]');
    await w.waitForFunction(() => /Zaproszenia do gry \(1\)/.test(document.getElementById('fr-list').textContent));
    assert.match(await w.textContent('#fr-list .ginv'), /Kolega.*Zaprasza na play\.mib\.pl · 1\.21\.11.*Dołącz.*Odrzuć/);
    await w.waitForFunction(() => document.querySelector('.nav[data-p="friends"] .cnt').textContent === '1');
    await shot('friends-invite.png');
    await w.click('#fr-list .ginv button:has-text("Odrzuć")');
    await w.waitForFunction(() => !document.querySelector('#fr-list .ginv'));
    assert.equal(fake.st.invites.length, 0, 'odrzucone zaproszenie znika z bazy');
    await w.waitForFunction(() => document.querySelector('.nav[data-p="friends"] .cnt').hidden);
    ok('(v) zaproszenie do gry od znajomego: sekcja, licznik i Odrzuć');

    // Wiadomości: od znajomego (licznik i „Napisz (1)”), rozmowa w oknie, odpowiedź Enterem, przeczytanie
    fake.st.messages.push({ id: ++fake.st.msgId, from: kolega.id, to: me.id, body: 'Siema, gramy?', at: new Date().toISOString(), read: false });
    await w.click('.nav[data-p="friends"]');
    await w.waitForFunction(() => /Napisz \(1\)/.test(document.getElementById('fr-list').textContent));
    await w.waitForFunction(() => document.querySelector('.nav[data-p="friends"] .cnt').textContent === '1');
    await w.click('#fr-list .frow:has-text("Kolega") .chat-b');
    await w.waitForSelector('#chat .msg:has-text("Siema, gramy?")');
    // główka skina Kolegi z lewej przy nicku: w nagłówku i przy jego wiadomościach (0.38.0)
    assert.ok(await w.$('#chat .chat-head img.head[data-mc="Kolega_MC"]'), 'główka w nagłówku rozmowy');
    assert.equal(await w.textContent('#chat .mrow:has-text("Siema, gramy?") .who'), 'Kolega');
    assert.ok(await w.$('#chat .mrow:has-text("Siema, gramy?") > img.head[data-mc="Kolega_MC"]'), 'główka przy nicku w wiadomości');
    assert.ok(await w.$('#fr-list .frow:has-text("Kolega") img.head[data-mc="Kolega_MC"]'), 'główka na liście znajomych');
    await w.waitForFunction(() => document.querySelector('.nav[data-p="friends"] .cnt').hidden);
    assert.ok(fake.st.messages[0].read, 'otwarta rozmowa oznacza wiadomość jako przeczytaną');
    await w.fill('#chat-in', 'Jasne, wchodzę!');
    await w.press('#chat-in', 'Enter');
    await w.waitForSelector('#chat .msg.me:has-text("Jasne, wchodzę!")');
    assert.equal(await w.inputValue('#chat-in'), '', 'pole czyste po wysłaniu');
    const sent = fake.st.messages.find(m => m.from === me.id);
    assert.ok(sent && sent.to === kolega.id && sent.body === 'Jasne, wchodzę!', 'wiadomość trafiła do bazy');
    sent.read = true; // Kolega przeczytał
    await w.waitForFunction(() => /przeczytana/.test(document.querySelector('#chat .msg.me small').textContent), null, { timeout: 8000 });
    await shot('chat.png');
    await w.press('#chat-in', 'Escape');
    await w.waitForFunction(() => !document.getElementById('chat'));
    ok('(w) wiadomości do znajomego: licznik, okno rozmowy, wysyłanie Enterem, przeczytane');

    // (bf) 1.2.0: odpowiedź z cytatem, reakcja, „pisze…”, hasło nie wychodzi, ostrzeżenie przed podszywaniem, przypięcie, sesje
    {
      await w.click('#fr-list .frow:has-text("Kolega") .chat-b');
      await w.waitForSelector('#chat .msg:has-text("Siema, gramy?")');
      await w.hover('#chat .msg:has-text("Siema, gramy?")');
      await w.click('#chat .msg:has-text("Siema, gramy?") .rxb:has-text("🔥")');
      await until(() => (fake.st.reactions || []).some(r => r.user === me.id && r.emoji === '🔥'));
      await w.waitForSelector('#chat .msg:has-text("Siema, gramy?") .rx.on:has-text("🔥")');
      await w.hover('#chat .msg:has-text("Siema, gramy?")');
      await w.click('#chat .msg:has-text("Siema, gramy?") .rxb.rep');
      await w.waitForSelector('#chat-reply:not([hidden])');
      await w.fill('#chat-in', 'Za 5 minut');
      await w.press('#chat-in', 'Enter');
      await w.waitForSelector('#chat .msg.me:has-text("Za 5 minut") .quote:has-text("Siema, gramy?")');
      assert.ok(fake.st.messages.some(m => m.body === 'Za 5 minut' && m.reply === fake.st.messages[0].id), 'odpowiedź z cytatem w bazie');
      const before = fake.st.messages.length;
      await w.fill('#chat-in', 'moje hasło: Kotek123');
      await w.press('#chat-in', 'Enter');
      await w.waitForFunction(() => /wygląda na hasło albo token/.test(document.getElementById('chat-err').textContent));
      assert.equal(fake.st.messages.length, before, 'hasło nie wyszło');
      await w.fill('#chat-in', '');
      fake.st.typing = { [kolega.id + '>' + me.id]: Date.now() };
      await w.waitForSelector('#chat-typing:not([hidden])', { timeout: 8000 });
      assert.equal(await w.$('#chat-imp'), null, 'zwykły nick bez ostrzeżenia');
      await shot('chat-12.png');
      await w.press('#chat-in', 'Escape');
      await w.waitForFunction(() => !document.getElementById('chat'));
      // nick udający administrację: ostrzeżenie i zgłoszenie z powodem „podszywa się”
      const was = kolega.nick; kolega.nick = 'MiB_Admin';
      await w.evaluate(() => mibProfileUI.refresh());
      await w.click('.nav[data-p="friends"]');
      await w.waitForSelector('#fr-list .frow:has-text("MiB_Admin") .chat-b');
      await w.hover('#fr-list .frow:has-text("MiB_Admin")');
      await w.click('#fr-list .frow:has-text("MiB_Admin") .fpin');
      await w.waitForSelector('#fr-list .frow.pinned:has-text("MiB_Admin")');
      await w.click('#fr-list .frow:has-text("MiB_Admin") .chat-b');
      await w.waitForSelector('#chat-imp');
      await w.click('#chat-imp .b');
      assert.equal(await w.inputValue('#rp-reason'), 'impersonation');
      await w.press('#report form', 'Escape').catch(() => {});
      await w.evaluate(() => { const r = document.getElementById('report'); if (r) r.remove(); });
      await w.press('#chat-in', 'Escape');
      kolega.nick = was; kolega.verified = 'admin';
      await w.evaluate(() => mibProfileUI.refresh());
      await w.click('.nav[data-p="friends"]');
      await w.waitForSelector('#fr-list .frow:has-text("Kolega") .tag.verif');
      delete kolega.verified;
      // aktywne sesje na stronie Profil MiB
      fake.st.otherSessions = { [me.id]: [{ id: 'sess-2', label: 'macOS · MiB Client Beta 1.2', created_at: new Date().toISOString(), last_at: new Date().toISOString() }] };
      await w.click('#plbox');
      await w.waitForSelector('#pf-sess .sess-r.cur');
      assert.match(await w.textContent('#pf-sess'), /Ten komputer.*macOS · MiB Client Beta 1\.2/s);
      await w.click('#pf-sess-all');
      await w.click('#cfm-ok');
      await until(() => fake.st.otherSessions[me.id].length === 0);
      await w.waitForFunction(() => document.querySelectorAll('#pf-sess .sess-r').length === 1);
      ok('(bf) czat 1.2.0: reakcja, odpowiedź z cytatem, hasło zatrzymane, „pisze…”, podszywanie się, przypięcie, znaczek, aktywne sesje');
    }

    // Zgłoszenie wiadomości z rozmowy: powód, opis, kopia rozmowy trafia do twórcy
    fake.st.messages.push({ id: ++fake.st.msgId, from: kolega.id, to: me.id, body: 'Jesteś noobem, kurwa', at: new Date().toISOString(), read: false });
    await w.click('.nav[data-p="friends"]');
    await w.click('#fr-list .frow:has-text("Kolega") .chat-b');
    await w.waitForSelector('#chat .msg:has-text("Jesteś noobem, k****")');
    assert.equal(await w.$('#chat .msg:has-text("kurwa")'), null, 'filtr wulgaryzmów w rozmowie');
    await w.click('#chat .msg:has-text("Jesteś noobem") .rep-b');
    await w.waitForSelector('#report blockquote.rp-msg:has-text("Jesteś noobem, k****")');
    await w.selectOption('#rp-reason', 'insult');
    await w.fill('#rp-note', 'Obraża mnie od rana');
    await shot('report.png');
    await w.click('#rp-send');
    await w.waitForFunction(() => !document.getElementById('report'));
    const rep = fake.st.reports[0];
    assert.ok(rep && rep.user === kolega.id && rep.reason === 'insult' && rep.note === 'Obraża mnie od rana', 'zgłoszenie w bazie');
    assert.deepEqual(rep.messages.filter(m => m.reported).map(m => m.body), ['Jesteś noobem, kurwa'], 'kopia zgłoszonej wiadomości (bez filtra, dla twórcy)');
    assert.ok(await w.$('#chat'), 'bez blokady rozmowa zostaje otwarta');
    await w.press('#chat-in', 'Escape');
    await w.waitForFunction(() => !document.getElementById('chat'));
    ok('(ab) zgłoszenie wiadomości z rozmowy: powód, opis i kopia rozmowy');

    // Party (0.38.0): „Do party” przy znajomym, karta party, czat party, „Lider gra na X — Dołącz”, wyjście, zaproszenie od innego
    await w.click('.nav[data-p="friends"]');
    await w.waitForSelector('#fr-list .frow:has-text("Kolega") .fmenu');
    await w.click('#fr-list .frow:has-text("Kolega") .fmenu summary'); // od 1.3.0 w menu „⋯”
    await w.click('#fr-list .frow:has-text("Kolega") button:has-text("Do party")');
    await w.waitForSelector('.toast:has-text("Zaproszenie do party wysłane do Kolega")');
    const pty = fake.st.parties[0];
    assert.ok(pty && pty.leader === me.id && pty.invites.some(i => i.to === kolega.id), 'party w bazie z zaproszeniem');
    await w.waitForFunction(() => /Party \(1\/8\).*Zaproszeni: Kolega/s.test((document.getElementById('party-card') || {}).textContent || ''));
    assert.equal(await w.$('#fr-list .frow:has-text("Kolega") button:has-text("Do party")'), null, 'zaproszony już bez „Do party”');
    pty.invites = []; pty.members.push({ user: kolega.id, at: Date.now() }); // Kolega dołączył
    await w.evaluate(() => mib.call('party:check'));
    await w.waitForFunction(() => /Party \(2\/8\)/.test((document.getElementById('party-card') || {}).textContent || ''));
    assert.match(await w.textContent('#party-card'), /Tester_1.*Lider.*\(Ty\).*Kolega.*W grze · play\.mib\.pl · 1\.21\.11.*Wyrzuć/s);
    assert.ok(await w.$('#party-card .prow:has-text("Kolega") img.head[data-mc="Kolega_MC"]'), 'główka członka party');
    assert.equal(await w.$('#party-card .prow:has-text("Kolega") button:has-text("Dołącz")'), null, 'Kolega nie jest liderem: bez Dołącz w party');
    await shot('party.png');
    // czat party
    await w.click('#party-chat');
    await w.waitForSelector('#pchat .empty');
    pty.messages.push({ id: ++fake.st.msgId, from: kolega.id, body: 'Wbijajcie, kurwa szybko', at: new Date().toISOString() });
    await w.waitForSelector('#pchat .mrow:has-text("Wbijajcie, k**** szybko") .who:has-text("Kolega")', { timeout: 8000 });
    assert.ok(await w.$('#pchat .mrow:has-text("Wbijajcie") > img.head[data-mc="Kolega_MC"]'), 'główka przy nicku na czacie party');
    assert.ok(await w.$('#pchat-who img.head[data-mc="Kolega_MC"]'), 'główki członków w nagłówku czatu party');
    await w.fill('#pchat-in', 'Już idę!');
    await w.press('#pchat-in', 'Enter');
    await w.waitForSelector('#pchat .msg.me:has-text("Już idę!")');
    assert.ok(pty.messages.some(m => m.from === me.id && m.body === 'Już idę!'), 'wiadomość party w bazie');
    await shot('party-chat.png');
    await w.press('#pchat-in', 'Escape');
    await w.waitForFunction(() => !document.getElementById('pchat'));
    // Kolega zostaje liderem i gra na serwerze: okienko „Lider gra na X — Dołącz” i Dołącz przy liderze
    pty.leader = kolega.id;
    await w.evaluate(() => mib.call('party:check'));
    await w.waitForSelector('#party-pop #pp-join');
    assert.match(await w.textContent('#party-pop'), /Lider Kolega gra na play\.mib\.pl \(Minecraft 1\.21\.11\).*Dołącz.*Później/s);
    await shot('party-pop.png');
    await w.click('#pp-x');
    await w.waitForFunction(() => document.querySelector('#party-card .prow:has(.tag.lead)') && /Kolega/.test(document.querySelector('#party-card .prow:has(.tag.lead)').textContent));
    assert.ok(await w.$('#party-card .prow:has-text("Kolega") button:has-text("Dołącz")'), 'Dołącz przy liderze w grze');
    assert.equal(await w.$('#party-card button:has-text("Wyrzuć")'), null, 'członek nie wyrzuca');
    // wyjście z party (okno potwierdzenia)
    await w.click('#party-leave');
    await w.click('#cfm-ok');
    await w.waitForFunction(() => !document.getElementById('party-card')); // bez party nie ma pustej karty (od 1.3.0)
    assert.ok(!fake.st.parties.some(x => x.members.some(m => m.user === me.id)), 'wyszedł z party');
    // zaproszenie do party od Kolegi: dymek, licznik przy Znajomi, Odrzuć
    fake.st.parties[0].invites.push({ to: me.id, from: kolega.id, at: new Date().toISOString() });
    await w.evaluate(() => mib.call('party:check'));
    await w.waitForSelector('.toast:has-text("Kolega zaprasza Cię do party")');
    await w.waitForSelector('#fr-list .pinv:has-text("Zaprasza Cię do party (1/8)")');
    await w.waitForFunction(() => document.querySelector('.nav[data-p="friends"] .cnt').textContent === '1');
    await w.click('#fr-list .pinv button:has-text("Odrzuć")');
    await w.waitForFunction(() => !document.querySelector('#fr-list .pinv'));
    assert.equal(fake.st.parties[0].invites.length, 0, 'odrzucone zaproszenie do party');
    ok('(ax) party: Do party, karta z liderem, czat party, „Lider gra na X — Dołącz”, wyjście i zaproszenie od innego');

    // Karta znajomego: postać w jego kosmetykach, odznaki, osiągnięcia; Zablokuj i Odblokuj
    fake.st.owned.push({ user: kolega.id, cosmetic: 'cape_start', at: now });
    kolega.equipped = { cape: 'cape_start' }; kolega.playtime = 720; kolega.launches = 12;
    kolega.bio = 'Gram PvP co wieczór'; kolega.favServer = 'play.example.pl';
    await w.click('#fr-list .fr-name:has-text("Kolega")');
    await w.waitForFunction(() => /Peleryna Start/.test((document.querySelector('#fcard .fc-body') || {}).textContent || ''));
    assert.match(await w.textContent('#fcard .fc-body'), /Kolega.*MIB-000050.*Czas gry przez MiB.*12 h.*Osiągnięcia \(\d+\/13\)/s);
    assert.equal(await w.$$eval('#fcard .ach', l => l.length), 13);
    assert.ok(await w.$('#fcard .ach.on[data-id="hours_10"]'), '12 godzin gry: osiągnięcie 10 godzin');
    // wizytówka (1.1.0): opis, odznaki i ulubiony serwer z „Zagraj”
    assert.equal(await w.textContent('#fc-bio'), '„Gram PvP co wieczór”');
    assert.match(await w.textContent('#fc-badges'), /10 godzin w grze/);
    assert.match(await w.textContent('#fc-server'), /Ulubiony serwer.*play\.example\.pl.*Zagraj/s);
    await w.waitForTimeout(800);
    await shot('friend-card.png');
    await w.click('#fc-block');
    await w.click('#cfm-ok');
    await w.waitForFunction(() => !document.getElementById('fcard'));
    assert.ok(fake.st.blocks.some(b => b.user === me.id && b.blocked === kolega.id), 'blokada w bazie');
    assert.ok(!fake.st.friends.some(f => [f.from, f.to].includes(kolega.id) && [f.from, f.to].includes(me.id)), 'blokada kończy znajomość');
    await w.waitForFunction(() => /Zablokowani \(1\)/.test(document.getElementById('fr-list').textContent));
    await w.fill('#fr-who', 'Kolega');
    await w.click('#fr-add');
    await w.waitForFunction(() => /Nie możesz zaprosić tego gracza/.test(document.querySelector('#friends-box .err').textContent));
    await w.click('#fr-list .frow.blocked button:has-text("Odblokuj")');
    await w.waitForFunction(() => !/Zablokowani/.test(document.getElementById('fr-list').textContent));
    assert.equal(fake.st.blocks.length, 0, 'odblokowany');
    ok('(ac) karta znajomego z osiągnięciami, blokowanie (bez zaproszeń) i odblokowanie');

    // Osiągnięcia na profilu, ostrzeżenie od twórcy i raport awarii wysłany jednym kliknięciem
    me.warnings = 1;
    fake.st.warnings.push({ id: ++fake.st.warnId, user: me.id, num: 1, reason: 'Obrażanie innych graczy', at: now, seen: false });
    await w.click('#plbox');
    await w.waitForSelector('#warn h3');
    assert.equal(await w.textContent('#warn h3'), 'Ostrzeżenie 1/4');
    assert.match(await w.textContent('#warn'), /Powód: Obrażanie innych graczy.*Przy 4\. ostrzeżeniu/s);
    await shot('warning.png');
    await w.click('#warn-ok');
    await w.waitForFunction(() => !document.getElementById('warn'));
    assert.ok(fake.st.warnings.every(x => x.seen), 'ostrzeżenie obejrzane');
    await w.waitForFunction(() => /1\/4/.test((document.getElementById('pf-warn') || {}).textContent || ''));
    await w.waitForSelector('#pf-ach .ach.on[data-id="founder"]');
    assert.ok(await w.$('#pf-ach .ach.on[data-id="idea"]') && await w.$('#pf-ach .ach.on[data-id="friend"]'), 'pomysł i znajomy');
    assert.ok(await w.$('#pf-ach .ach:not(.on)[data-id="veteran"]'), 'niezdobyte z postępem');
    await shot('achievements.png');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('crashed', { code: 1, cause: 'memory', report: false }));
    await w.waitForSelector('#crash.on');
    await w.click('#crash-send');
    await w.waitForFunction(() => !document.getElementById('crash').classList.contains('on'));
    const crash = fake.st.ideas.find(i => i.details);
    assert.ok(crash && crash.user === me.id && crash.category === 'bug' && /^Problem z grą \(Minecraft /.test(crash.body), 'raport jako zgłoszenie błędu');
    assert.match(crash.details, /^MiB Client \d/, 'raport launchera w szczegółach');
    assert.doesNotMatch(crash.details, /accessToken\s+\w{20}/, 'bez tokenów');
    ok('(ad) osiągnięcia na profilu, okno ostrzeżenia 1/4 i raport awarii do twórcy');

    // Pomysły innych graczy (od 0.37.0) nie są widoczne: każdy widzi tylko swoje; głosy z wcześniejszych wersji zostają dla admina
    fake.st.ideas.push({ id: ++fake.st.ideaId, user: kolega.id, category: 'feature', body: 'Dodajcie kurwa tryb 1v1 na arenie', status: 'new', created_at: now },
      { id: ++fake.st.ideaId, user: ziomek.id, category: 'cosmetic', body: 'Skrzydła z ognia dla zwycięzców', status: 'planned', created_at: now },
      { id: ++fake.st.ideaId, user: ziomek.id, category: 'bug', body: 'Czat się zacina w menu gry', status: 'new', created_at: now });
    const kIdea = fake.st.ideas.find(i => i.user === kolega.id && i.category === 'feature');
    fake.st.votes.push({ idea: fake.st.ideaId - 1, user: kolega.id }, { idea: fake.st.ideaId - 1, user: 'x' }, { idea: kIdea.id, user: me.id });
    await w.click('.nav[data-p="ideas"]');
    await w.waitForSelector('#id-list .idea');
    assert.equal(await w.$('#ip-list'), null, 'bez sekcji z pomysłami graczy');
    assert.doesNotMatch(await w.textContent('#ideas-box'), /Skrzydła z ognia|Dodajcie|Pomysły graczy/, 'cudzych pomysłów nie widać');
    assert.ok(!fake.st.calls.some(c => c.path === '/rest/v1/rpc/ideas_public'), 'launcher nawet o nie nie pyta');
    ok('(ak) Pomysły: gracz widzi tylko swoje pomysły, bez pomysłów innych graczy');

    await w.click('#plbox');
    await w.waitForSelector('#p-prof.on .phead');
    await w.evaluate(() => { setLang('en'); });
    await w.waitForFunction(() => /Statistics/.test(document.getElementById('prof-box').textContent) && /Founder/.test(document.getElementById('prof-box').textContent));
    await shot('prof-en.png');
    await w.evaluate(() => { setLang('pl'); });
    ok('(g) profil po angielsku');

    // Konto bez profilu (założone, zanim w Supabase uruchomiono schema.sql)
    await w.click('#plbox');
    await w.waitForSelector('#p-prof.on .phead');
    // bez przycisku Wyloguj i bez kodów odzyskiwania (0.27.0): profil wylogowuje konto Microsoft
    assert.equal(await w.$('#prof-box button:has-text("Wyloguj")'), null, 'bez przycisku Wyloguj');
    assert.equal(await w.$('#prof-box button:has-text("kod odzyskiwania")'), null, 'bez kodów odzyskiwania');
    assert.match(await w.textContent('#prof-box'), /Profil idzie za kontem Microsoft/);
    await w.evaluate(async () => { await mib.call('prof:logout'); await mibProfileUI.refresh(); });
    await w.waitForSelector('#pf-nick');
    fake.st.users.push({ id: 'orphan-1', email: 'sierota@mib.pl', password: 'haslo1234', nick: '', num: 0, noProfile: true, created: new Date().toISOString() });
    await w.click('#prof-box .seg button:nth-child(2)');
    await w.fill('#pl-email', 'sierota@mib.pl'); await w.fill('#pl-pass', 'haslo1234');
    await w.press('#pl-pass', 'Enter');
    await w.waitForSelector('#pc-nick');
    assert.equal(await w.textContent('#plname'), 'Dokończ profil MiB');
    await shot('prof-complete.png');
    await w.fill('#pc-nick', 'Sierota_1');
    // Peleryna 1000 graczy (0.38.0): kosmetyk cape_1k dodany w panelu admina, nowy profil do MIB-001000 dostaje go od razu
    fake.cosmetics.cape_1k = { id: 'cape_1k', name: 'Peleryna 1000 graczy', type: 'cape', image_url: null, texture: fake.cosmetics.cape_start.texture || null };
    // efekt „Nowy przedmiot” znika sam po 2,2 s — zapamiętujemy go, zanim test do niego dojdzie
    await w.evaluate(() => { window.__seen = []; new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.id === 'unlock' || n.classList.contains('toast'))) window.__seen.push(n.textContent); }).observe(document.body, { childList: true, subtree: true }); });
    await w.click('#pc-go');
    await w.waitForSelector('.toast:has-text("pomyślnie założony")');
    await w.waitForFunction(() => document.getElementById('plname').textContent === 'Sierota_1');
    ok('(j) konto bez profilu: wybór nicku dokańcza profil');
    await w.waitForFunction(() => window.__seen.some(t => /Jesteś jednym z pierwszych 1000 graczy![\s\S]*Peleryna 1000 graczy/.test(t) || /Peleryna 1000 graczy/.test(t)));
    assert.ok(fake.st.owned.some(o => o.cosmetic === 'cape_1k' && o.source === 'founder' && fake.st.users.find(u => u.id === o.user).nick === 'Sierota_1'));
    assert.equal(await w.evaluate(() => localStorage.getItem('mib-founder-cape-' + document.getElementById('plsub').textContent.match(/MIB-\d+/)[0])), '1', 'efekt tylko raz');
    delete fake.cosmetics.cape_1k; fake.st.owned = fake.st.owned.filter(o => o.cosmetic !== 'cape_1k');
    ok('(aw) peleryna 1000 graczy od razu po założeniu profilu, z efektem „Nowy przedmiot”');

    // Miniatury kosmetyków dla menu gry (0.40.0): okno launchera rysuje PNG 64×64 i oddaje je do zapisu
    await app.evaluate(({ ipcMain, BrowserWindow }, tex) => {
      global.thumbs = []; ipcMain.removeHandler('thumbs:save'); ipcMain.handle('thumbs:save', (_, t) => { global.thumbs.push(t); return true; });
      ipcMain.removeHandler('thumbs:done'); ipcMain.handle('thumbs:done', () => { global.thumbsDone = true; });
      BrowserWindow.getAllWindows()[0].webContents.send('thumbs:make', [{ name: 'cape_t-0a1b2c3d.png', type: 'cape', imageUrl: tex }, { name: 'hat_t-0a1b2c3d.png', type: 'hat', imageUrl: tex }, { name: 'zle-0a1b2c3d.png', type: 'cape', imageUrl: null }]);
    }, 'data:image/png;base64,' + png(64, 32, (x, y) => (x < 22 && y < 17 ? [157, 78, 221, 255] : [255, 210, 74, 255])).toString('base64'));
    await until(async () => await app.evaluate(() => !!global.thumbsDone));
    const th = await app.evaluate(() => global.thumbs);
    assert.deepEqual(th.map(t => t.name), ['cape_t-0a1b2c3d.png', 'hat_t-0a1b2c3d.png'], 'bez tekstury nie ma miniatury');
    for (const t of th) {
      assert.match(t.data, /^data:image\/png;base64,/);
      const b = Buffer.from(t.data.slice(22), 'base64');
      assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [64, 64], 'PNG 64×64');
    }
    ok('(ay) miniatury kosmetyków dla menu w grze rysuje okno launchera');

    // Panel admina: Sierota_1 ma numer 2 (MIB-000002)
    await w.waitForSelector('.nav[data-p="admin"]:not([hidden])');
    // licznik: 4 nowe pomysły (Tester_1, raport awarii, Kolega, błąd od Ziomka) + 1 nowe zgłoszenie
    await w.waitForFunction(() => (document.querySelector('.nav[data-p="admin"] .cnt') || {}).textContent === '5');
    await w.click('.nav[data-p="admin"]');
    // Start panelu (1.3.0): co czeka, menu w grupach; kafelek otwiera zakładkę
    await w.waitForFunction(() => document.querySelector('#admin-tab .atodo[data-go="ideas"] b').textContent === '4');
    assert.equal(await w.$$eval('#admin-box .anav [data-tab]', l => l.length), 13, 'Start i 12 zakładek');
    await shot('admin-start.png');
    await w.click('#admin-tab .atodo[data-go="ideas"]');
    await w.waitForSelector('#admin-box .anav [data-tab="ideas"].on');
    await w.click('[data-tab="ideas"]');
    assert.equal(await w.textContent('[data-tab="ideas"]'), 'Pomysły (4)');
    await w.waitForFunction(() => /Peleryna z ogniem/.test(document.getElementById('ai-list').textContent) && /Tester_1/.test(document.getElementById('ai-list').textContent));
    await w.waitForTimeout(400);
    await shot('admin-ideas.png');
    const idea = '#ai-list .idea:has-text("Peleryna z ogniem")', crashCard = '#ai-list .idea:has-text("Problem z grą")';
    await w.click(crashCard + ' button:has-text("Pokaż raport awarii")');
    await w.waitForFunction(() => /^MiB Client \d/.test((document.querySelector('#ai-list .crash-log:not([hidden])') || {}).textContent || ''));
    await w.selectOption(idea + ' select', 'planned');
    await w.waitForFunction(() => document.querySelector('.nav[data-p="admin"] .cnt').textContent === '4');
    await w.selectOption('#ai-sort', 'votes');
    assert.match(await w.textContent('#ai-list .idea:first-child'), /Ziomek.*Głosy: 2.*Skrzydła z ognia/s, 'najwięcej głosów na górze');
    await w.selectOption('#ai-sort', '');
    assert.equal(fake.st.ideas[0].status, 'planned', 'status zapisany na serwerze');
    ok('(o) admin widzi pomysł z licznikiem nowych, raport awarii i zmienia status');

    // Odpowiedź na pomysł i nagroda za niego: kosmetyk do odebrania, pomysł → Zrobione
    await w.fill(idea + ' .idea-reply', 'Dzięki, dodamy ją w następnej wersji!');
    await w.click(idea + ' button:has-text("Wyślij odpowiedź")');
    await until(() => fake.st.ideas[0].reply === 'Dzięki, dodamy ją w następnej wersji!');
    await w.click(idea + ' button:has-text("Nagródź")');
    await w.waitForSelector(idea + ' .gift-form .gift-pick option', { state: 'attached' });
    await pickItem(idea + ' .gift-pick', 'cape_start');
    await w.fill(idea + ' .gift-note', 'Dzięki za świetny pomysł!');
    await w.click(idea + ' button:has-text("Wyślij nagrodę")');
    await w.waitForSelector(idea + ' .tag.hunter:has-text("Nagrodzony")');
    assert.equal(fake.st.gifts.length, 1, 'prezent czeka w bazie');
    assert.equal(fake.st.ideas[0].status, 'done', 'nagrodzony pomysł jest zrobiony');
    assert.equal(await w.$(idea + ' button:has-text("Nagródź")'), null, 'drugi raz nie da się nagrodzić');
    await shot('admin-reward.png');
    ok('(y) admin odpowiada na pomysł i nagradza go kosmetykiem');

    await w.click('[data-tab="reports"]');
    assert.equal(await w.textContent('[data-tab="reports"]'), 'Zgłoszenia (1)');
    await w.waitForSelector('#ar-list .report .rp-log .on:has-text("Jesteś noobem")');
    assert.match(await w.textContent('#ar-list .report'), /Kolega.*Wyzwiska.*zgłosił Tester_1.*Obraża mnie od rana/s);
    assert.equal(await w.inputValue('#ar-list .warn-why'), 'Obrażanie innych graczy', 'powód podpowiedziany z powodu zgłoszenia');
    await shot('admin-reports.png');
    await w.click('#ar-list button:has-text("Ostrzeż (1/4)")');
    await until(() => kolega.warnings === 1 && fake.st.reports[0].status === 'warned');
    await w.waitForFunction(() => /Brak nowych zgłoszeń/.test(document.getElementById('ar-list').textContent));
    ok('(ae) zgłoszenia w panelu admina: kopia rozmowy i ostrzeżenie 1/4');

    // Błędy launchera (0.47.3): błąd w oknie trafia do bazy bez danych osobowych, raz na uruchomienie; zakładka Błędy, Naprawione;
    // ustawienie wyłącza zgłaszanie
    await w.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new ErrorEvent('error', { message: "Cannot read properties of null (reading 'x') C:\\Users\\Jan\\a.js", error: Object.assign(new Error('x'), { stack: 'TypeError\n    at f (file:///home/jan/mib/app.asar/profile-ui.js:12:3)' }) })); });
    if (fake.st.launcherErrors.length) console.log('błędy launchera zgłoszone wcześniej w teście:', JSON.stringify(fake.st.launcherErrors.map(e => e.message)));
    await until(() => fake.st.launcherErrors.some(e => /reading 'x'/.test(e.message)));
    await w.waitForTimeout(300);
    const le = fake.st.launcherErrors.find(e => /reading 'x'/.test(e.message));
    assert.equal(le.count, 1, 'ten sam błąd raz na uruchomienie');
    assert.equal(le.kind, 'ui');
    assert.ok(!/Jan|jan/.test(le.message + le.stack), 'bez nazwy użytkownika: ' + le.message + ' | ' + le.stack);
    assert.match(le.stack, /at f \(profile-ui\.js:12:3\)/);
    assert.deepEqual(le.versions, [require('../../package.json').version]);
    assert.match(le.systems[0], /^(linux|win32|darwin) /);
    assert.match(le.installs[0], /^[0-9a-f]{16}$/);
    const setOld = await w.evaluate(() => mib.call('settings:get'));
    await w.evaluate(s => mib.call('settings:set', { ...s, errorReports: false }), setOld);
    await w.evaluate(() => mib.call('errors:report', { kind: 'ui', message: 'Inny błąd przy wyłączonych raportach' }));
    await w.waitForTimeout(500);
    assert.ok(!fake.st.launcherErrors.some(e => /Inny błąd/.test(e.message)), 'wyłączone ustawieniem');
    await w.evaluate(s => mib.call('settings:set', s), setOld);
    await w.click('[data-tab="errors"]');
    await w.waitForSelector('#ae-list .ae-row');
    assert.match(await w.textContent(`#ae-list .ae-row[data-id="${le.id}"]`), /Okno launchera.*1 gracz · 1×.*Cannot read properties of null.*Wersje: \d+\.\d+\.\d+/s);
    await w.waitForTimeout(400);
    await shot('admin-errors.png');
    await w.click(`#ae-list .ae-row[data-id="${le.id}"] [data-fix]`);
    await w.waitForSelector('.toast:has-text("Oznaczono jako naprawiony")');
    assert.ok(le.fixed_at, 'naprawiony');
    await w.click('[data-f="true"]');
    await w.waitForSelector('#ae-list .ae-row');
    ok('(ba) błędy launchera: zgłoszenie bez danych osobowych, raz na uruchomienie, wyłączanie, zakładka Błędy i Naprawione');

    // Etap 6 (1.2.0): zdalna lista złych modów w zakładce Błędy → Zainstalowane i wyłączanie przed GRAJ
    await w.waitForSelector('#abm-id');
    await w.fill('#abm-id', 'ZlyMod');
    await w.fill('#abm-why', 'Wysypuje grę przy starcie');
    await w.click('#abm-add');
    await w.waitForSelector('#abm-list .arow:has-text("zlymod")');
    assert.equal(fake.st.badMods[0].mod_id, 'zlymod', 'id małymi literami');
    const gvSel = await w.inputValue('#sel'), gameRoot = (await w.evaluate(() => mib.call('settings:get'))).root;
    const badDir = path.join(gameRoot, 'instances', gvSel, 'mods');
    fs.mkdirSync(badDir, { recursive: true });
    { const z = new (require('adm-zip'))(); z.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id: 'zlymod', version: '1.0.0' }))); fs.writeFileSync(path.join(badDir, 'zly-mod.jar'), z.toBuffer()); }
    const ml = await w.evaluate(gv => mib.call('mods:list', { gv, fresh: true }), gvSel);
    assert.equal((ml.find(m => m.file === 'zly-mod.jar') || {}).bad, 'Wysypuje grę przy starcie', 'Zainstalowane pokazują zły mod: ' + JSON.stringify(ml));
    await shot('admin-bad-mods.png');
    await w.click('#abm-list .arow:has-text("zlymod") button:has-text("Usuń")');
    await w.click('#cfm-ok');
    await until(() => !fake.st.badMods.length);
    fs.rmSync(path.join(badDir, 'zly-mod.jar'), { force: true });
    assert.equal(await w.evaluate(() => { const b = document.getElementById('admin-box'); let e = b; while (e && e.scrollWidth <= e.clientWidth + 1) e = e.parentElement; return e && e !== document.documentElement && e !== document.body ? e.id || e.className : null; }), null, 'panel admina bez przewijania w bok');
    ok('(bi) lista złych modów: dodanie w panelu, znaczek w Zainstalowanych, usunięcie');

    // oceny modów od graczy MiB w oknie moda (karta wstawiona do MiB Hub bez Modrinth)
    await w.evaluate(() => { const r = document.getElementById('hres'); r.insertAdjacentHTML('afterbegin', '<div class="card hc" id="e2e-hc" data-slug="mib-test-mod" data-title="Testowy mod"><div><b>Testowy mod</b><span class="hrate" data-r="mib-test-mod"></span></div></div>'); document.getElementById('e2e-hc').click(); });
    await w.waitForSelector('#mdl.on');
    await w.waitForFunction(() => /Nikt z MiB/.test(document.getElementById('mdl-avg').textContent));
    await w.click('#mdl-stars button[data-s="4"]');
    await until(() => (fake.st.modRatings || []).some(r => r.project === 'mib-test-mod' && r.stars === 4));
    await w.waitForFunction(() => /★ 4,0 \(1\)/.test(document.getElementById('mdl-avg').textContent));
    assert.equal(await w.$$eval('#mdl-stars button.on', l => l.length), 4);
    assert.match(await w.evaluate(() => document.querySelector('#e2e-hc .hrate').textContent), /★ 4,0 \(1\)/, 'ocena też na karcie');
    await shot('mod-rating.png');
    await w.click('#mdl-stars button[data-s="4"]');
    await until(() => !(fake.st.modRatings || []).some(r => r.project === 'mib-test-mod'));
    await w.waitForFunction(() => !document.querySelector('#mdl-stars button.on'));
    await w.click('#mdl-x');
    await w.evaluate(() => document.getElementById('e2e-hc').remove());
    ok('(bi) ocena moda: gwiazdki w oknie i na karcie, ta sama gwiazdka drugi raz usuwa ocenę');

    // (bl) „Dołącz do serwera” po kodzie MiBClient# (od 1.2.2): zły kod — powód w oknie, dobry (też małymi literami, Enter) —
    // gra od razu na serwerze kolegi w jego wersji; zwykły adres też działa
    fake.st.srvCodes = [{ code: 4821, owner: fake.st.users[0].id, address: 'kot.eu.e4mc.link', version: '1.21.11' }];
    await w.evaluate(() => { window.__mj = window.mibJoin; window.__joined = null; window.mibJoin = (v, a) => { window.__joined = [v, a]; }; });
    assert.equal(await w.textContent('#q-join'), 'Dołącz do serwera', 'przycisk na stronie głównej');
    await w.evaluate(() => { joinOpen(); }); // to samo co #q-join (strona panelu admina zostaje dla kolejnych kroków)
    await w.fill('#join-q', 'MiBClient#1111');
    await w.click('#cfm-ok');
    await w.waitForFunction(() => /Nie ma takiego serwera/.test(document.getElementById('join-msg').textContent));
    assert.ok(await w.$('#join-q'), 'okno zostaje przy złym kodzie');
    await w.fill('#join-q', 'mibclient #4821');
    await w.press('#join-q', 'Enter');
    await w.waitForFunction(() => window.__joined);
    assert.deepEqual(await w.evaluate(() => window.__joined), ['1.21.11', 'kot.eu.e4mc.link']);
    await w.waitForFunction(() => !document.getElementById('join-q'));
    await w.evaluate(() => { window.__joined = null; joinOpen(); });
    await w.fill('#join-q', 'mc.przyklad.pl:25566');
    await w.click('#cfm-ok');
    await w.waitForFunction(() => window.__joined);
    assert.equal((await w.evaluate(() => window.__joined))[1], 'mc.przyklad.pl:25566');
    await w.evaluate(() => { window.mibJoin = window.__mj; });
    ok('(bl) dołączanie po kodzie MiBClient# i po adresie; zły kod z powodem');

    // minimalna wersja launchera: okno „Wymagana aktualizacja” bez „Później”, GRAJ zablokowane
    await w.fill('#amv-v', '99.0.0');
    await w.click('#amv-save');
    await w.click('#cfm-ok');
    await until(() => fake.st.config.min_version === '99.0.0');
    const req = await w.evaluate(() => mib.call('upd:required'));
    assert.equal(req && req.min, '99.0.0', 'launcher widzi wymóg: ' + JSON.stringify(req));
    await w.waitForSelector('#upd.on.req');
    assert.equal(await w.textContent('#u-t'), 'Wymagana aktualizacja');
    assert.ok(await w.$eval('#u-later', e => e.hidden), 'bez „Później”');
    assert.ok(!(await w.$eval('#u-page', e => e.hidden)), 'bez aktualizacji z GitHuba (tryb deweloperski): pobranie ze strony');
    assert.match(await w.evaluate(v => mib.call('launch', { version: v }), gvSel), /za stara/);
    await w.waitForTimeout(400); // animacja otwierania okna
    await shot('upd-required.png');
    delete fake.st.config.min_version;
    assert.equal(await w.evaluate(() => mib.call('upd:required')), null);
    await w.waitForFunction(() => !document.getElementById('upd').classList.contains('req') && !document.getElementById('u-later').hidden);
    await w.click('#u-later');
    await w.waitForFunction(() => !document.getElementById('upd').classList.contains('on'));
    ok('(bi) minimalna wersja launchera: wymagana aktualizacja bez „Później”, GRAJ zablokowane, zdjęcie wymogu');
    await w.click('[data-tab="ann"]');
    assert.equal(await w.textContent('[data-tab="ann"]'), 'Aktualności');
    await w.waitForSelector('#ad-title');
    await w.fill('#ad-title', 'Turniej w sobotę');
    await w.fill('#ad-body', 'Start o 18:00 na serwerze MiB.');
    await w.check('#ad-pin');
    await w.click('#ad-save');
    await w.waitForFunction(() => /Turniej w sobotę/.test(document.getElementById('ad-list').textContent));
    // zmiana dodanej aktualności
    await w.click('#ad-list .arow button.ghost');
    assert.equal(await w.inputValue('#ad-title'), 'Turniej w sobotę');
    await w.fill('#ad-title', 'Turniej w niedzielę');
    await w.click('#ad-save');
    await w.waitForFunction(() => /Turniej w niedzielę/.test(document.getElementById('ad-list').textContent) && !/sobotę/.test(document.getElementById('ad-list').textContent));
    assert.equal(fake.st.ann.length, 1, 'zmiana nie dodała drugiego wpisu');
    await w.waitForTimeout(400);
    await shot('admin-ann.png');
    await w.click('.nav[data-p="home"]');
    await w.waitForFunction(() => /Turniej w niedzielę/.test((document.querySelector('#ann-home .nw .nt') || {}).textContent || ''));
    await shot('home-ann.png');
    // kliknięcie aktualności otwiera stronę Aktualności z pełną treścią i skrótem do panelu dla admina
    await w.click('#ann-home .nw');
    await w.waitForFunction(() => document.getElementById('p-news').classList.contains('on') && /Start o 18:00/.test(document.getElementById('ann-all').textContent));
    assert.equal(await w.isVisible('#ad-quick'), true, 'admin widzi skrót do dodawania aktualności');
    await w.click('#ad-quick');
    await w.waitForSelector('#ad-title');
    ok('(k) admin dodaje i zmienia aktualność, gracze widzą ją w panelu Aktualności na stronie głównej');

    await w.fill('#ad-title', 'Turniej za godzinę!');
    await w.check('#ad-popup');
    await w.click('#ad-save');
    await w.waitForFunction(() => /Turniej za godzinę!.*okno/.test(document.getElementById('ad-list').textContent));
    assert.ok(fake.st.ann.find(a => a.title === 'Turniej za godzinę!').popup, 'zapisana jako okno');
    await w.evaluate(() => mib.call('news:check'));
    await w.waitForSelector('#news-pop h3:has-text("Turniej za godzinę!")');
    await shot('news-popup.png');
    await w.click('#news-ok');
    await w.evaluate(() => mib.call('news:check'));
    await w.waitForTimeout(300);
    assert.equal(await w.$('#news-pop'), null, 'każdą ważną aktualność widać raz');
    ok('(af) ważna aktualność: okno u gracza tylko raz');
    // Ankiety (1.1.0): admin dodaje w panelu, gracz głosuje na stronie głównej i widzi wyniki, admin widzi głos
    await w.click('.nav[data-p="admin"]');
    await w.click('[data-tab="polls"]');
    await w.fill('#apl-q', 'Jaki tryb dodać jako następny?');
    await w.fill('#apl-opts input:nth-child(1)', 'BedWars');
    await w.fill('#apl-opts input:nth-child(2)', 'SkyWars');
    await w.click('#apl-more');
    await w.fill('#apl-opts input:nth-child(3)', 'Duels');
    await w.click('#apl-go');
    await w.waitForSelector('#apl-list .apl:has-text("Jaki tryb dodać jako następny?")');
    assert.deepEqual(fake.st.polls[0].options, ['BedWars', 'SkyWars', 'Duels']);
    await w.click('.nav[data-p="home"]');
    await w.evaluate(() => window.mibProfileUI.polls());
    await w.waitForSelector('#poll-home .poll .poll-o[data-i="1"]');
    assert.match(await w.textContent('#poll-home .poll'), /Ankieta.*Jaki tryb dodać jako następny\?.*BedWars.*SkyWars.*Duels.*Kliknij odpowiedź/s);
    await w.click('#poll-home .poll-o[data-i="1"]');
    await w.waitForSelector('#poll-home .poll-o.on.res[data-i="1"]:has-text("100%")');
    assert.match(await w.textContent('#poll-home .poll'), /Głosy: 1/);
    assert.doesNotMatch(await w.textContent('#poll-home .poll'), /null/);
    await w.locator('#poll-home').scrollIntoViewIfNeeded();
    await shot('poll-home.png');
    await w.click('.nav[data-p="admin"]');
    await w.click('[data-tab="polls"]');
    await w.waitForSelector('#apl-list .apl:has-text("głosów: 1")');
    await w.click('#apl-list .apl button:has-text("Zakończ")');
    await w.waitForSelector('#apl-list .apl:has-text("zakończona")');
    await shot('admin-polls.png');
    await w.click('.nav[data-p="home"]');
    await w.evaluate(() => window.mibProfileUI.polls());
    await w.waitForFunction(() => !document.querySelector('#poll-home .poll'));
    ok('(bg) ankiety: dodanie w panelu, głos na stronie głównej z wynikami, zakończenie');

    await w.click('.nav[data-p="admin"]');
    await w.click('[data-tab="codes"]');
    await w.waitForSelector('#ak-item option', { state: 'attached' });
    await w.fill('#ak-count', '2');
    await w.click('#ak-go');
    await w.waitForFunction(() => (document.querySelector('#ak-out pre') || {}).textContent?.split('\n').length === 2);
    await w.fill('#ak-code', 'turniej2026');
    assert.equal(await w.isDisabled('#ak-count'), true, 'kod o własnej nazwie jest jeden');
    await w.fill('#ak-until', new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10));
    await w.click('#ak-go');
    await w.waitForFunction(() => (document.querySelector('#ak-out pre') || {}).textContent === 'TURNIEJ2026');
    assert.ok(fake.st.codes.TURNIEJ2026 && fake.st.codes.TURNIEJ2026.until, 'kod z datą końca');
    await w.waitForFunction(() => /TURNIEJ2026.*ważny do/s.test(document.getElementById('ak-list').textContent));
    // kod na same MiB Coins (0.47.4): „bez przedmiotu” bez coinsów to błąd, z coinsami — kod na liście
    await w.click('#ak-item + .ipick'); await w.waitForSelector('#ipk .ipk-t');
    await w.fill('#ipk-q', ''); await w.click('#ipk .ipk-t.none'); await w.waitForSelector('#ipk', { state: 'detached' });
    await w.fill('#ak-code', 'coinsy500');
    await w.click('#ak-go');
    await w.waitForFunction(() => /coś dawać/.test(document.querySelector('#admin-tab .pform .err').textContent));
    await w.fill('#ak-coins', '500');
    await w.click('#ak-go');
    await w.waitForFunction(() => (document.querySelector('#ak-out pre') || {}).textContent === 'COINSY500');
    assert.deepEqual([fake.st.codes.COINSY500.cosmetic, fake.st.codes.COINSY500.coins], [null, 500], 'kod bez przedmiotu z coinsami');
    await w.waitForFunction(() => /COINSY500.*500 MiB Coins, użyto 0 z 1/s.test(document.getElementById('ak-list').textContent));
    assert.match(await w.textContent('.ipick'), /bez przedmiotu/, 'przycisk wyboru pokazuje „bez przedmiotu”');
    await w.locator('#ak-coins').scrollIntoViewIfNeeded();
    await shot('admin-codes-coins.png');
    await w.click('[data-tab="stats"]');
    await w.waitForFunction(() => /Profile MiB/.test(document.getElementById('admin-tab').textContent));
    assert.match(await w.textContent('#as-now'), /W grze \(profile MiB\).*W launcherze.*play\.mib\.pl2 graczy.*1\.21\.11/s, '„Teraz”: liczniki, serwery i wersje');
    await w.waitForSelector('#as-chart svg polyline');
    assert.equal(await w.$$eval('#as-chart svg polyline', l => l.length), 2, 'linie: w launcherze i w grze');
    assert.equal(await w.$$eval('#as-chart .ac-table tbody tr', l => l.length), 30, 'tabela 30 dni');
    await w.hover('#as-chart .ac-hit[data-i="20"]');
    await w.waitForFunction(() => !document.querySelector('#as-chart .ac-tip').hidden && /W launcherze: \d+.*W grze: \d+.*Nowe profile: \d+/s.test(document.querySelector('#as-chart .ac-tip').textContent));
    await w.locator('#as-chart').scrollIntoViewIfNeeded();
    await shot('admin-stats.png');
    // powroty graczy i używane funkcje (1.1.0)
    await w.waitForSelector('#ar-tiles');
    assert.match(await w.textContent('#ar-tiles'), /60%.*Wróciło po 1 dniu.*38%.*Wróciło po 7 dniach.*25%.*Wróciło po 30 dniach.*3.*Aktywni dziś/s);
    assert.match(await w.textContent('#ar-weeks'), /od 23\.11.*4.*25% \(1\).*—.*od 16\.11.*6.*83% \(5\).*50% \(3\)/s, 'grupy tygodniowe, „—” gdy za wcześnie');
    await w.waitForSelector('#af-list .af-row');
    assert.equal(await w.$$eval('#af-list .af-row', l => l.length), 14);
    assert.match(await w.textContent('#af-list .af-row:first-child'), /Grali w Minecrafta.*9 · 75%/s, 'najczęściej używane na górze');
    await w.selectOption('#af-days', '7');
    await until(() => fake.st.calls.some(c => c.path === '/rest/v1/rpc/admin_features' && c.body.p_days === 7));
    await w.locator('#ar').scrollIntoViewIfNeeded();
    await shot('admin-retention.png');
    await w.locator('#af').scrollIntoViewIfNeeded();
    await shot('admin-features.png');
    // Sklep (0.47.3): wydane coinsy, najczęściej kupowane, pakiety i wykres dzienny (zakupy z testu (an))
    await w.waitForSelector('#ass-tiles');
    const spent = fake.st.coinLog.filter(l => ['buy', 'gift', 'offer'].includes(l.kind)).reduce((n, l) => n - l.delta, 0);
    assert.ok(spent >= 1700, 'zakupy z testu sklepu: ' + spent);
    assert.equal(await w.$eval('#ass-tiles .stat', (el, n) => el.querySelector('b').textContent === Number(n).toLocaleString('pl-PL') && /Wydane coinsy/.test(el.textContent), spent), true, 'wydane coinsy');
    assert.match(await w.textContent('#ass'), /Najczęściej kupowane.*Czapka sklepowa.*Pakiety i oferty.*Pakiet testowy/s);
    assert.equal(await w.$$eval('#ass-chart rect', l => l.length) >= 1, true, 'słupki wykresu');
    await w.selectOption('#ass-days', '7');
    await w.waitForFunction(() => document.querySelectorAll('#ass-chart svg text').length > 0);
    await w.locator('#ass').scrollIntoViewIfNeeded();
    await shot('admin-shop-stats.png');
    await w.click('[data-tab="players"]');
    await w.waitForFunction(() => /Tester_1/.test(document.getElementById('ap-res').textContent));
    await w.click('#ap-res .arow:has-text("Tester_1")');
    await w.waitForSelector('#ap-del');
    // MiB Coins: dodanie i zabranie (minus) z powodem
    await w.fill('#ap-coins', '1500');
    await w.fill('#ap-coins-why', 'zakup na stronie');
    await w.click('#ap-coins-go');
    await w.waitForFunction(() => /^1500$/.test(document.getElementById('ap-coins-bal').textContent));
    await w.fill('#ap-coins', '-9999999');
    await w.click('#ap-coins-go');
    await w.waitForSelector('#cfm:has-text("To duża kwota")'); // 1.2.0: duża kwota — jeszcze jedno pytanie
    await w.click('#cfm-ok');
    await w.waitForSelector('.toast:has-text("najwyżej milion")');
    assert.equal(fake.st.users.find(u => u.nick === 'Tester_1').coins, 1500, 'saldo po zmianach w panelu');
    await w.click('#ap-coins-hist');
    await w.waitForFunction(() => /Od admina: zakup na stronie.*\+1500/s.test(document.getElementById('ap-coins-log').textContent) && /Pakiet: Pakiet testowy/.test(document.getElementById('ap-coins-log').textContent));
    // przedmioty gracza (0.35.0): daj wszystkie, lista zwijana, zabierz wszystkie
    const tid = fake.st.users.find(u => u.nick === 'Tester_1').id, all = Object.keys(fake.cosmetics).length;
    await w.click('#ap-grant-all');
    await w.click('#cfm-ok');
    await until(() => fake.st.owned.filter(o => o.user === tid).length === all);
    await w.waitForFunction(n => document.querySelectorAll('#ap-owned .own-chip').length === n && /^Ma \d+ przedmiot/.test(document.querySelector('#ap-owned summary').textContent), all);
    assert.equal(await w.isDisabled('#ap-grant-all'), true, 'nie ma już czego dawać');
    const wasOpen = await w.$eval('#ap-owned', d => d.open);
    await w.click('#ap-owned summary');
    assert.equal(await w.$eval('#ap-owned', d => d.open), !wasOpen, 'lista się zwija i rozwija');
    await w.locator('#ap-owned').scrollIntoViewIfNeeded();
    await shot('admin-items.png');
    await w.click('#ap-revoke-all');
    assert.match(await w.textContent('#cfm'), /Zabrać graczowi.*Zabierz/s, 'okno potwierdzenia w launcherze');
    await w.click('#cfm-ok');
    await until(() => !fake.st.owned.some(o => o.user === tid));
    await w.waitForFunction(() => !document.querySelector('#ap-owned') && !document.querySelector('#ap-grant-all').disabled);
    ok('(ap) gracze: daj wszystkie i zabierz wszystkie przedmioty, zwijana lista');
    // (bg) 1.2.0: podgląd gracza, wyciszenie, wiadomość od administracji, rola i znaczek twórcy
    {
      const t1 = fake.st.users.find(u => u.nick === 'Tester_1');
      await w.waitForSelector('#ap-view');
      await w.selectOption('#ap-detail .mute-for', '60');
      await w.click('#ap-detail .mod-row button:has-text("Wycisz")');
      await until(() => t1.mutedUntil > Date.now());
      await w.waitForSelector('#ap-view:has-text("Wyciszony do")');
      await w.fill('#ap-msg-t', 'Zasady czatu');
      await w.fill('#ap-msg-b', 'Prosimy o kulturę na czacie.');
      await w.click('#ap-msg-go');
      await until(() => (fake.st.staffMsgs || []).some(m => m.user === t1.id && m.title === 'Zasady czatu'));
      await w.check('#ap-creator');
      await until(() => t1.creator === true);
      await w.selectOption('#ap-role', 'helper');
      await until(() => t1.role === 'helper');
      await w.selectOption('#ap-role', '');
      await until(() => !t1.role);
      await w.uncheck('#ap-creator');
      t1.mutedUntil = null;
      // komunikat do grających i rabat na rodzaj
      await w.click('[data-tab="ann"]');
      await w.fill('#ab-text', 'Prace na serwerze za 5 minut');
      await w.click('#ab-go'); await w.click('#cfm-ok');
      await until(() => fake.st.bcast && fake.st.bcast.body === 'Prace na serwerze za 5 minut');
      await w.click('[data-tab="cos"]');
      await w.waitForSelector('#ad-add');
      await w.selectOption('#ad-kind', 'pet');
      await w.fill('#ad-pct', '30');
      await w.fill('#ad-until-d', new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10));
      await w.click('#ad-add');
      await w.waitForSelector('#ad-list .arow:has-text("−30% · Pety")');
      fake.st.discounts = []; fake.st.bcast = null;
      // nowe zakładki: Odwołania i Nazwy
      await w.click('[data-tab="appeals"]');
      await w.waitForSelector('#aa2-list .empty');
      await w.click('[data-tab="names"]');
      await w.waitForSelector('#an-list');
      await w.click('[data-tab="players"]');
      await w.waitForFunction(() => /Tester_1/.test(document.getElementById('ap-res').textContent));
      await w.click('#ap-res .arow:has-text("Tester_1")');
      await w.waitForSelector('#ap-del');
      ok('(bg) panel admina 1.2.0: podgląd gracza, wyciszenie, wiadomość, rola, twórca, komunikat, rabat, odwołania, nazwy');
    }
    assert.equal(await w.isDisabled('#ap-del'), true, 'najpierw trzeba wpisać nick');
    await w.fill('#ap-del-nick', 'Tester_1');
    await w.click('#ap-del');
    await w.waitForFunction(() => !/Tester_1/.test(document.getElementById('ap-res').textContent));
    assert.ok(!fake.st.users.some(u => u.nick === 'Tester_1'), 'konto usunięte na serwerze');
    await w.click('#ap-res .arow:has-text("Kolega")');
    await w.waitForSelector('#ap-detail .mod-row');
    assert.match(await w.textContent('#ap-detail .mod-row'), /Ostrzeżenia: 1\/4/);
    await w.fill('#ap-detail .warn-why', 'Próba oszustwa');
    await w.click('#ap-detail button:has-text("Zbanuj")');
    await w.click('#cfm-ok');
    await w.waitForSelector('#ap-banned[open] .arow:has-text("Kolega")');
    await until(() => kolega.banned && kolega.banReason === 'Próba oszustwa');
    await w.waitForSelector('#ap-detail .mod-row button:has-text("Odbanuj")');
    await shot('admin-ban.png');
    // odbanowanie z listy zbanowanych (0.38.0), bez szukania gracza
    await w.click('#ap-banned .arow:has-text("Kolega") button:has-text("Odbanuj")');
    await w.click('#cfm-ok');
    await w.waitForFunction(() => /Nikt nie jest zbanowany/.test(document.getElementById('ap-banned').textContent));
    await until(() => !kolega.banned && kolega.warnings === 0);
    ok('(ag) gracze: ban od razu i zdjęcie bana (ostrzeżenia od zera)');
    await w.click('[data-tab="cos"]');
    await w.waitForSelector('#ac-list .cosi');
    // katalog w zwijanych grupach według rodzaju, z szukaniem
    const groups = await w.$$eval('#ac-list details.cat-group', l => l.map(d => d.dataset.type));
    assert.ok(groups.includes('cape') && groups.length >= 2, 'grupy rodzajów: ' + groups);
    await w.click('#ac-fold');
    await w.waitForFunction(() => [...document.querySelectorAll('#ac-list details.cat-group')].every(d => !d.open));
    await w.fill('#ac-q', 'Start');
    await w.waitForFunction(() => document.querySelectorAll('#ac-list details.cat-group[open] .cosi').length >= 1 && [...document.querySelectorAll('#ac-list .cosi b')].every(b => /Start/.test(b.textContent)));
    await w.fill('#ac-q', '');
    await w.waitForFunction(() => [...document.querySelectorAll('#ac-list details.cat-group')].every(d => !d.open), null, { timeout: 3000 });
    await w.click('#ac-fold');
    await w.waitForSelector('#ac-list details.cat-group[open] .cosi');
    ok('(ap) katalog: grupy rodzajów, zwiń/rozwiń wszystko, szukanie');
    await w.fill('#ac-shop', 'http://zly-link.pl');
    await w.click('#ac-shop-save');
    await w.waitForSelector('.toast:has-text("https://")');
    await w.fill('#ac-shop', 'https://sklep.mib.pl/coins');
    await w.click('#ac-shop-save');
    await until(() => fake.st.config.shop_url === 'https://sklep.mib.pl/coins');
    // cena przedmiotu i oferta z datą końca
    await w.click('#ac-list .cosi:has-text("Peleryna Start") button:has-text("Edytuj")');
    await w.fill('#ac-price', '300');
    await w.click('#ac-save');
    await until(() => fake.cosmetics.cape_start.price === 300);
    await w.waitForFunction(() => /300 coinsów/.test(document.querySelector('#ac-list').textContent));
    await w.fill('#ao-name', 'Pakiet startowy');
    await w.check('#ao-items input[value="cape_start"]');
    await w.check('#ao-items input[value="hat_mib"]');
    await w.fill('#ao-price', '200');
    await w.waitForFunction(() => /300.*taniej o 33%/.test(document.getElementById('ao-sum').textContent));
    await w.fill('#ao-until', new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10));
    await w.click('#ao-save');
    await until(() => fake.st.offers.some(o => o.name === 'Pakiet startowy' && o.ends_at && o.items.join() === 'cape_start,hat_mib' && o.price === 200));
    await w.waitForFunction(() => /Pakiet startowy.*−33%.*200 coinsów zamiast 300/s.test(document.getElementById('ao-list').textContent));
    await w.locator('#ao').scrollIntoViewIfNeeded();
    await shot('admin-offers.png');
    fake.st.offers = fake.st.offers.filter(o => o.name !== 'Pakiet startowy');
    await shot('admin-cos.png');
    ok('(l) panel admina: kody, statystyki, gracze (z usunięciem konta i historią coinsów), kosmetyki z ceną, oferty');

    // Zakładka Motywy (0.25.0): zła data, nagroda świąteczna, dodatek dzienny, kolekcja, włączenie od razu i kalendarz adwentowy
    const walOld = { ...fake.st.themes.find(t => t.id === 'walentynki') };
    await w.click('[data-tab="themes"]');
    await w.waitForSelector('#at-list .theme-row[data-id="walentynki"]');
    assert.equal((await w.$$('#at-list .theme-row')).length, 11, '11 motywów');
    await w.click('#at-list .theme-row[data-id="walentynki"] button');
    await w.fill('#at-starts', '13-02');
    await w.click('#at-save');
    await w.waitForFunction(() => /MM-DD/.test(document.querySelector('#at-form .err').textContent));
    await w.fill('#at-starts', '02-12');
    await w.fill('#at-coins', '75');
    await pickItem('#at-gift', 'cape_start');
    await w.fill('#at-bonus', '5');
    await w.check('#at-items input[value="hat_mib"]');
    await w.check('#at-forced');
    await w.click('#at-save');
    await until(() => { const t = fake.st.themes.find(x => x.id === 'walentynki'); return t.starts === '02-12' && t.gift_coins === 75 && t.gift_cosmetic === 'cape_start' && t.daily_bonus === 5 && t.forced && t.items.join() === 'hat_mib'; });
    await w.waitForFunction(() => /włączony teraz ręcznie.*Nagroda: 75 MiB Coins i Peleryna Start.*kolekcja: 1.*dzienna \+5/s.test(document.querySelector('#at-list .theme-row[data-id="walentynki"]').textContent));
    // launcher bierze wymuszony motyw z bazy
    await w.evaluate(() => MibThemes.refresh());
    await w.waitForFunction(() => document.documentElement.classList.contains('t-walentynki') && document.documentElement.classList.contains('themed'));
    // ozdoby motywu (0.47.0): girlanda pod górnym paskiem, scena i plakietka w banerze, ikonka przy nazwie
    assert.deepEqual(await w.evaluate(() => ({ tag: document.querySelector('#hero .hol-tag').textContent, top: !!document.querySelector('#hw .deco.strip'),
      scene: /motywy\/walentynki\.jpg/.test(getComputedStyle(document.querySelector('#hero img')).content), ico: /^url\(/.test(getComputedStyle(document.documentElement).getPropertyValue('--hol-ico').trim()),
      greet: document.querySelector('#p-home .ptitle .lead').textContent })),
    { tag: 'Walentynki', top: true, scene: true, ico: true, greet: 'Wszystkiego miłego w Walentynki!' }, 'od 1.3.0 scena jako obraz');
    await w.fill('#aa-list .adv-row[data-day="7"] .adv-coins', '40');
    await w.press('#aa-list .adv-row[data-day="7"] .adv-coins', 'Tab');
    await until(() => fake.st.advent.find(a => a.day === 7).coins === 40);
    await pickItem('#aa-list .adv-row[data-day="8"] .adv-cos', 'cape_start');
    await until(() => fake.st.advent.find(a => a.day === 8).cosmetic_id === 'cape_start');
    await w.waitForSelector('#aa-list .adv-row[data-day="8"] .ipick .ipick-i > *');
    // suma kalendarza (0.47.0): dni 1–19 po 20, 7. grudnia 40, w 8. grudnia przedmiot
    await w.waitForFunction(() => /Razem w kalendarzu: 400 i 1 przedmiot\b/.test(document.getElementById('aa-sum').textContent));
    assert.equal(await w.$eval('#aa-list .adv-row[data-day="7"] .adv-coins', e => e.getBoundingClientRect().width >= 60), true, 'pole z coinsami się nie kurczy');
    await w.waitForSelector('#aa-stage canvas.cape3d:not([hidden])');
    await w.waitForTimeout(500);
    await shot('admin-themes.png');
    Object.assign(fake.st.themes.find(t => t.id === 'walentynki'), walOld);
    Object.assign(fake.st.advent.find(a => a.day === 7), { coins: 20 });
    Object.assign(fake.st.advent.find(a => a.day === 8), { cosmetic_id: null });
    await w.evaluate(() => MibThemes.refresh());
    await w.waitForFunction(() => !document.documentElement.classList.contains('t-walentynki'));
    // Podgląd (0.47.3): drugie okno launchera w danym święcie, z animacją startową w tym święcie, tylko do oglądania
    assert.equal(await w.$$eval('#at-list [data-game]', l => l.length), 11, '„W grze” przy każdym święcie');
    assert.ok(await w.$('[data-game="none"]') && await w.$('[data-peek="none"]'), 'podgląd i gra bez święta');
    // w grudniu główne okno samo ma Boże Narodzenie (data z zegara) — podgląd nie może tego zmienić
    const bozeBefore = await w.evaluate(() => document.documentElement.classList.contains('t-boze'));
    const pvWin = app.waitForEvent('window');
    await w.click('#at-list [data-peek="boze"]');
    const pv = await pvWin;
    await pv.waitForSelector('#app.on', { timeout: 15000 });
    await pv.waitForSelector('#pv-bar');
    assert.deepEqual(await pv.evaluate(() => [...['preview', 't-boze', 'themed'].map(c => document.documentElement.classList.contains(c)), document.getElementById('splash').classList.contains('t-boze')]), [true, true, true, true]);
    assert.match(await pv.textContent('#pv-bar'), /Podgląd motywu.*Boże Narodzenie.*Nic się tu nie zapisuje.*Zamknij podgląd/s);
    assert.equal(await pv.evaluate(() => document.getElementById('gate').hidden), true, 'w podglądzie bez okna logowania');
    await pv.click('#go');
    await pv.waitForSelector('.toast:has-text("To tylko podgląd motywu")');
    assert.equal(await pv.evaluate(() => mib.call('settings:set', { ram: 1 })), null, 'zapisy z podglądu nie przechodzą');
    assert.deepEqual(await w.evaluate(() => [document.documentElement.classList.contains('t-boze'), document.documentElement.classList.contains('preview')]), [bozeBefore, false], 'główne okno bez zmian');
    // okno podglądu zamyka się od razu po kliknięciu — Playwright zgłasza wtedy zamknięte okno
    await pv.click('#pv-bar .b').catch(e => { if (!/closed/i.test(e.message)) throw e; });
    await until(async () => (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1);
    ok('(aq) zakładka Motywy: daty, nagroda świąteczna, kolekcja, włączenie od razu, kalendarz adwentowy, podgląd w drugim oknie');

    // Konsola w osobnym oknie (od 1.4.0): dane gry, całe logi, filtr błędów, zamknięcie nie zamyka launchera
    {
      const cw = app.waitForEvent('window');
      await w.evaluate(() => mib.call('con:open'));
      const c = await cw;
      await c.waitForSelector('#c-log');
      await app.evaluate(() => {
        const k = globalThis.__mibConsole;
        k.set({ phase: 'prep', version: '1.21.11', ram: 4096, loader: 'Fabric', mods: 7 }); k.send('progress', 40);
        k.send('log', 'Przygotowywanie Fabric…'); k.send('log', '[10:00:01] [main/WARN]: uwaga\n[10:00:02] [main/ERROR]: awaria --accessToken abcdef\n', true);
      });
      await c.waitForFunction(() => document.getElementById('n-e').textContent === '1' && /40%/.test(document.getElementById('c-st').textContent));
      assert.deepEqual(await c.evaluate(() => [document.getElementById('c-ver').textContent, document.getElementById('c-mods').textContent, document.getElementById('c-max').textContent]), ['1.21.11', 'Fabric, mody: 7', 'z 4 GB']);
      await c.click('[data-k="e"]');
      assert.deepEqual(await c.$$eval('#c-log div', l => l.filter(d => d.offsetHeight).map(d => d.lastChild.textContent)), ['[main/ERROR]: awaria --accessToken [ukryte]'], 'tylko błędy, token ukryty');
      await app.evaluate(() => globalThis.__mibConsole.send('started'));
      await c.waitForFunction(() => document.getElementById('c-st').textContent === 'Gra działa' && document.getElementById('c-time').textContent !== '0:00');
      await app.evaluate(() => globalThis.__mibConsole.send('closed', 0));
      await c.waitForFunction(() => document.getElementById('c-st').textContent === 'Gra zamknięta');
      await c.click('[data-w="close"]').catch(e => { if (!/closed/i.test(e.message)) throw e; });
      await until(async () => (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1);
      ok('(bm) konsola w osobnym oknie: pasek z danymi, logi, filtr błędów, zamknięcie');
    }

    // Prezent z zakładki Gracze i nagroda za zgłoszony błąd z odpowiedzią: admin (Sierota_1) wysyła je sobie.
    // Sprawdzanie prezentów co minutę (main.js) wstrzymane, żeby okno nie wyskoczyło w połowie klikania w panelu
    await app.evaluate(({ BrowserWindow }) => { for (const b of BrowserWindow.getAllWindows()) { const wc = b.webContents, real = wc.send; wc.realSend = real; wc.send = (ch, ...a) => ch === 'gifts:changed' ? undefined : real.call(wc, ch, ...a); } });
    const sier = fake.st.users.find(u => u.nick === 'Sierota_1');
    await w.click('[data-tab="players"]');
    await w.click('#ap-res .arow:has-text("Sierota_1")');
    await w.waitForSelector('#ap-detail .gift-pick option[value="cape_start"]', { state: 'attached' });
    await pickItem('#ap-detail .gift-pick', 'cape_start');
    // podgląd przedmiotu przy wyborze (0.28.0): miniatura i postać 3D w wybranym przedmiocie
    await w.waitForSelector('#ap-detail .gift-form .ipick .ipick-i > *');
    await w.waitForSelector('#ap-detail .gift-form canvas.cape3d:not([hidden])');
    await w.waitForFunction(() => document.querySelector('#ap-detail .gift-form canvas.cape3d').dataset !== undefined);
    await w.waitForTimeout(800);
    await w.$eval('#ap-detail .gift-form', el => el.scrollIntoView({ block: 'center' }));
    await shot('admin-gift-preview.png');
    await w.click('#ap-detail button:has-text("Wyślij prezent")');
    await until(() => fake.st.gifts.some(g => g.user === sier.id && g.cosmetic === 'cape_start'));
    fake.st.ideas.push({ id: ++fake.st.ideaId, user: sier.id, category: 'bug', body: 'Czat w grze nie przewija się do końca', status: 'new', created_at: new Date().toISOString() });
    await w.click('[data-tab="ideas"]');
    const bugCard = '#ai-list .idea:has-text("Czat w grze")';
    await w.waitForSelector(bugCard + ' button:has-text("Nagródź")');
    await w.fill(bugCard + ' .idea-reply', 'Naprawione, poprawka będzie w 0.19.0.');
    await w.click(bugCard + ' button:has-text("Wyślij odpowiedź")');
    await until(() => fake.st.ideas.some(i => i.user === sier.id && i.reply));
    await w.click(bugCard + ' button:has-text("Nagródź")');
    await w.waitForSelector(bugCard + ' .gift-pick option[value="hat_mib"]', { state: 'attached' });
    await pickItem(bugCard + ' .gift-pick', 'hat_mib');
    await w.fill(bugCard + ' .gift-note', 'Dzięki za znalezienie błędu z czatem!');
    await w.click(bugCard + ' button:has-text("Wyślij nagrodę")');
    await w.waitForSelector(bugCard + ' .tag.hunter');
    assert.equal(sier.bugs, 1, 'nagrodzony błąd liczy się do odznaki Łowca błędów');
    await app.evaluate(({ BrowserWindow }) => { for (const b of BrowserWindow.getAllWindows()) if (b.webContents.realSend) b.webContents.send = b.webContents.realSend; });

    // Gracz: okno „Masz prezent!” (po kolei oba prezenty), Odbierz, Później / Załóż od razu, kropka przy Kosmetyki
    await w.click('#plbox');
    await w.waitForSelector('#gift .gift-name');
    assert.equal(await w.textContent('#gift .gift-name'), 'Peleryna Start');
    assert.match(await w.textContent('#gift .gift-kicker'), /Prezent od MiB · 1\/2/);
    assert.equal(await w.textContent('.nav[data-p="cos"] .cnt'), '2', 'licznik prezentów przy Kosmetyki');
    await w.click('#gift-claim');
    await w.waitForSelector('#gift-later');
    await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
    await w.click('#gift-later');
    await w.waitForFunction(() => /Korona MiB/.test((document.querySelector('#gift .gift-name') || {}).textContent || ''));
    assert.match(await w.textContent('#gift .gift-kicker'), /Nagroda za znalezienie błędu/);
    assert.match(await w.textContent('#gift .gift-msg'), /Dzięki za znalezienie błędu z czatem!.*twórca MiB Client/);
    await w.waitForTimeout(1200);
    await shot('gift.png');
    await w.click('#gift-claim');
    await w.waitForSelector('#gift-equip');
    await w.waitForFunction(() => !document.getElementById('unlock'), null, { timeout: 5000 });
    await w.click('#gift-equip');
    await w.waitForFunction(() => !document.getElementById('gift'));
    assert.deepEqual(sier.equipped, { hat: 'hat_mib' }, 'Załóż od razu zakłada prezent');
    assert.deepEqual(fake.st.owned.filter(o => o.user === sier.id).map(o => o.cosmetic).sort(), ['cape_start', 'hat_mib']);
    assert.ok(fake.st.gifts.every(g => g.user !== sier.id || g.claimed), 'oba prezenty odebrane');
    await w.waitForFunction(() => document.querySelector('.nav[data-p="cos"] .cnt').hidden);
    assert.match(await w.textContent('#pf-hunter'), /Łowca błędów/);
    ok('(z) prezenty od MiB: okno z podglądem, Odbierz, Załóż od razu, licznik przy Kosmetyki, odznaka Łowca błędów');

    // Odpowiedź na pomysł (od 0.38.0 także okno w launcherze): okno z odpowiedzią i „Zobacz w Pomysłach”, kropka przy Pomysły
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('idea:reply', { id: 999, body: 'Czat w grze się zacina', reply: 'Naprawione w 0.38.0!', status: 'done' }));
    // okna idą po kolei: prawdziwa odpowiedź admina (main.js) mogła przyjść pierwsza
    await w.waitForSelector('#idea-pop #ip-go');
    if (!/0\.38\.0/.test(await w.textContent('#idea-pop'))) {
      assert.match(await w.textContent('#idea-pop'), /Naprawione, poprawka będzie w 0\.19\.0\./);
      await w.click('#idea-pop #ip-ok');
      await w.waitForSelector('#idea-pop:has-text("0.38.0") #ip-go');
    }
    assert.match(await w.textContent('#idea-pop'), /Twórca odpowiedział na Twój pomysł.*Czat w grze się zacina.*Naprawione w 0\.38\.0!.*Zrobione/s);
    await shot('idea-reply-pop.png');
    await w.click('#idea-pop #ip-ok');
    // prawdziwa odpowiedź z pomysłu admina (main.js co minutę) może też otworzyć okno — wtedy „Zobacz w Pomysłach”
    await w.waitForFunction(() => !document.getElementById('idea-pop') || document.querySelector('#idea-pop .ip-reply'));
    await w.waitForFunction(() => document.querySelector('.nav[data-p="ideas"] .cnt')?.textContent === '1');
    if (await w.$('#idea-pop')) await w.click('#idea-pop #ip-go'); else await w.click('.nav[data-p="ideas"]');
    await w.waitForSelector('#id-list .ireply');
    assert.match(await w.textContent('#id-list .idea'), /Nagrodzony.*Zrobione.*Czat w grze.*Odpowiedź twórcy MiB Client.*Naprawione, poprawka będzie w 0\.19\.0\./s);
    await w.waitForFunction(() => document.querySelector('.nav[data-p="ideas"] .cnt').hidden);
    await w.waitForTimeout(300);
    await shot('ideas-reply.png');
    ok('(aa) odpowiedź twórcy: okno w launcherze, odpowiedź pod pomysłem i kropka przy Pomysły do obejrzenia');

    await w.click('.nav[data-p="admin"]');
    await w.click('[data-tab="players"]');
    await w.waitForSelector('#ga-pick option[value="cape_start"]', { state: 'attached' });
    // okno wyboru: kafelki z podglądem, rodzaje, szukanie, Esc zamyka bez zmiany
    await w.click('#ga-pick + .ipick');
    await w.waitForSelector('#ipk .ipk-t .ipk-i > *');
    const kindsIn = await w.$$eval('#ipk .ipk-kinds .kind', l => l.map(b => b.dataset.k));
    assert.ok(kindsIn[0] === 'all' && kindsIn.includes('cape') && kindsIn.includes('hat'), 'rodzaje: ' + kindsIn);
    await w.click('#ipk .ipk-kinds [data-k="hat"]');
    assert.ok(await w.$$eval('#ipk .ipk-t', l => l.length > 0 && l.every(t => /Czapka/.test(t.textContent))), 'tylko czapki');
    await w.click('#ipk .ipk-kinds [data-k="all"]');
    await w.fill('#ipk-q', 'Peleryna Start');
    await w.waitForFunction(() => document.querySelectorAll('#ipk .ipk-t').length === 1);
    await shot('admin-picker.png');
    await w.keyboard.press('Escape');
    await w.waitForSelector('#ipk', { state: 'detached' });
    await w.click('#ga-pick + .ipick');
    assert.equal(await w.inputValue('#ipk-q'), 'Peleryna Start', 'okno pamięta szukanie');
    await w.press('#ipk-q', 'Enter');
    await w.waitForSelector('#ipk', { state: 'detached' });
    assert.equal(await w.inputValue('#ga-pick'), 'cape_start', 'Enter wybiera pierwszy kafelek');
    assert.match(await w.textContent('#ga-pick + .ipick'), /Peleryna Start.*Peleryna/s, 'przycisk pokazuje wybraną rzecz');
    await w.click('#ga-pick + .ipick'); await w.fill('#ipk-q', ''); await w.keyboard.press('Escape');
    ok('(aw) panel admina: wybór przedmiotu w oknie z kafelkami, rodzajami i szukaniem');
    await w.fill('#ga-note', 'Wesołych Świąt od MiB!');
    const giftsBefore = fake.st.gifts.length;
    await w.click('#ga-go');
    await w.click('#cfm-ok');
    await until(() => fake.st.gifts.length > giftsBefore);
    const toAll = fake.st.gifts.slice(giftsBefore);
    assert.ok(toAll.every(g => g.cosmetic === 'cape_start' && g.message === 'Wesołych Świąt od MiB!' && g.user !== sier.id), 'tylko gracze bez tej peleryny');
    assert.ok(toAll.some(g => g.user === ziomek.id) && !toAll.some(g => g.user === kolega.id), 'Ziomek dostaje prezent, Kolega już ma tę pelerynę');
    ok('(ah) prezent dla wszystkich graczy, którzy go nie mają');

    await w.click('.nav[data-p="set"]');
    await w.click('.stab[data-st="game"]');
    assert.equal(await w.isChecked('#s-mib'), true, 'mod MiB domyślnie włączony');
    await w.uncheck('#s-mib');
   
    await w.waitForFunction(() => document.getElementById('s-msg').textContent !== '');
    assert.equal((await w.evaluate(() => mib.call('settings:get'))).mibMod, false);
    await w.check('#s-mib');
    ok('(p) ustawienie „Mod MiB w grze” zapisuje się');
    // „Optymalizuj” (1.1.0): propozycja dla komputera (16 GB, 8 rdzeni), wersja 1.8.9 → 3 GB, profil PvP, mody na FPS i priorytet
    await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('sys:info'); ipcMain.handle('sys:info', () => ({ totalMb: 16384, cores: 8, cpu: 'Test CPU', gpu: 'NVIDIA' })); });
    await w.evaluate(() => { const s = document.getElementById('sel'); s.value = '1.8.9'; });
    await w.uncheck('#s-pri');
    await w.click('#s-opt');
    await w.waitForSelector('#cfm .optbox .optrow');
    assert.match(await w.textContent('#cfm .optbox'), /16 GB RAM, 8 rdzeni, karta graficzna NVIDIA.*Pamięć dla gry.*3 GB.*PvP — wydajny.*Wysoki priorytet gry.*wyłączone →.*włączone.*Zasięg widzenia.*16 chunków.*Limit FPS.*bez limitu/s);
    await w.waitForTimeout(500);
    await shot('optimize.png');
    await w.click('#cfm-ok');
    await w.waitForSelector('.toast:has-text("Zapisano ustawienia dobrane do tego komputera")');
    const opt = await w.evaluate(() => mib.call('settings:get'));
    assert.deepEqual([opt.ram, opt.priority, opt.perfMods, /UseG1GC -XX:MaxGCPauseMillis=50/.test(opt.jvm)], [3072, true, true, true], 'ustawienia zapisane: ' + JSON.stringify(opt));
    assert.equal((await w.evaluate(() => mib.call('tune:get', '1.8.9'))).cur.renderDistance, '16', 'grafika w grze czeka na uruchomienie');
    assert.equal(await w.inputValue('#s-prof'), 'pvp', 'profil wydajności pokazuje zapisany wybór');
    await w.click('#s-opt');
    await w.waitForSelector('#cfm:has-text("Wszystko jest już dobrze dobrane")');
    await w.click('#cfm-ok');
    ok('(be) „Optymalizuj”: pamięć, JVM, mody na FPS i priorytet dobrane do komputera i zapisane');

    // Motyw launchera (0.36.0): gotowe palety, Własny, kod, zapis na profilu, kolory dla gry; święta wygrywają
    await app.evaluate(({ ipcMain }) => { global.styleSet = []; ipcMain.removeHandler('style:set'); ipcMain.handle('style:set', (_, o) => { global.styleSet.push(o.colors); }); });
    await w.click('.stab[data-st="look"]');
    await w.waitForSelector('#s-style .sty[data-s="mib"].on');
    assert.deepEqual(await w.$$eval('#s-style .sty', l => l.map(b => b.dataset.s)), ['mib', 'ocean', 'las', 'lawa', 'snieg', 'neon', 'zachod', 'mieta', 'wisnia', 'zloto', 'grafit', 'lawenda', 'custom']);
    const am = () => w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am').trim());
    // edytor motywu (od 0.47.0): kafelek albo „Zmień motyw…” otwiera okno z podglądem drugiego launchera; zmiany tylko w podglądzie do „Zapisz”
    const frameReady = () => w.waitForFunction(() => { const d = document.getElementById('ted-frame').contentDocument; return d && d.getElementById('app') && d.getElementById('side'); });
    const fcss = n => w.evaluate(k => getComputedStyle(document.getElementById('ted-frame').contentDocument.documentElement).getPropertyValue(k).trim(), n);
    const fstyle = (sel, prop) => w.evaluate(([q, k]) => getComputedStyle(document.getElementById('ted-frame').contentDocument.querySelector(q))[k], [sel, prop]);
    const saved = () => w.waitForFunction(() => !document.getElementById('ted').classList.contains('on'));
    await w.click('#s-style .sty[data-s="ocean"]');
    await w.waitForSelector('#ted.on'); await frameReady();
    assert.equal(await w.inputValue('#s-code'), 'MIBT-38bdf8-020814-0a1628-7dd3fc');
    assert.equal(await w.isVisible('#ted-modes'), false, 'tryb ustawia motyw');
    assert.equal(await fcss('--am'), '#38bdf8', 'podgląd: Ocean');
    assert.notEqual(await am(), '#38bdf8', 'launcher jeszcze bez zmian');
    await shot('style-editor.png');
    await w.click('#ted-save'); await saved();
    await w.waitForFunction(() => document.documentElement.dataset.style === 'ocean');
    assert.equal(await w.textContent('#s-cur'), 'Ocean');
    // w czasie święta (dowolnego) jego kolory wygrywają z motywem launchera
    const holiday = await w.evaluate(() => document.documentElement.classList.contains('t-halloween') || document.documentElement.classList.contains('themed'));
    if (holiday) assert.notEqual(await am(), '#38bdf8', 'w święto motyw święta wygrywa z Oceanem');
    const wasThemes = await w.isChecked('#s-themes');
    if (wasThemes) await w.uncheck('#s-themes');
    await w.waitForFunction(() => !document.documentElement.classList.contains('t-halloween') && !document.documentElement.classList.contains('themed'));
    assert.equal(await am(), '#38bdf8', 'Ocean: akcent');
    await w.locator('#s-style-row').scrollIntoViewIfNeeded();
    await shot('style-ocean.png');
    // zmiana koloru w gotowym motywie robi z niego Własny
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on'); await frameReady();
    await w.fill('#s-own-a', '#ff3366');
    await until(async () => (await fcss('--am')) === '#ff3366');
    assert.ok(await w.$('#ted-style .sty[data-s="custom"].on'), 'Ocean z innym akcentem to Własny');
    assert.match(await w.inputValue('#s-code'), /^MIBT-ff3366-020814-0a1628-7dd3fc$/);
    assert.equal(await am(), '#38bdf8', 'przed zapisem launcher bez zmian');
    // Własny — dodatki: tekst, paski, przejścia, kształt/ruch/szybkość cząsteczek, kod z dodatkami, „auto”
    assert.equal(await w.$$eval('#s-more .sc.isauto', l => l.length), 4, 'bez dodatków wszystkie kolory „auto”');
    await w.fill('#s-own-t', '#ffee00');
    await until(async () => (await fcss('--t')) === '#ffee00');
    await w.fill('#s-own-s', '#202020');
    await until(async () => (await fstyle('#side', 'backgroundColor')) === 'rgb(32, 32, 32)');
    await w.fill('#s-own-d', '#0000ff');
    await until(async () => /linear-gradient/.test(await fstyle('#app', 'backgroundImage')));
    await w.fill('#s-own-g', '#22ccff');
    await w.click('#ted-tabs [data-tab="more"]'); await w.selectOption('#s-own-k', 'heart'); await w.selectOption('#s-own-v', 'float'); await w.selectOption('#s-own-q', 'fast');
    await until(async () => /-Kheart-Vfloat-Qfast$/.test(await w.inputValue('#s-code')));
    assert.match(await w.inputValue('#s-code'), /^MIBT-ff3366-[0-9a-f]{6}-[0-9a-f]{6}-[0-9a-f]{6}-Tffee00-S202020-G22ccff-D0000ff-Kheart-Vfloat-Qfast$/);
    assert.equal(await w.$eval('#s-more .sc[data-f="t"]', l => l.classList.contains('isauto')), false);
    await w.waitForTimeout(400);
    await shot('style-own-more.png');
    const extCode = await w.inputValue('#s-code');
    await w.click('#ted-tabs [data-tab="theme"]'); await w.click('#s-more .auto[data-f="t"]');
    await until(async () => (await fcss('--t')) !== '#ffee00');
    assert.doesNotMatch(await w.inputValue('#s-code'), /-T/, 'auto: tekst znów wyliczany');
    await w.click('#ted-tabs [data-tab="more"]'); await w.fill('#s-code-in', 'to nie kod'); await w.click('#s-code-use');
    await w.waitForSelector('.toast:has-text("To nie jest kod motywu")');
    await w.fill('#s-code-in', extCode); await w.click('#s-code-use');
    await until(async () => (await fcss('--t')) === '#ffee00');
    assert.equal(await w.inputValue('#s-own-k'), 'heart', 'kod z dodatkami przywraca kształt cząsteczek');
    await w.click('#ted-save'); await saved();
    await until(async () => (await w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--t').trim())) === '#ffee00');
    assert.equal(await am(), '#ff3366', 'po „Zapisz” launcher ma Własny');
    assert.equal(await w.$eval('#side', e => getComputedStyle(e).backgroundColor), 'rgb(32, 32, 32)');
    // kod gotowej palety w edytorze = ta paleta
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on'); await frameReady();
    await w.click('#ted-tabs [data-tab="more"]'); await w.fill('#s-code-in', 'MIBT-ec4899-07020f-120822-22d3ee'); await w.click('#s-code-use');
    assert.ok(await w.$('#ted-style .sty[data-s="neon"].on'), 'kod gotowej palety ustawia tę paletę');
    await w.click('#ted-save'); await saved();
    await w.waitForFunction(() => document.documentElement.dataset.style === 'neon');
    await until(() => (fake.st.users.find(u => u.settings && u.settings.style) || {}).settings?.style?.p === 'neon');
    const styleSent = await app.evaluate(() => global.styleSet);
    assert.equal(styleSent[styleSent.length - 1].split(',')[5], 'ec4899', 'kolory menu w grze dla neonu');
    await w.click('#s-style .sty[data-s="custom"]'); await w.waitForSelector('#ted.on');
    assert.equal(await w.inputValue('#s-own-a'), '#ff3366', 'Własny pamięta swoje kolory');
    await w.keyboard.press('Escape');
    await saved();
    assert.equal(await w.evaluate(() => document.documentElement.dataset.style), 'neon', 'Esc = Anuluj');
    await w.click('#s-style .sty[data-s="mib"]'); await w.waitForSelector('#ted.on');
    assert.equal(await w.isVisible('#ted-modes'), true, 'MiB: tryb i akcent');
    await w.click('#ted-save'); await saved();
    await w.waitForFunction(() => !document.documentElement.dataset.style && !document.getElementById('mib-style'));
    assert.equal(await app.evaluate(() => global.styleSet[global.styleSet.length - 1]), '', 'MiB: zwykłe kolory w grze');
    if (wasThemes) await w.check('#s-themes');
    ok('(au) edytor motywu: podgląd drugiego launchera, Zapisz/Anuluj/Esc, gotowe palety, Własny z dodatkami, kod, profil, kolory w grze, święta wygrywają');
    // Wygląd elementów (1.1.0): sekcje edytora, klik w podgląd przenosi do sekcji, napis GRAJ, kod z „~”, profil; własny CSS tylko lokalnie
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on'); await frameReady();
    assert.deepEqual(await w.$$eval('#ted-parts section', l => l.map(x => x.id)), ['ts-btn', 'ts-go', 'ts-side', 'ts-top', 'ts-card', 'ts-text', 'ts-ctl', 'ts-home', 'ts-misc']);
    assert.equal(await w.$$eval('#ted-jump button', l => l.length), 9, 'przyciski wszystkich elementów');
    await w.evaluate(() => { document.getElementById('ted-ctl').scrollTop = 0; });
    const goPt = await w.evaluate(() => { const f = document.getElementById('ted-frame'), r = f.contentDocument.getElementById('go').getBoundingClientRect(), b = f.getBoundingClientRect(), k = b.width / f.width; return { x: b.left + (r.left + r.width / 2) * k, y: b.top + (r.top + r.height / 2) * k }; });
    await w.mouse.move(goPt.x, goPt.y);
    await w.waitForFunction(() => { const h = document.getElementById('ted-frame').contentDocument.getElementById('ted-hit'); return h && h.style.display === 'block' && h.textContent === 'Przycisk GRAJ'; });
    await w.mouse.click(goPt.x, goPt.y);
    await w.waitForSelector('#ted-jump button.on[data-s="ts-go"]');
    await until(async () => (await w.evaluate(() => { const c = document.getElementById('ted-ctl').getBoundingClientRect(), r = document.getElementById('ts-go').getBoundingClientRect(); return r.top >= c.top && r.top < c.top + 200; })));
    await w.fill('#ts-go input[data-part="gt"]', 'START');
    const goText = () => w.evaluate(() => document.getElementById('ted-frame').contentDocument.getElementById('go').firstChild.nodeValue);
    await until(async () => (await goText()) === 'START');
    await w.selectOption('#ts-go select[data-part="gs"]', 'pill');
    await until(async () => (await fstyle('.go', 'borderTopLeftRadius')) === '999px');
    await w.click('#ted-jump [data-s="ts-btn"]'); await w.selectOption('#ts-btn select[data-part="bs"]', 'outline');
    await w.click('#ted-jump [data-s="ts-side"]'); await w.selectOption('#ts-side select[data-part="sw"]', 'icons');
    await until(async () => (await fcss('--side-w')) === '76px');
    assert.equal(await fstyle('.nav span', 'display'), 'none', 'tylko ikony');
    await w.click('#ted-tabs [data-tab="more"]'); await w.fill('#s-css', '#crumb{letter-spacing:.5em}');
    await until(async () => parseFloat(await fstyle('#crumb', 'letterSpacing')) > 5);
    assert.equal(await w.inputValue('#s-code'), 'MIBT-a855f7-07020c-100618-c77dff~bs=outline,gs=pill,sw=icons,gt=START', 'kod motywu z wyglądem elementów (bez własnego CSS)');
    assert.equal(await w.evaluate(() => document.documentElement.style.getPropertyValue('--side-w') || getComputedStyle(document.documentElement).getPropertyValue('--side-w').trim()), '220px', 'przed zapisem launcher bez zmian');
    await w.waitForTimeout(300);
    await shot('style-parts.png');
    await w.click('#ted-save'); await saved();
    assert.equal(await w.evaluate(() => document.getElementById('go').firstChild.textContent), 'START');
    assert.equal(await w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--side-w').trim()), '76px');
    assert.ok(parseFloat(await w.$eval('#crumb', e => getComputedStyle(e).letterSpacing)) > 5, 'własny CSS działa w launcherze');
    await until(() => (fake.st.users.find(u => u.settings && u.settings.parts) || {}).settings?.parts?.gt === 'START');
    assert.ok(!JSON.stringify(fake.st.users.map(u => u.settings || null)).includes('letter-spacing'), 'własny CSS nie trafia na profil');
    await w.keyboard.press('Control+Shift+Backspace');
    await w.waitForSelector('.toast:has-text("Własny CSS wyłączony")');
    assert.equal(await w.$eval('#mib-usercss', e => e.textContent), '', 'awaryjne wyłączenie własnego CSS');
    // Zresetuj = wygląd MiB; wklejony kod przywraca wygląd elementów
    await w.click('#s-theme-open'); await w.waitForSelector('#ted.on'); await frameReady();
    assert.equal(await w.inputValue('#s-css'), '#crumb{letter-spacing:.5em}', 'wyłączony CSS czeka w edytorze');
    await w.click('#ted-reset');
    await until(async () => (await w.inputValue('#ts-btn select[data-part="bs"]')) === 'solid');
    assert.doesNotMatch(await w.inputValue('#s-code'), /~/);
    await w.click('#ted-tabs [data-tab="more"]'); await w.fill('#s-code-in', 'MIBT-a855f7-07020c-100618-c77dff~bs=outline,gs=pill,sw=icons,gt=START'); await w.click('#s-code-use');
    await until(async () => (await w.inputValue('#ts-side select[data-part="sw"]')) === 'icons');
    assert.equal(await goText(), 'START');
    // układ (1.5.0): przeciągnięcie karty na podglądzie, lista, ukrywanie, cofnij/ponów, menu u góry, zapis
    await w.click('#ted-reset');
    await w.click('#ted-tabs [data-tab="layout"]');
    const fpt = (q, fx = .5, fy = .5) => w.evaluate(([s, a, b]) => { const f = document.getElementById('ted-frame'), r = f.contentDocument.querySelector(s).getBoundingClientRect(), c = f.getBoundingClientRect(), k = c.width / f.width; return [c.left + (r.left + r.width * a) * k, c.top + (r.top + r.height * b) * k]; }, [q, fx, fy]);
    const drag = async (a, b) => { await w.mouse.move(...a); await w.mouse.down(); await w.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 }); await w.mouse.move(...b, { steps: 4 }); await w.mouse.up(); };
    const lay = k => w.evaluate(x => TD.parts[x] || '', k);
    await drag(await fpt('#center', .4, .9), await fpt('#hero', .3, .05));
    await until(async () => /^play6\.hero6\./.test(await lay('lh')));
    await until(async () => (await fstyle('#center', 'order')) === '1');
    assert.equal(await w.evaluate(() => getComputedStyle(document.getElementById('center')).order), '0', 'launcher bez zmian przed zapisem');
    await w.click('#ted-undo'); assert.equal(await lay('lh'), '', 'Cofnij wraca do domyślnego układu');
    await w.click('#ted-redo'); assert.match(await lay('lh'), /^play6/);
    await w.click('#ted-zones [data-zone="lh"] [data-f="lhnewsw6"]'); await w.click('#ted-zones [data-zone="lh"] [data-f="lhtoolsc"]');
    await until(async () => /news6.*-tools6/.test(await lay('lh')));
    assert.ok(await w.$eval('#ted-zones [data-f="lhplayc"]', e => e.disabled), 'karty GRAJ nie da się ukryć');
    await w.click('#ted-zones [data-zone="lm"] summary'); await w.click('#ted-zones [data-f="lmshopc"]');
    await w.selectOption('#ted-zones select[data-part="sp"]', 'top');
    await shot('style-layout.png');
    await w.click('#ted-save'); await saved();
    await w.click('#side .nav[data-p="home"]');
    assert.deepEqual(await w.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), s = r('#side'); return [r('#center').bottom <= r('#hero').top, r('.home>.tools').height, s.width > s.height, r('#side .nav[data-tab="shop"]').width > 0, document.querySelector('#side .nav[data-tab="shop"]').hasAttribute('aria-hidden')]; }), [true, 0, true, true, false], 'układ działa w launcherze');
    await until(() => fake.st.users.some(u => u.settings?.parts?.sp === 'top'));
    await w.click('#side .nav[data-p="set"]'); await w.click('#s-theme-open'); await w.waitForSelector('#ted.on'); await frameReady();
    await w.click('#ted-reset'); await w.click('#ted-save'); await saved();
    assert.equal(await w.evaluate(() => document.getElementById('go').firstChild.textContent), 'GRAJ');
    assert.equal(await w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--side-w').trim()), '220px');
    assert.equal(await w.$eval('#mib-parts', e => e.textContent), '');
    ok('(bc) wygląd elementów: sekcje edytora, klik w podgląd, napis i kształt GRAJ, tylko ikony, kod z wyglądem elementów, profil, własny CSS tylko lokalnie z awaryjnym wyłączeniem');
    fake.st.presence[sier.id] = { at: Date.now(), playing: false };
    await w.click('.stab[data-st="priv"]');
    await w.check('#s-inv');
    await until(() => !fake.st.presence[sier.id] && fake.st.calls.some(c => c.path === '/rest/v1/rpc/presence_ping' && c.body.p_hidden === true));
    await w.uncheck('#s-inv');
    await until(() => !!fake.st.presence[sier.id]);
    ok('(ai) tryb niewidoczny: znajomi widzą offline, po wyłączeniu znów online');
    assert.equal(await w.isChecked('#s-cf'), true, 'filtr wulgaryzmów domyślnie włączony');
    await w.uncheck('#s-cf');
    await w.waitForFunction(() => mib.call('settings:get').then(s => s.chatFilter === false));
    // (pomysłów innych graczy już nie widać, więc filtr sprawdzamy w rozmowie ze znajomym)
    if (!fake.st.friends.some(f => f.accepted && [f.from, f.to].includes(kolega.id) && [f.from, f.to].includes(sier.id))) fake.st.friends.push({ from: kolega.id, to: sier.id, accepted: true });
    fake.st.messages.push({ id: ++fake.st.msgId, from: kolega.id, to: sier.id, body: 'Ale kurwa gra', at: new Date().toISOString(), read: true });
    await w.click('.nav[data-p="friends"]');
    await w.click('#fr-list .frow:has-text("Kolega") .chat-b');
    await w.waitForSelector('#chat .msg:has-text("Ale kurwa gra")');
    await w.press('#chat-in', 'Escape');
    await w.click('.nav[data-p="set"]');
    await w.click('.stab[data-st="priv"]');
    await w.check('#s-cf');
    ok('(al) filtr wulgaryzmów można wyłączyć w Ustawieniach');

    // Moje mody: pliki .jar przeciągnięte do okna (ten sam kanał co upuszczenie na stronę)
    {
      const AdmZip = require(path.join(ROOT, 'node_modules/adm-zip'));
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-drop-'));
      const mk = (name, entry) => { const z = new AdmZip(); z.addFile(entry, Buffer.from('{}')); z.writeZip(path.join(dir, name)); return path.join(dir, name); };
      const fab = mk('sodium-test.jar', 'fabric.mod.json'), forge = mk('forge-only.jar', 'META-INF/mods.toml'), junk = mk('notatki.jar', 'readme.txt');
      fs.writeFileSync(path.join(dir, 'obraz.png'), 'x');
      const r = await w.evaluate(p => mib.call('mods:add', { gv: '1.21.11', paths: p }), [fab, forge, junk, path.join(dir, 'obraz.png')]);
      assert.deepEqual(r.added, ['sodium-test.jar']);
      assert.deepEqual(r.errors.map(e => e.code), ['wrong_loader', 'not_mod', 'not_jar'], 'Forge do wersji z Fabricem, nie-mod i nie-.jar odrzucone');
      const again = await w.evaluate(p => mib.call('mods:add', { gv: '1.21.11', paths: [p] }), fab);
      assert.equal(again.errors[0].code, 'exists');
      // Fabric: mod na inną wersję gry i mod z biblioteką, której nie ma (ani w Modrinth) — odrzucone z powodem
      const mkJson = (name, j) => { const z = new AdmZip(); z.addFile('fabric.mod.json', Buffer.from(JSON.stringify(j))); z.writeZip(path.join(dir, name)); return path.join(dir, name); };
      const oldMc = mkJson('stary-mod.jar', { schemaVersion: 1, id: 'starymod', version: '1.0', depends: { minecraft: '1.20.1' } });
      const noLib = mkJson('bez-biblioteki.jar', { schemaVersion: 1, id: 'bezbiblioteki', version: '1.0', depends: { 'mib-test-brak-takiej-biblioteki': '*' } });
      const bad = await w.evaluate(p => mib.call('mods:add', { gv: '1.21.11', paths: p }), [oldMc, noLib]);
      assert.deepEqual(bad.added, []);
      assert.deepEqual(bad.errors.map(e => [e.code, e.need]), [['wrong_game', '1.20.1'], ['needs', 'mib-test-brak-takiej-biblioteki']]);
      assert.deepEqual(await w.evaluate(e => dropMsg(e), bad.errors[0]), 'Ten mod jest na inną wersję gry (Minecraft 1.20.1).');
      const list = await w.evaluate(() => mib.call('mods:list', '1.21.11'));
      assert.ok(list.some(m => m.file === 'sodium-test.jar'), 'mod na liście Moje mody');
      await w.click('#side .nav[data-p="hub"]'); await w.click('.nav[data-p="mods"]'); // Mody → zakładka Zainstalowane
      await w.waitForSelector('#p-mods.on #mdrop');
      await w.dispatchEvent('#p-mods', 'dragenter', { dataTransfer: await w.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.jar')); return d; }) });
      assert.ok(await w.$('#p-mods.drop'), 'pole upuszczania podświetla się przy przeciąganiu pliku');
      await shot('mods-drop.png');
      await w.dispatchEvent('#p-mods', 'dragleave');
      assert.equal(await w.$('#p-mods.drop'), null);
      ok('(x) mody przeciągnięte do Moje mody: tylko .jar z modem na loader i wersję gry, z bibliotekami');

      // awaria gry z winnym modem gracza: „Wyłącz <mod>” w oknie awarii wyłącza go w folderze (od 0.47.0)
      const culprit = mkJson('winny.jar', { schemaVersion: 1, id: 'winnymod', version: '1.0', depends: { minecraft: '*' } });
      assert.deepEqual((await w.evaluate(p => mib.call('mods:add', { gv: '1.21.11', paths: [p] }), culprit)).added, ['winny.jar']);
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('crashed', { code: 1, cause: 'mods', report: true, gv: '1.21.11',
        mods: [{ id: 'winnymod', name: 'Winny Mod', off: true }, { id: 'sodium', name: 'Sodium', off: false }] }));
      await w.waitForSelector('#crash.on #crash-mods button');
      assert.match(await w.textContent('#crash-t'), /Prawdopodobnie winny mod: Winny Mod, Sodium/);
      assert.deepEqual(await w.$$eval('#crash-mods button', l => l.map(b => b.textContent)), ['Wyłącz Winny Mod'], 'tylko mod gracza, nie Sodium od MiB');
      await shot('crash-mod.png');
      await w.click('#crash-mods button');
      await until(async () => (await w.evaluate(() => mib.call('mods:list', '1.21.11'))).some(m => m.file === 'winny.jar.disabled' && !m.on));
      await w.click('#crash-x');
      ok('(x2) okno awarii: winny mod gracza wyłączony jednym kliknięciem');
    }

    await new Promise(r => { fake.server.closeAllConnections && fake.server.closeAllConnections(); fake.server.close(r); });
    await w.click('#plbox');
    await w.waitForFunction(() => /Brak połączenia z serwerem MiB/.test(document.getElementById('prof-box').textContent), null, { timeout: 15000 });
    assert.equal(await w.isDisabled('#go'), false);
    await shot('prof-offline.png');
    ok('(e) bez serwera: komunikat, GRAJ dalej aktywny');

    // Usunięcie aktywnego konta Minecraft = wylogowanie z launchera: także z profilu MiB, a okno logowania Microsoftu
    // zapomina zapisane konta (ciasteczka Microsoftu znikają, inne zostają)
    const userData = await app.evaluate(({ app }) => app.getPath('userData'));
    fs.writeFileSync(path.join(userData, 'accounts.json'), JSON.stringify({ active: 'acc1', list: [{ id: 'acc1', name: 'Gracz_MS', t: 'x' }] }));
    await app.evaluate(async ({ session }) => {
      const exp = Date.now() / 1000 + 3600;
      await session.defaultSession.cookies.set({ url: 'https://login.live.com/', name: 'MSPAuth', value: '1', expirationDate: exp });
      await session.defaultSession.cookies.set({ url: 'https://example.com/', name: 'keep', value: '1', expirationDate: exp });
      await session.fromPartition('persist:mslogin').cookies.set({ url: 'https://login.microsoftonline.com/', name: 'ESTSAUTH', value: '1', expirationDate: exp });
    });
    await w.click('#accname');
    await w.click('#accmenu .ai[data-id="acc1"] .rm');
    await w.click('#cfm-ok');
    // bez konta: dolny blok „Zaloguj się” i znowu okno logowania
    await w.waitForFunction(() => document.getElementById('plname').textContent === 'Zaloguj się' && document.documentElement.classList.contains('nolog'));
    await w.waitForSelector('#gate.on #g-go');
    const left = await app.evaluate(async ({ session }) => ({ def: (await session.defaultSession.cookies.get({})).map(c => c.name),
      ms: (await session.fromPartition('persist:mslogin').cookies.get({})).length }));
    assert.deepEqual(left.def.filter(n => n === 'MSPAuth' || n === 'keep'), ['keep'], 'ciasteczko Microsoftu usunięte, inne zostaje');
    assert.equal(left.ms, 0, 'sesja okna logowania Microsoftu wyczyszczona');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(userData, 'accounts.json'), 'utf8')), { active: null, list: [] });
    ok('(u) usunięcie aktywnego konta: wylogowanie z profilu MiB i zapomniane konta w oknie Microsoftu');

    // Co nowego: po aktualizacji (inna wersja w mib-state.json) okno z listą zmian tej wersji, tylko raz
    fs.writeFileSync(path.join(userData, 'mib-state.json'), JSON.stringify({ lastVersion: '0.0.1' }));
    await w.reload();
    // bez konta po starcie najpierw okno logowania; „Co nowego” po nim
    await w.waitForSelector('#gate.on #g-later', { timeout: 15000 });
    assert.equal(await w.$('#wn'), null, '„Co nowego” czeka na okno logowania');
    await w.click('#g-later');
    await w.waitForSelector('#wn h4', { timeout: 15000 });
    assert.match(await w.textContent('#wn'), /Co nowego.*(Dodane|Zmienione|Usunięte)/s);
    await shot('whatsnew.png');
    await w.click('#wn-ok');
    assert.equal(JSON.parse(fs.readFileSync(path.join(userData, 'mib-state.json'), 'utf8')).lastVersion, require(path.join(ROOT, 'package.json')).version);
    ok('(aj) okno „Co nowego” raz po aktualizacji');

    assert.deepEqual(errors, []);
    ok('brak błędów JavaScript na stronie');
    console.log('ALL E2E PASSED, zrzuty w', OUT);
  } catch (e) {
    await shot('FAIL.png').catch(() => {});
    console.error('FAIL', e.message, '\nbłędy strony:', errors, '\nzrzut:', path.join(OUT, 'FAIL.png'), '\n' + String(e.stack).split('\n').filter(l => l.includes('profile.e2e')).join('\n'));
    process.exitCode = 1;
  } finally {
    await app.close();
    fake.server.close();
  }
})();
