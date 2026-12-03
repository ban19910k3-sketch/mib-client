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
