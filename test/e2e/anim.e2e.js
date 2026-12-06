// Test animacji: uruchamia launcher i sprawdza stany po animacjach.
// Uruchom: xvfb-run -a node test/e2e/anim.e2e.js [katalog_na_zrzuty]
const path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mib-anim-'));
const ok = m => console.log('PASS', m);

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-home-'));
  const app = await _electron.launch({ executablePath: path.join(ROOT, 'node_modules/electron/dist/electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, XDG_CONFIG_HOME: home, MIB_SUPA_URL: 'http://127.0.0.1:9' } });
  const w = await app.firstWindow();
  const errors = [];
  w.on('pageerror', e => errors.push(e.message));
  try {
    // klatki splasha co 100 ms, do obejrzenia
    for (let i = 0; i < 70; i++) {
      if (await w.evaluate(() => document.getElementById('app').classList.contains('on')) && !(await w.$('#flylogo'))) break;
      await w.screenshot({ path: path.join(OUT, 'splash-' + String(i).padStart(2, '0') + '.png') });
      await w.waitForTimeout(100);
    }
    await w.waitForSelector('#app.on');
    await w.waitForTimeout(900);
    assert.equal(await w.$('#flylogo'), null, 'klon logo usunięty');
    // (okno logowania przy starcie zasłania launcher, więc sprawdzamy samo logo: animacja nie zostawiła go ukrytego)
    assert.notEqual(await w.evaluate(() => document.querySelector('.brand svg').style.visibility), 'hidden');
    ok('1 logo przeleciało i zostało na miejscu');

    await w.click('#w-go', { timeout: 3000 }).catch(() => {});
    await w.click('#g-later', { timeout: 8000 }); // okno logowania przy starcie (bez konta)
    // samouczek (1.1.0): pierwszy raz po powitaniu i oknie logowania; podświetla miejsca, Wstecz/Dalej/Esc
    await w.waitForSelector('#tour .tour-card', { timeout: 8000 });
    assert.match(await w.textContent('#tour .tour-card'), /Krok 1 \/ 8.*GRAJ i wersja gry/s);
    const holeOn = sel => w.evaluate(q => { const h = document.querySelector('#tour .tour-hole').getBoundingClientRect(), r = document.querySelector(q).getBoundingClientRect(); return Math.abs(h.left - (r.left - 6)) < 2 && Math.abs(h.top - (r.top - 6)) < 2; }, sel);
    await w.waitForTimeout(400);
    assert.ok(await holeOn('#center'), 'podświetlona karta wersji');
    await w.screenshot({ path: path.join(OUT, 'tour-1.png') });
    await w.click('#tour .tour-next');
    await w.waitForFunction(() => /Kosmetyki/.test(document.querySelector('#tour .tour-card b').textContent));
    await w.waitForTimeout(400);
    assert.ok(await holeOn('.nav[data-p="cos"]'), 'podświetlone Kosmetyki w pasku bocznym');
    await w.screenshot({ path: path.join(OUT, 'tour-2.png') });
    await w.keyboard.press('ArrowLeft');
    await w.waitForFunction(() => /Krok 1/.test(document.querySelector('#tour .tour-card small').textContent));
    for (let k = 0; k < 7; k++) await w.click('#tour .tour-next');
    await w.waitForFunction(() => document.getElementById('tour').classList.contains('center') && /Gotowe!/.test(document.querySelector('#tour .tour-card').textContent));
    await w.screenshot({ path: path.join(OUT, 'tour-end.png') });
    await w.click('#tour .tour-next');
    await w.waitForFunction(() => !document.getElementById('tour'));
    assert.equal(await w.evaluate(() => localStorage.getItem('mibtour')), 'done');
    await w.evaluate(() => mibTour.start());
    await w.waitForSelector('#tour .tour-card');
    await w.keyboard.press('Escape');
    await w.waitForFunction(() => !document.getElementById('tour'));
    ok('1b samouczek: po pierwszym uruchomieniu, podświetla miejsca, Wstecz/Dalej, Esc i ponowne uruchomienie');
    await w.click('.nav[data-p="set"]');
    await w.waitForTimeout(400);
    const ind = await w.evaluate(() => {
      const a = document.querySelector('.nav.act'), m = /translateY\(([-\d.]+)px\)/.exec(document.getElementById('navind').style.transform);
      return { y: m ? +m[1] : null, want: a.offsetTop + (a.offsetHeight - document.getElementById('navind').offsetHeight) / 2 };
    });
    assert.ok(ind.y !== null && Math.abs(ind.y - ind.want) <= 2, JSON.stringify(ind));
    ok('2 znacznik menu przesunięty do aktywnej zakładki');

    await w.click('.nav[data-p="home"]');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('progress', 47));
    await w.waitForTimeout(200);
    assert.equal(await w.evaluate(() => document.getElementById('go').style.getPropertyValue('--fill')), '45%');
    assert.equal(await w.textContent('#ver'), 'Pobieranie 47%');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('dlspeed', 3355443));
    await w.waitForTimeout(150);
    assert.equal(await w.textContent('#ver'), 'Pobieranie 47% · 3,2 MB/s', 'prędkość pobierania (1.2.0)');
    await w.screenshot({ path: path.join(OUT, 'play-progress.png') });
    // launcher śpi w czasie gry (1.2.0): klasa gaming po starcie gry, gdy okno launchera nie jest aktywne (od 1.2.2 — gracz
    // patrzący na launcher w czasie gry widzi okna, np. kalendarz adwentowy), zdjęta po zamknięciu
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('started'));
    await w.evaluate(() => dispatchEvent(new Event('blur')));
    await w.waitForTimeout(150);
    assert.ok(await w.evaluate(() => document.documentElement.classList.contains('gaming') && mib3d.sleep));
    await w.evaluate(() => dispatchEvent(new Event('focus')));
    assert.ok(await w.evaluate(() => !document.documentElement.classList.contains('gaming')), 'okno launchera aktywne — nie śpi');
    await w.evaluate(() => dispatchEvent(new Event('blur')));
    await w.evaluate(() => { mibConfirm('Test okna w czasie gry', { single: true }); });
    await w.waitForTimeout(400);
    assert.ok(await w.evaluate(() => getComputedStyle(document.querySelector('#cfm .m')).opacity === '1'), 'okno widoczne mimo uśpienia');
    await w.click('#cfm-ok');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('closed', 0));
    await w.waitForTimeout(150);
    assert.ok(await w.evaluate(() => !document.documentElement.classList.contains('gaming') && !mib3d.sleep));
    await w.waitForTimeout(200);
    assert.equal(await w.evaluate(() => document.getElementById('go').style.getPropertyValue('--fill')), '0%');
    ok('3 postęp pobierania w przycisku GRAJ');

    // strona główna (1.2.0): ulubione wersje, „Sprawdź, czy wszystko gotowe”, „Wyczyść stare pliki”, nick bez konta
    await w.click('.vchg');
    await w.waitForSelector('#vp.on');
    await w.hover('.vp-v[data-v="1.16.5"]');
    await w.click('.vp-v[data-v="1.16.5"] .vp-fav');
    assert.equal(await w.evaluate(() => document.querySelector('#vp-list .vp-sec h4').textContent), 'Ulubione');
    assert.deepEqual(await w.evaluate(() => JSON.parse(localStorage.getItem('mibvfav'))), ['1.16.5']);
    assert.equal(await w.evaluate(() => document.getElementById('sel').value) !== '1.16.5', true, 'gwiazdka nie wybiera wersji');
    await w.keyboard.press('Escape');
    await w.waitForFunction(() => !document.getElementById('vp').classList.contains('on'));
    await w.click('#q-diag');
    await w.waitForFunction(() => document.querySelectorAll('#cfm .diag li').length >= 5, null, { timeout: 20000 });
    assert.match(await w.textContent('#cfm .diag'), /Konto Microsoft.*Zaloguj się.*Miejsce na dysku/s);
    await w.screenshot({ path: path.join(OUT, 'home-diag.png') });
    await w.click('#cfm-no');
    await w.evaluate(() => { mibClean(); });
    await w.waitForFunction(() => /Nie ma nic do usunięcia|Zwolnisz/.test((document.getElementById('cfm') || {}).textContent || ''), null, { timeout: 20000 });
    await w.click('#cfm-no');
    await w.click('#nick');
    await w.waitForSelector('#gate.on', { timeout: 5000 });
    await w.click('#g-later');
    assert.ok(await w.evaluate(() => typeof mibSfx.reward === 'function' && document.getElementById('s-sfx').checked === false));
    ok('3b strona główna: ulubione wersje, sprawdzenie przed grą, czyszczenie plików, nick bez konta, dźwięki wyłączone');

    // mody (1.2.0): „Cofnij aktualizację” (mods-old + mapa updated) i „Kopie modów” — bez sieci
    {
      const AdmZip = require('adm-zip');
      const jar = (id, v) => { const z = new AdmZip(); z.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id, version: v, name: id }))); return z.toBuffer(); };
      for (const name of ['mib-client', 'MiB Client']) {
        const inst = path.join(home, name, 'minecraft', 'instances', '1.8.9');
        fs.mkdirSync(path.join(inst, 'mods'), { recursive: true }); fs.mkdirSync(path.join(inst, 'mods-old'), { recursive: true });
        fs.writeFileSync(path.join(inst, 'mods', 'zoomify-2.14.jar'), jar('zoomify', '2.14'));
        fs.writeFileSync(path.join(inst, 'mods-old', 'zoomify-2.13.jar'), jar('zoomify', '2.13'));
        fs.writeFileSync(path.join(inst, 'mib-instance.json'), JSON.stringify({ loader: 'fabric', updated: { 'zoomify-2.14.jar': 'zoomify-2.13.jar' } }));
      }
      await w.evaluate(() => { setNolog(false); logged = true; const s = document.getElementById('sel'); s.value = '1.8.9'; s.dispatchEvent(new Event('change')); });
      await w.click('.nav[data-p="hub"]'); await w.waitForTimeout(200); await w.click('#modtabs .nav[data-p="mods"]');
      await w.waitForSelector('#mlist .mrow .b.u');
      await w.click('#mbak'); await w.click('#cfm .mbk-list .b'); // „Zrób kopię teraz”
      await w.waitForSelector('.toast:has-text("Zapisano kopię modów")');
      await w.click('#mlist .mrow .b.u');
      await w.waitForFunction(() => [...document.querySelectorAll('#mlist .mrow span:first-child')].map(x => x.textContent).join() === 'zoomify-2.13.jar');
      await w.click('#mbak'); await w.waitForSelector('#cfm .mbk-list [data-id]');
      await w.click('#cfm .mbk-list [data-id]'); await w.click('#cfm .mbk-list [data-id]'); // dwa kliknięcia: „Na pewno? Przywróć”
      await w.waitForFunction(() => [...document.querySelectorAll('#mlist .mrow span:first-child')].map(x => x.textContent).join() === 'zoomify-2.14.jar');
      await w.evaluate(() => { setNolog(true); logged = false; });
      await w.click('.nav[data-p="home"]');
      ok('3c mody: cofnięcie aktualizacji i kopia folderu mods');
    }

    const painted = () => w.evaluate(() => { const c = document.getElementById('fx'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
    await w.waitForTimeout(800);
    assert.ok(await painted() > 0, 'cząsteczki rysują się w tle');
    // od 0.47.0 przełącznik jest w edytorze motywu (#ted): zmiana w szkicu, launcher dopiero po „Zapisz”
    const fx = async on => {
      await w.evaluate(() => document.getElementById('s-theme-open').click());
      await w.waitForSelector('#ted.on');
      await w.evaluate(v => { const f = document.getElementById('s-fx'); f.checked = v; f.dispatchEvent(new Event('change')); }, on);
      await w.evaluate(() => document.getElementById('ted-save').click());
      await w.waitForSelector('#ted.on', { state: 'detached' }).catch(() => w.waitForFunction(() => !document.getElementById('ted').classList.contains('on')));
    };
    await fx(false);
    await w.waitForTimeout(300);
    assert.equal(await painted(), 0, 'wyłączone ustawieniem');
    await fx(true);
    await w.waitForTimeout(500);
    assert.ok(await painted() > 0, 'włączone z powrotem');
    ok('7 latające cząsteczki w tle i ich wyłączanie');

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('crashed', { code: 1, cause: 'memory', report: true }));
    await w.waitForSelector('#crash.on');
    assert.match(await w.textContent('#crash-t'), /zabrakło pamięci RAM/);
    await w.waitForTimeout(300);
    await w.screenshot({ path: path.join(OUT, 'crash.png') });
    assert.equal(await w.isVisible('#crash-safe'), false, 'bez bezpiecznego startu po pierwszej awarii');
    await w.click('#crash-x');
    // bezpieczny start (0.47.3): druga awaria z rzędu przy starcie, gracz ma swoje mody
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('crashed', { code: 1, cause: 'unknown', safe: true, gv: '1.21.11' }));
    await w.waitForSelector('#crash.on #crash-safe:not([hidden])');
    assert.match(await w.textContent('#crash-safe'), /drugi raz z rzędu.*Uruchom tylko z modami MiB/s);
    await w.screenshot({ path: path.join(OUT, 'crash-safe.png') });
    await w.click('#crash-x');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('crashed', { code: 1, cause: 'unknown', safeRun: true }));
    await w.waitForSelector('#crash.on');
    assert.match(await w.textContent('#crash-c'), /nawet bez Twoich modów/);
    assert.equal(await w.isVisible('#crash-safe'), false);
    assert.equal(await w.isVisible('#crash-sum'), false, 'bez przyczyny z raportu');
    await w.click('#crash-x');
    // kod −1 zamiast 4294967295 (main.js exitCode) z opisem i przyczyna z raportu awarii (1.1.0)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('crashed', { code: -1, info: 'crash', infoText: 'Minecraft się wysypał i zapisał raport awarii', summary: 'NullPointerException: x — mod: Zoomify', cause: 'unknown', report: true }));
    await w.waitForSelector('#crash.on #crash-sum:not([hidden])');
    assert.match(await w.textContent('#crash-c'), /Kod wyjścia gry: -1 \(Minecraft się wysypał i zapisał raport awarii\)\./);
    assert.equal(await w.textContent('#crash-sum'), 'Błąd: NullPointerException: x — mod: Zoomify');
    await w.screenshot({ path: path.join(OUT, 'crash-summary.png') });
    await w.click('#crash-x');
    ok('8 okno awarii gry z przyczyną, kodem −1 i bezpiecznym startem');

    await w.evaluate(() => window.mibUnlock({ name: 'Peleryna Start', type: 'cape' }));
    await w.waitForTimeout(250);
    assert.ok(await w.$('#unlock'));
    await w.screenshot({ path: path.join(OUT, 'unlock.png') });
    await w.waitForTimeout(2600);
    assert.equal(await w.$('#unlock'), null, 'nakładka sama znika');
    ok('6 efekt odblokowania pojawia się i znika');

    await w.evaluate(() => { localStorage.setItem('mibanim', 'off'); location.reload(); });
    await w.waitForSelector('#app.on');
    assert.ok(await w.evaluate(() => document.documentElement.classList.contains('noanim')));
    ok('animacje wyłączone ustawieniem');
    assert.deepEqual(errors, []);
    console.log('ALL ANIM E2E PASSED, klatki w', OUT);
  } catch (e) {
    await w.screenshot({ path: path.join(OUT, 'FAIL.png') }).catch(() => {});
    console.error('FAIL', e.message, errors);
    process.exitCode = 1;
  } finally { await app.close(); }
})();
