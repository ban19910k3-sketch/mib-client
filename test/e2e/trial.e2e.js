// Okres próbny i demo Minecrafta (od 1.1.0): uruchamia launcher z atrapą Supabase i atrapą logowania Microsoftu (MIB_TEST_HOOKS).
// 1) pierwsze uruchomienie: 7 dni bez logowania, „Później”, plakietka w górnym pasku; konto bez kupionej gry = demo bez profilu MiB
// 2) po 8 dniach (czas serwera): okno logowania bez „Później”, Esc go nie zamyka
// 3) „ponowna instalacja” (nowy folder ustawień, ten sam komputer): okres dalej skończony
// Uruchom: xvfb-run -a node test/e2e/trial.e2e.js [katalog_na_zrzuty]
const path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const assert = require('node:assert/strict');
const { createFake } = require('../fake-supabase');
const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mib-trial-'));
const ok = m => console.log('PASS', m);

(async () => {
  const fake = createFake();
  await new Promise(r => fake.server.listen(0, '127.0.0.1', r));
  const start = async home => {
    const app = await _electron.launch({ executablePath: path.join(ROOT, 'node_modules/electron/dist/electron'), args: ['--no-sandbox', ROOT],
      env: { ...process.env, MIB_TEST_HOOKS: '1', MIB_SUPA_URL: 'http://127.0.0.1:' + fake.server.address().port, XDG_CONFIG_HOME: home } });
    const w = await app.firstWindow(), errors = [];
    w.on('pageerror', e => errors.push(e.message));
    await w.waitForSelector('#app.on', { timeout: 20000 });
    await w.click('#w-go', { timeout: 4000 }).catch(() => {});
    await w.waitForSelector('#gate.on #g-go', { timeout: 15000 });
    return { app, w, errors };
  };
  let app, w, errors;
  try {
    const homeA = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-home-'));
    ({ app, w, errors } = await start(homeA));
    await w.waitForFunction(() => !document.getElementById('g-trial').hidden && /Zostało: 7 dni/.test(document.getElementById('g-trial').textContent));
    assert.equal(await w.isVisible('#g-later'), true);
    const devs = Object.keys(fake.st.trials || {});
    assert.equal(devs.length, 1, 'komputer zgłoszony raz');
    assert.match(devs[0], /^[0-9a-f]{64}$/, 'tylko skrót identyfikatora komputera');
    assert.ok(!devs[0].includes(fs.readFileSync('/etc/machine-id', 'utf8').trim()), 'identyfikator nie wychodzi z komputera');
    await w.screenshot({ path: path.join(OUT, 'trial-gate.png') });
    await w.click('#g-later');
    await w.waitForFunction(() => document.getElementById('gate').hidden && document.documentElement.classList.contains('nolog'));
    await w.waitForSelector('#tb-trial:has-text("Okres próbny: 7 dni")');
    ok('pierwsze uruchomienie: 7 dni bez logowania, „Później”, plakietka w górnym pasku, skrót komputera w bazie');

    // konto Microsoft bez kupionego Minecrafta: msmc zgłasza brak profilu gry → oficjalne demo (login_with_xbox), bez profilu MiB
    await app.evaluate(({ ipcMain }) => {
      const msmc = globalThis.__mibRequire('msmc'), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
      const xbox = { getMinecraft: async () => { throw { ts: 'error.auth.minecraft.profile' }; }, xAuth: async () => 'XBL3.0 x=1;xsts',
        getSocial: async () => ({ getProfile: async () => ({ gamerTag: 'Demo Gracz' }) }), save: () => 'msmc-refresh-demo' };
      msmc.Auth.prototype.launch = async function () { return xbox; };
      msmc.Auth.prototype.refresh = async function () { return xbox; };
      const f = globalThis.fetch;
      globalThis.fetch = (u, o) => (String(u) === 'https://api.minecraftservices.com/authentication/login_with_xbox'
        ? Promise.resolve(new Response(JSON.stringify({ access_token: 'h.' + b64({ xuid: '2535' }) + '.s', username: '0123abcd-0123-abcd-0123-abcd0123abcd' }), { status: 200 })) : f(u, o));
      global.bought = 0; ipcMain.removeHandler('buy:minecraft'); ipcMain.handle('buy:minecraft', () => { global.bought++; return true; });
    });
    await w.click('#tb-trial');
    await w.waitForSelector('#gate.on #g-go');
    await w.click('#g-go');
    await w.waitForSelector('.toast:has-text("zagrasz w oficjalne demo")');
    await w.waitForFunction(() => document.documentElement.classList.contains('demo') && !document.documentElement.classList.contains('nolog'));
    assert.equal(await w.textContent('#accn'), 'DemoGracz (demo)');
    await w.waitForSelector('#tb-trial.demo:has-text("Demo Minecrafta")');
    assert.equal(await w.textContent('#plname'), 'Demo Minecrafta');
    assert.deepEqual((await w.evaluate(() => mib.call('accounts:list'))).map(a => [a.name, a.demo]), [['DemoGracz', true]]);
    assert.equal((await w.evaluate(() => mib.call('profile:status'))).state, 'demo', 'bez profilu MiB');
    assert.deepEqual(await w.evaluate(() => mib.call('prof:login', { email: 'a@b.pl', password: 'tajnehaslo1' })), { error: 'demo' }, 'logowanie e-mailem do profilu MiB zablokowane');
    assert.deepEqual(await w.evaluate(() => mib.call('prof:signup', { email: 'a@b.pl', password: 'tajnehaslo1' })), { error: 'demo' });
    assert.match(await w.evaluate(() => mib.call('launch', { version: '1.21.11', server: 'play.example.pl' })), /W demo Minecrafta nie da się grać na serwerach/);
    assert.ok(!fake.st.calls.some(c => /mc-login|link_minecraft|mib_hello/.test(c.path)), 'demo nie zakłada profilu MiB ani nie zgłasza gracza');
    for (const p of ['friends', 'ideas', 'prof']) {
      await w.click(`.nav[data-p="${p}"]`);
      await w.waitForSelector(`#p-${p}.on .democard`, { state: 'visible' });
      assert.equal(await w.$$eval(`#p-${p} > :not(.democard)`, l => l.filter(e => e.offsetParent).length), 0, 'strona MiB schowana w demo: ' + p);
    }
    assert.ok(await w.isVisible('.nav[data-p="friends"] .lki'), 'kłódka w pasku bocznym');
    await w.screenshot({ path: path.join(OUT, 'demo-prof.png') });
    await w.click('#side .nav[data-tab="shop"]');
    await w.waitForSelector('#cos-cta:has-text("dla graczy z kupionym Minecraftem")');
    await w.click('#cos-cta .b');
    await w.waitForFunction(() => true);
    assert.equal(await app.evaluate(() => global.bought), 1, '„Kup Minecraft” otwiera minecraft.net');
    await w.screenshot({ path: path.join(OUT, 'demo-shop.png') });
    assert.deepEqual(errors, []);
    ok('demo Minecrafta: konto bez gry loguje się, bez profilu MiB i coinsów, strony MiB z „Kup Minecraft”, bez serwerów');
    await app.close();

    // po 8 dniach (zegar serwera): okno logowania bez „Później”; konto usunięte — gracz bez logowania
    fs.rmSync(path.join(homeA, 'mib-client', 'accounts.json'), { force: true });
    for (const d of fs.readdirSync(homeA)) fs.rmSync(path.join(homeA, d, 'accounts.json'), { force: true });
    fake.st.trialNow = new Date(Date.now() + 8 * 864e5).toISOString();
    ({ app, w, errors } = await start(homeA));
    await w.waitForFunction(() => document.getElementById('g-trial').classList.contains('over') && document.getElementById('g-later').hidden);
    assert.match(await w.textContent('#g-trial'), /Okres próbny \(7 dni\) się skończył/);
    await w.keyboard.press('Escape'); await w.waitForTimeout(400);
    assert.equal(await w.isVisible('#gate'), true, 'Esc nie zamyka okna logowania po okresie próbnym');
    await w.screenshot({ path: path.join(OUT, 'trial-over.png') });
    assert.deepEqual(errors, []);
    ok('po 7 dniach: tylko logowanie, bez „Później” i Esc');
    await app.close();

    // ponowna instalacja z usuniętymi ustawieniami (nowy folder), ten sam komputer: okres dalej skończony
    const homeB = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-home-'));
    ({ app, w, errors } = await start(homeB));
    await w.waitForFunction(() => document.getElementById('g-trial').classList.contains('over') && document.getElementById('g-later').hidden);
    assert.equal(Object.keys(fake.st.trials).length, 1, 'ten sam komputer, ten sam wpis');
    ok('ponowna instalacja nie odnawia okresu próbnego');
    await app.close();
    console.log('ALL TRIAL E2E PASSED, zrzuty w ' + OUT);
    process.exit(0);
  } catch (e) {
    console.error(e);
    try { await w.screenshot({ path: path.join(OUT, 'FAIL.png') }); console.error('zrzut: ' + path.join(OUT, 'FAIL.png')); } catch {}
    try { await app.close(); } catch {}
    process.exit(1);
  }
})();
