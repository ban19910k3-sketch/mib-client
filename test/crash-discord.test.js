const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net'), path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const { diagnoseCrash, crashMods, cleanErr, errReport, exitCode, exitInfo, crashSummary, crashExcerpt } = require('../lib/crash');
const { buildActivity, createPresence, encode } = require('../lib/discord');
const { pngInfo, validCapeSize, capeFrames, CAPE_FRAME_MS } = require('../lib/profile');

test('crashMods names the mod Fabric or the crash report blames', () => {
  assert.deepEqual(crashMods("- Mod 'Zoomify' (zoomify) 2.14.0 requires version 3.6.6 or later of yet_another_config_lib_v3, which is missing!"), [{ id: 'zoomify', name: 'Zoomify' }]);
  assert.deepEqual(crashMods("- Mod 'Iris' (iris) 1.8.0 is incompatible with any version of mod 'OptiFabric' (optifabric)!\n- Mod 'Iris' (iris) 1.8.0 requires sodium"), [{ id: 'iris', name: 'Iris' }]);
  assert.deepEqual(crashMods('Mixin apply for mod notenoughanimations failed notenoughanimations.mixins.json:X'), [{ id: 'notenoughanimations', name: 'notenoughanimations' }]);
  assert.deepEqual(crashMods('Suspected Mods: Not Enough Animations (notenoughanimations), Minecraft (minecraft)'), [{ id: 'notenoughanimations', name: 'Not Enough Animations' }]);
  assert.deepEqual(crashMods('Suspected Mods: NONE'), []);
  assert.deepEqual(crashMods("java.lang.RuntimeException: Could not execute entrypoint stage 'client' due to errors, provided by 'notenoughanimations' at 'dev.tr7zw.X'!"), [{ id: 'notenoughanimations', name: 'notenoughanimations' }]);
  // błąd mixina wskazuje winnego dokładniej niż mod, którego punkt startowy padł
  assert.deepEqual(crashMods("Mixin apply for mod moreculling failed x\nCould not execute entrypoint stage 'client' due to errors, provided by 'sodium' at 'y'!"), [{ id: 'moreculling', name: 'moreculling' }]);
  assert.deepEqual(crashMods('java.lang.OutOfMemoryError'), []);
});

test('diagnoseCrash recognizes common causes', () => {
  assert.equal(diagnoseCrash('Exception in thread "main" java.lang.OutOfMemoryError: Java heap space'), 'memory');
  assert.equal(diagnoseCrash('java.lang.UnsupportedClassVersionError: net/minecraft/client/main/Main has been compiled by a more recent version'), 'java');
  assert.equal(diagnoseCrash('Error: Could not create the Java Virtual Machine.\nInvalid maximum heap size: -Xmx99999G'), 'jvm');
  assert.equal(diagnoseCrash('net.fabricmc.loader.impl.FormattedException: Mod resolution encountered an incompatible mod set!'), 'mods');
  assert.equal(diagnoseCrash('Caused by: net.minecraftforge.fml.common.MissingModsException: Mod sodium requires fabric-api'), 'mods');
  assert.equal(diagnoseCrash('GLFW error 65542: WGL: The driver does not appear to support OpenGL'), 'gpu');
  assert.equal(diagnoseCrash('org.lwjgl.LWJGLException: Pixel format not accelerated'), 'gpu');
  assert.equal(diagnoseCrash('some random line'), 'unknown');
  assert.equal(diagnoseCrash(''), 'unknown');
});

test('buildActivity for launcher and game', () => {
  const l = buildActivity({ playing: false, since: 1000 });
  assert.equal(l.details, 'W launcherze');
  assert.equal(l.timestamps.start, 1000); // Discord: milisekundy
  assert.equal(l.assets.large_image, 'mib');
  assert.equal(l.buttons[0].url, 'https://github.com/ban19910k3-sketch/mib-client/releases/latest');
  const g = buildActivity({ playing: true, version: '1.8.9', since: 5000 });
  assert.equal(g.details, 'Gra w Minecraft 1.8.9');
  assert.equal(g.timestamps.start, 5000);
});

test('encode frames like Discord IPC', () => {
  const b = encode(1, { a: 1 });
  assert.equal(b.readInt32LE(0), 1);
  assert.equal(b.readInt32LE(4), 7);
  assert.equal(b.subarray(8).toString(), '{"a":1}');
});

// Atrapa klienta Discorda na gnieździe: odbiera handshake, odpowiada READY, zapisuje aktywności
function fakeDiscord(file) {
  const got = [];
  const server = net.createServer(sock => {
    let buf = Buffer.alloc(0);
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
        const op = buf.readInt32LE(0), len = buf.readInt32LE(4), msg = JSON.parse(buf.subarray(8, 8 + len));
        buf = buf.subarray(8 + len);
        got.push({ op, msg });
        if (op === 0) sock.write(encode(1, { cmd: 'DISPATCH', evt: 'READY', data: {} }));
      }
    });
  });
  return new Promise(r => server.listen(file, () => r({ server, got })));
}

test('presence connects, sends the handshake and the activity, and clears it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-')), file = path.join(dir, 'discord-ipc-0');
  const { server, got } = await fakeDiscord(file);
  const p = createPresence({ clientId: '123', pathFor: i => (i === 0 ? file : path.join(dir, 'none-' + i)), pid: 42 });
  p.set(buildActivity({ playing: true, version: '1.8.9', since: 0 }));
  await new Promise(r => setTimeout(r, 300));
  p.set(null);
  await new Promise(r => setTimeout(r, 200));
  p.stop();
  server.close();
  assert.deepEqual(got[0], { op: 0, msg: { v: 1, client_id: '123' } });
  const acts = got.filter(g => g.msg.cmd === 'SET_ACTIVITY');
  assert.equal(acts[0].msg.args.pid, 42);
  assert.equal(acts[0].msg.args.activity.details, 'Gra w Minecraft 1.8.9');
  assert.equal(acts.at(-1).msg.args.activity, undefined, 'wyczyszczenie statusu');
});

test('presence without Discord running fails silently', async () => {
  const p = createPresence({ clientId: '123', pathFor: i => path.join(os.tmpdir(), 'brak-discorda-' + process.pid + '-' + i), retryMs: 50 });
  p.set(buildActivity({ playing: false, since: 0 }));
  await new Promise(r => setTimeout(r, 200));
  p.stop();
});

test('presence is disabled without a client id', () => {
  const p = createPresence({ clientId: '' });
  assert.equal(p.enabled, false);
  p.set({});
  p.stop();
});

// PNG: 8 bajtów sygnatury, potem chunk IHDR z szerokością i wysokością
const png = (w, h) => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

test('pngInfo and cape sizes', () => {
  assert.deepEqual(pngInfo(png(64, 32)), { width: 64, height: 32 });
  assert.equal(pngInfo(Buffer.from('nie png')), null);
  assert.equal(validCapeSize(64, 32), true);
  assert.equal(validCapeSize(128, 64), true);
  assert.equal(validCapeSize(22, 17), false);
  assert.equal(validCapeSize(64, 48), false);
  assert.equal(validCapeSize(1024, 512), false);
});

test('animowane kosmetyki: klatki 2:1 jedna pod drugą, najwyżej 32', () => {
  assert.equal(capeFrames(64, 32), 1);
  assert.equal(capeFrames(64, 64), 2, 'dwie klatki 64×32');
  assert.equal(capeFrames(128, 64 * 8), 8, 'HD też');
  assert.equal(capeFrames(64, 32 * 32), 32);
  assert.equal(capeFrames(64, 32 * 33), 0, 'za dużo klatek');
  assert.equal(capeFrames(64, 48), 0, 'niepełna klatka');
  assert.equal(capeFrames(22, 17), 0);
  assert.equal(validCapeSize(64, 64 * 4), true, 'animowana tekstura przechodzi');
  assert.equal(CAPE_FRAME_MS, 100);
});

// ===== Odporność klienta Discorda (po recenzji) =====
function fakeDiscord2(file, { onHello } = {}) {
  const st = { conns: 0, acts: [], socks: [] };
  const server = net.createServer(sock => {
    st.conns++; st.socks.push(sock);
    let buf = Buffer.alloc(0);
    sock.on('error', () => {});
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
        const op = buf.readInt32LE(0), len = buf.readInt32LE(4), msg = JSON.parse(buf.subarray(8, 8 + len));
        buf = buf.subarray(8 + len);
        if (op === 0) { if (onHello) onHello(sock); else sock.write(encode(1, { cmd: 'DISPATCH', evt: 'READY', data: {} })); }
        else st.acts.push(msg.args.activity);
      }
    });
  });
  return new Promise(r => server.listen(file, () => r({ server, st })));
}
const tmpPipe = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-')); return { file: path.join(d, 'discord-ipc-0'), other: i => path.join(d, 'none-' + i) }; };
const wait = ms => new Promise(r => setTimeout(r, ms));

test('two quick set() calls open one connection', async () => {
  const t = tmpPipe(), { server, st } = await fakeDiscord2(t.file);
  const p = createPresence({ clientId: '1', pathFor: i => (i === 0 ? t.file : t.other(i)) });
  p.set({ details: 'a' }); p.set({ details: 'b' });
  await wait(300);
  p.stop(); server.close();
  assert.equal(st.conns, 1);
  assert.equal(st.acts.at(-1).details, 'b');
});

test('a socket error after READY does not throw and reconnects', async () => {
  const t = tmpPipe(), { server, st } = await fakeDiscord2(t.file);
  const p = createPresence({ clientId: '1', pathFor: i => (i === 0 ? t.file : t.other(i)), retryMs: 100 });
  p.set({ details: 'a' });
  await wait(200);
  st.socks[0].destroy();               // Discord zamknięty / zerwane połączenie
  await wait(20);
  assert.doesNotThrow(() => p.set({ details: 'b' }));
  await wait(400);
  p.stop(); server.close();
  assert.equal(st.conns, 2, 'połączył się ponownie');
  assert.equal(st.acts.at(-1).details, 'b');
});

test('a malformed frame length closes the socket instead of hanging', async () => {
  const t = tmpPipe();
  const { server, st } = await fakeDiscord2(t.file, { onHello: sock => { const h = Buffer.alloc(8); h.writeInt32LE(1, 0); h.writeInt32LE(-8, 4); sock.write(h); } });
  const p = createPresence({ clientId: '1', pathFor: i => (i === 0 ? t.file : t.other(i)), retryMs: 10000 });
  p.set({ details: 'a' });
  await wait(300);
  p.stop(); server.close();
  assert.equal(st.acts.length, 0);
});

test('off() disconnects and does not reconnect', async () => {
  const t = tmpPipe(), { server, st } = await fakeDiscord2(t.file);
  const p = createPresence({ clientId: '1', pathFor: i => (i === 0 ? t.file : t.other(i)), retryMs: 50 });
  p.set({ details: 'a' });
  await wait(200);
  p.off();
  await wait(300);
  const closed = st.socks.every(s => s.destroyed || s.readyState === 'closed' || !s.readable);
  p.stop(); server.close();
  assert.equal(st.conns, 1, 'bez ponownego łączenia');
  assert.ok(closed, 'połączenie zamknięte');
});

test('cleanErr i errReport: błąd launchera bez danych osobowych, ten sam błąd = ten sam hash (0.47.3)', () => {
  const t = cleanErr('Nie ma C:\\Users\\Jan Kowalski\\AppData\\Roaming\\x.json, /Users/janek/Library/a, /home/ola/.config/b, jan.k@wp.pl, ' +
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop 5e1f2c3d4b5a69788796a5b4c3d2e1f0 5e1f2c3d-4b5a-6978-8796-a5b4c3d2e1f0');
  for (const bad of ['Jan', 'Kowalski', 'janek', 'ola', 'wp.pl', 'eyJ', '5e1f2c3d']) assert.ok(!t.includes(bad), bad + ' w: ' + t);
  assert.equal(cleanErr('at f (file:///C:/Program%20Files/MiB%20Client/resources/app.asar/profile-ui.js:12:3)'), 'at f (profile-ui.js:12:3)');
  assert.equal(cleanErr('/opt/mib-client/resources/app.asar/lib/mibmod.js:5'), 'mibmod.js:5');
  assert.ok(!/Jan/.test(cleanErr('C:\\Users\\Jan\\AppData\\Local\\Programs\\MiB Client\\resources\\app.asar\\ui.js:3')), 'instalacja w folderze użytkownika');
  const a = errReport('ui', 'Cannot read properties of null (reading 12)', 'TypeError\n    at f (file:///x/ui.js:10:5)\n    at g (ui.js:1:1)');
  const b = errReport('ui', 'Cannot read properties of null (reading 13)', 'TypeError\n    at f (file:///y/ui.js:99:1)');
  assert.match(a.hash, /^[0-9a-f]{16}$/);
  assert.equal(a.hash, b.hash, 'inne liczby i linie, ten sam błąd');
  assert.notEqual(a.hash, errReport('promise', a.message, a.stack).hash, 'inny rodzaj');
  assert.equal(a.stack, 'TypeError\n    at f (ui.js:10:5)\n    at g (ui.js:1:1)');
  assert.equal(errReport('zly', 'x'), null);
  assert.equal(errReport('ui', '   '), null);
  assert.equal(errReport('ui', 'x'.repeat(900)).message.length, 500);
});

test('kod wyjścia gry: −1 zamiast 4294967295 i co znaczy', () => {
  assert.equal(exitCode(4294967295), -1);
  assert.equal(exitCode(4294967294), -2);
  assert.equal(exitCode(3221225477), -1073741819);
  assert.equal(exitCode(1), 1);
  assert.equal(exitCode(-1), -1);
  assert.equal(exitCode(null), null);
  assert.equal(exitInfo(4294967295), 'crash');
  assert.equal(exitInfo(-2), 'crash_nosave');
  assert.equal(exitInfo(1), 'error');
  assert.equal(exitInfo(3221225477), 'native', '0xC0000005 — awaria poza Javą');
  assert.equal(exitInfo(-1073740791), 'native', '0xC0000409');
  assert.equal(exitInfo(137), 'killed');
  assert.equal(exitInfo(255), null);
});

test('crashSummary: wyjątek z raportu awarii, winny mod, bez danych osobowych', () => {
  const report = ['---- Minecraft Crash Report ----', '// Daisy, daisy...', '', 'Time: 2026-11-30 12:00:00', 'Description: Rendering screen', '',
    'java.lang.NullPointerException: Cannot invoke "net.minecraft.class_310.method_1551()" because "this.client" is null',
    '\tat net.minecraft.class_437.method_25394(class_437.java:120)', '', 'A detailed walkthrough of the error...', '',
    'Suspected Mods: Zoomify (zoomify)', 'C:\\Users\\Jan Kowalski\\AppData\\Roaming\\.minecraft'].join('\n');
  assert.equal(crashSummary(report, ''), 'NullPointerException: Cannot invoke "net.minecraft.class_310.method_1551()" because "this.client" is null — mod: Zoomify');
  // bez raportu: ostatni wyjątek z logu, ścieżka z nazwą użytkownika wycięta
  const log = '[12:00:01] [Render thread/ERROR]: oops\njava.lang.IllegalStateException: first\nCaused by: java.io.FileNotFoundException: C:\\Users\\Jan Kowalski\\x.json';
  assert.equal(crashSummary('', log), 'FileNotFoundException: ~\\x.json');
  assert.equal(crashSummary('Description: Unexpected error\n', ''), 'Unexpected error');
  assert.equal(crashSummary('', 'zwykły log'), null);
  assert.ok(crashSummary('java.lang.RuntimeException: ' + 'x'.repeat(400), '').length <= 180);
});

test('crashExcerpt: początek i koniec raportu, środek pominięty', () => {
  assert.equal(crashExcerpt('krótki'), 'krótki');
  const long = 'A'.repeat(5000) + 'B'.repeat(10000) + 'C'.repeat(3000);
  const ex = crashExcerpt(long);
  assert.ok(ex.startsWith('A'.repeat(4500)) && ex.endsWith('C'.repeat(2500)) && /pominięto 11000 znaków/.test(ex));
});
