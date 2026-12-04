// Serwer dla znajomych (od 1.2.0, lib/gameserver.js): plik serwera od Mojanga, EULA tylko po zgodzie, tryb online zawsze,
// adresy w sieci domowej, zdarzenia z konsoli
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const G = require('../lib/gameserver');

test('plik serwera z JSON-a wersji Mojanga', () => {
  const sha1 = 'a'.repeat(40);
  assert.deepEqual(G.serverDownload({ downloads: { server: { url: 'https://piston-data.mojang.com/v1/objects/x/server.jar', sha1, size: 5 } } }), { url: 'https://piston-data.mojang.com/v1/objects/x/server.jar', sha1, size: 5 });
  assert.equal(G.serverDownload({ downloads: { server: { url: 'https://zly.example.com/server.jar', sha1 } } }), null, 'tylko serwery Mojanga');
  assert.equal(G.serverDownload({ downloads: {} }), null);
  assert.equal(G.serverDir('/g', '1.21.11'), path.join('/g', 'servers', '1.21.11'));
  assert.equal(G.serverDir('/g', '../x'), null);
});

test('server.properties: tryb online zawsze, ustawienia gracza zostają', () => {
  const t = G.serverProperties('');
  assert.match(t, /^online-mode=true$/m);
  assert.match(t, /^motd=Serwer MiB$/m);
  assert.match(t, /^server-port=25565$/m);
  const t2 = G.serverProperties('motd=Mój serwer\nonline-mode=false\nmax-players=4\ndifficulty=hard\n', { port: 25570 });
  assert.match(t2, /^online-mode=true$/m, 'offline nie przejdzie');
  assert.match(t2, /^motd=Mój serwer$/m);
  assert.match(t2, /^difficulty=hard$/m);
  assert.match(t2, /^server-port=25570$/m);
  assert.match(G.serverProperties('', { motd: 'a\nb\\c' }), /^motd=a b c$/m);
});

test('EULA: true tylko po zgodzie gracza', () => {
  assert.match(G.eulaText(true), /^eula=true$/m);
  assert.match(G.eulaText(false), /^eula=false$/m);
  assert.match(G.eulaText('tak'), /^eula=false$/m);
  assert.match(G.eulaText(true), /aka\.ms\/MinecraftEULA/);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-eula-'));
  assert.equal(G.eulaAccepted(d), false);
  fs.writeFileSync(path.join(d, 'eula.txt'), G.eulaText(true));
  assert.equal(G.eulaAccepted(d), true);
  fs.rmSync(d, { recursive: true, force: true });
});

test('adresy w sieci domowej, zdarzenia konsoli, polecenia i pamięć', () => {
  assert.deepEqual(G.lanAddresses({ lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], eth0: [{ family: 'IPv4', address: '192.168.1.20', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    tun: [{ family: 4, address: '10.0.0.5', internal: false }], pub: [{ family: 'IPv4', address: '8.8.8.8', internal: false }] }), ['192.168.1.20', '10.0.0.5']);
  assert.deepEqual(G.parseLog('[12:00:01] [Server thread/INFO]: Done (3.512s)! For help, type "help"'), { type: 'ready' });
  assert.deepEqual(G.parseLog('[12:00:05] [Server thread/INFO]: Kolega joined the game'), { type: 'join', name: 'Kolega' });
  assert.deepEqual(G.parseLog('[12:01:05] [Server thread/INFO]: Kolega left the game'), { type: 'leave', name: 'Kolega' });
  assert.deepEqual(G.parseLog('[12:02:00] [Server thread/INFO]: Stopping the server'), { type: 'stop' });
  assert.deepEqual(G.parseLog('[12:00:00] [Server thread/WARN]: **** FAILED TO BIND TO PORT!'), { type: 'port' });
  assert.equal(G.parseLog('<Kolega> Done (1s)!'), null, 'wiadomość gracza to nie zdarzenie');
  assert.equal(G.cleanCommand('/op Kolega'), 'op Kolega');
  assert.equal(G.cleanCommand('say a\nstop'), 'say astop');
  assert.equal(G.cleanCommand(''), null);
  assert.deepEqual(G.javaArgs(4096), ['-Xms1024M', '-Xmx4096M', '-jar', 'server.jar', 'nogui']);
  assert.deepEqual(G.javaArgs(100).slice(0, 2), ['-Xms512M', '-Xmx512M']);
});

test('pobranie serwera: suma SHA-1, drugi raz bez pobierania', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-srv-')), body = Buffer.from('serwer'), sha1 = crypto.createHash('sha1').update(body).digest('hex');
  let n = 0;
  const fetch = async () => { n++; return { ok: true, arrayBuffer: async () => body }; };
  const f = await G.ensureServerJar({ dir: d, dl: { url: 'https://piston-data.mojang.com/x', sha1 }, fetch });
  assert.equal(fs.readFileSync(f, 'utf8'), 'serwer');
  await G.ensureServerJar({ dir: d, dl: { url: 'https://piston-data.mojang.com/x', sha1 }, fetch });
  assert.equal(n, 1, 'plik z dobrą sumą zostaje');
  await assert.rejects(G.ensureServerJar({ dir: d, dl: { url: 'https://piston-data.mojang.com/x', sha1: 'b'.repeat(40) }, fetch }), /suma/);
  fs.rmSync(d, { recursive: true, force: true });
});

test('uruchamianie: bez EULA nie rusza, konsola, gracze, polecenia, stop', () => {
  const { EventEmitter } = require('events');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-run-')), spawned = [], states = [];
  let proc;
  const spawn = (cmd, args, o) => { proc = new EventEmitter(); proc.stdout = new EventEmitter(); proc.stderr = new EventEmitter(); proc.written = []; proc.stdin = { write: t => proc.written.push(t) }; proc.kill = () => proc.emit('exit', 1); spawned.push({ cmd, args, cwd: o.cwd }); return proc; };
  const r = G.createRunner({ spawn, onState: s => states.push(s.state) });
  assert.throws(() => r.start({ java: 'java', dir: d, version: '1.21.11', ram: 2048 }), /eula/);
  fs.writeFileSync(path.join(d, 'eula.txt'), G.eulaText(true));
  r.start({ java: '/j/java', dir: d, version: '1.21.11', ram: 2048 });
  assert.deepEqual(spawned[0], { cmd: '/j/java', args: G.javaArgs(2048), cwd: d });
  assert.throws(() => r.start({ java: 'java', dir: d, version: '1.21.11' }), /server_running/);
  proc.stdout.emit('data', Buffer.from('[1] [Server thread/INFO]: Done (2.1s)! For help\n[2] [Server thread/INFO]: Ala joined the game\n'));
  assert.equal(r.status().state, 'on');
  assert.deepEqual(r.status().players, ['Ala']);
  assert.ok(r.command('/say Cześć'));
  assert.deepEqual(proc.written, ['say Cześć\n']);
  proc.stdout.emit('data', Buffer.from('[3] [Server thread/INFO]: Ala left the game\n'));
  assert.deepEqual(r.status().players, []);
  assert.ok(r.stop());
  assert.equal(proc.written.at(-1), 'stop\n');
  proc.emit('exit', 0);
  assert.equal(r.status().state, 'off');
  assert.equal(r.running, false);
  assert.ok(r.status().lines.length >= 3);
  assert.deepEqual([...new Set(states)].slice(0, 2), ['starting', 'on']);
  fs.rmSync(d, { recursive: true, force: true });
});

// ===== Od 1.2.1: przez internet (e4mc albo port w routerze) i ogłoszenie w sieci domowej =====
test('internet: e4mc od 1.17, starsze przez router; adres e4mc i błąd z konsoli', () => {
  assert.deepEqual(['1.8.9', '1.12.2', '1.16.5', '1.17', '1.17.1', '1.21.11', '26.3'].map(G.netKind), ['upnp', 'upnp', 'upnp', 'e4mc', 'e4mc', 'e4mc', 'e4mc']);
  // linie jak z prawdziwego serwera Fabric z e4mc 6.2.3
  assert.deepEqual(G.parseLog('[21:02:12] [e4mc_minecraft-init/INFO]: Domain assigned: Brave-Fox.EU.e4mc.link'), { type: 'domain', domain: 'brave-fox.eu.e4mc.link' });
  assert.deepEqual(G.parseLog('[21:02:20] [Netty Epoll IO #1/ERROR]: error in e4mc'), { type: 'e4mc_error' });
  assert.equal(G.parseLog('[21:03:00] [Server thread/INFO]: <Kolega> Domain assigned: zly.e4mc.link'), null, 'gracz na czacie nie podmieni adresu');
  assert.equal(G.parseLog('[1] [x/INFO]: Domain assigned: zly.example.com'), null, 'tylko domeny e4mc');
  assert.equal(G.parseLog('[1] [x/INFO]: Domain assigned: a.e4mc.link.zly.com'), null);
  assert.deepEqual(G.javaArgs(2048, 'fabric-server.jar').slice(2), ['-jar', 'fabric-server.jar', 'nogui']);
  assert.equal(G.javaArgs(2048, '../x.jar')[3], 'server.jar', 'tylko nazwa pliku w folderze serwera');
  assert.equal(G.lanMessage('Serwer MiB 1.8.9', 25565), '[MOTD]Serwer MiB 1.8.9[/MOTD][AD]25565[/AD]');
  assert.equal(G.lanMessage('a[/MOTD]b', 25599), '[MOTD]a/MOTDb[/MOTD][AD]25599[/AD]', 'MOTD bez nawiasów');
  assert.equal(G.pickStable([{ version: '0.21.0-beta', stable: false }, { version: '0.20.1', stable: true }]), '0.20.1');
  assert.equal(G.pickStable([{ version: '../x', stable: true }]), null);
});

test('ogłoszenie w „Grach w sieci lokalnej”: UDP 224.0.2.60:4445 co chwilę, stop zamyka', async () => {
  const sent = [], { EventEmitter } = require('events');
  let closed = false;
  const dgram = { createSocket: () => Object.assign(new EventEmitter(), { bind: (p, cb) => cb(), setMulticastTTL() {}, send: (m, port, host) => sent.push([String(m), port, host]), close: () => { closed = true; } }) };
  const stop = G.lanAnnouncer({ motd: 'Serwer MiB 1.21.11', port: 25565, dgram, every: 20 });
  await new Promise(r => setTimeout(r, 70));
  stop();
  assert.ok(sent.length >= 2, 'wysyła co chwilę');
  assert.deepEqual(sent[0], ['[MOTD]Serwer MiB 1.21.11[/MOTD][AD]25565[/AD]', 4445, '224.0.2.60']);
  assert.ok(closed);
  const n = sent.length;
  await new Promise(r => setTimeout(r, 50));
  assert.equal(sent.length, n, 'po stop już nic');
});

test('serwer Fabric dla e4mc: launcher z meta.fabricmc.net, plik Mojanga podany Fabricowi, bez sieci wcześniejszy', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-fab-'));
  fs.writeFileSync(path.join(d, 'server.jar'), 'serwer-mojanga');
  const urls = [];
  const fetch = async u => { urls.push(u);
    if (u.endsWith('/loader/1.21.11')) return { json: async () => [{ loader: { version: '0.21.0-beta.1', stable: false } }, { loader: { version: '0.20.1', stable: true } }] };
    if (u.endsWith('/versions/installer')) return { json: async () => [{ version: '1.1.2', stable: true }] };
    if (u.endsWith('/server/jar')) return { ok: true, arrayBuffer: async () => Buffer.from('fabric-launcher') };
    throw new Error('nieznany adres ' + u); };
  assert.equal(await G.fabricServerJar({ dir: d, version: '1.21.11', fetch }), 'fabric-server.jar');
  assert.equal(urls.at(-1), 'https://meta.fabricmc.net/v2/versions/loader/1.21.11/0.20.1/1.1.2/server/jar');
  assert.equal(fs.readFileSync(path.join(d, 'fabric-server.jar'), 'utf8'), 'fabric-launcher');
  assert.equal(fs.readFileSync(path.join(d, '.fabric', 'server', '1.21.11-server.jar'), 'utf8'), 'serwer-mojanga', 'Fabric nie pobiera serwera drugi raz');
  const n = urls.length;
  await G.fabricServerJar({ dir: d, version: '1.21.11', fetch });
  assert.equal(urls.length, n + 2, 'ten sam loader — launcher nie jest pobierany drugi raz');
  assert.equal(await G.fabricServerJar({ dir: d, version: '1.21.11', fetch: async () => { throw new Error('offline'); } }), 'fabric-server.jar', 'bez sieci — wcześniej pobrany');
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-fab-'));
  await assert.rejects(G.fabricServerJar({ dir: d2, version: '1.21.11', fetch: async () => { throw new Error('offline'); } }), /offline/);
  fs.rmSync(d, { recursive: true, force: true }); fs.rmSync(d2, { recursive: true, force: true });
});

test('uruchamianie przez internet: plik Fabric, adres e4mc w stanie, zdarzenia dla launchera, update tylko gdy działa', () => {
  const { EventEmitter } = require('events');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-run-')), events = [];
  fs.writeFileSync(path.join(d, 'eula.txt'), G.eulaText(true));
  let proc, args;
  const spawn = (cmd, a) => { args = a; proc = new EventEmitter(); proc.stdout = new EventEmitter(); proc.stderr = new EventEmitter(); proc.stdin = { write() {} }; return proc; };
  const r = G.createRunner({ spawn, onEvent: ev => events.push(ev.type) });
  r.start({ java: 'java', dir: d, version: '1.21.11', ram: 2048, jar: 'fabric-server.jar', net: 'e4mc' });
  assert.equal(args[3], 'fabric-server.jar');
  assert.deepEqual([r.status().net, r.status().netState, r.status().publicAddr], ['e4mc', 'wait', null]);
  proc.stdout.emit('data', Buffer.from('[1] [Server thread/INFO]: Done (2.1s)! For help\n[2] [e4mc_minecraft-init/INFO]: Domain assigned: kot.eu.e4mc.link\n'));
  assert.deepEqual([r.status().netState, r.status().publicAddr], ['ok', 'kot.eu.e4mc.link']);
  r.update({ netWhy: 'x' });
  assert.equal(r.status().netWhy, 'x');
  proc.emit('exit', 0);
  assert.deepEqual(events, ['ready', 'domain', 'exit']);
  assert.deepEqual([r.status().net, r.status().publicAddr], [null, null], 'po zamknięciu adres znika');
  r.update({ publicAddr: 'z' });
  assert.equal(r.status().publicAddr, null, 'update bez działającego serwera nic nie zmienia');
  // tylko dom: bez sieci
  r.start({ java: 'java', dir: d, version: '1.8.9', ram: 1024 });
  assert.deepEqual([r.status().net, r.status().netState, args[3]], [null, null, 'server.jar']);
  fs.rmSync(d, { recursive: true, force: true });
});
