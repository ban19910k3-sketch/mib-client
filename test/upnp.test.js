// Przekierowanie portu w routerze (UPnP IGD, od 1.2.1, lib/upnp.js) — router i sieć podmienione atrapami
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../lib/upnp');

const DESC = `<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceList><device><deviceList><device>
<serviceList><service><serviceType>urn:schemas-upnp-org:service:WANPPPConnection:1</serviceType><controlURL>/ppp</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl/IPConn</controlURL></service></serviceList>
</device></deviceList></device></deviceList></device></root>`;

// atrapa routera: opis, adres zewnętrzny, przekierowania (SOAP); `ip` — adres zewnętrzny, `fail` — kody błędów akcji
function router({ ip = '83.10.20.30', fail = {} } = {}) {
  const maps = [], calls = [];
  const fetch = async (url, o = {}) => {
    if (!o.method) return { ok: true, text: async () => DESC };
    const action = /#(\w+)"/.exec(o.headers.SOAPAction)[1];
    calls.push({ url, action, body: o.body });
    if (fail[action] && (fail[action].lease === undefined || o.body.includes('<NewLeaseDuration>' + fail[action].lease + '<'))) return { ok: false, status: 500, text: async () => '<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>' + fail[action].code + '</errorCode></UPnPError></detail></s:Fault></s:Body></s:Envelope>' };
    if (action === 'GetExternalIPAddress') return { ok: true, text: async () => '<s:Envelope><s:Body><u:GetExternalIPAddressResponse><NewExternalIPAddress>' + ip + '</NewExternalIPAddress></u:GetExternalIPAddressResponse></s:Body></s:Envelope>' };
    if (action === 'AddPortMapping') maps.push(U.tag(o.body, 'NewExternalPort') + '>' + U.tag(o.body, 'NewInternalClient') + ' lease ' + U.tag(o.body, 'NewLeaseDuration'));
    if (action === 'DeletePortMapping') maps.push('usunięte ' + U.tag(o.body, 'NewExternalPort'));
    return { ok: true, text: async () => '<ok/>' };
  };
  return { fetch, maps, calls };
}
const base = { port: 25565, discoverFn: async () => ['http://192.168.1.1:5000/rootDesc.xml'], localFn: async () => '192.168.1.20' };

test('adresy: prywatne, CGNAT, publiczne; odpowiedź SSDP tylko z routera w domu', () => {
  assert.equal(U.isPublic('83.10.20.30'), true);
  for (const ip of ['192.168.1.1', '10.0.0.1', '172.20.1.1', '100.64.3.4', '100.127.0.1', '0.0.0.0', '999.1.1.1', '']) assert.equal(U.isPublic(ip), false, ip);
  assert.equal(U.isCgnat('100.100.1.1'), true);
  assert.equal(U.ssdpLocation('HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.1:5000/rootDesc.xml\r\nST: x\r\n'), 'http://192.168.1.1:5000/rootDesc.xml');
  assert.equal(U.ssdpLocation('HTTP/1.1 200 OK\r\nLocation: http://evil.example.com/x.xml\r\n'), null, 'nie poza siecią domową');
  assert.equal(U.ssdpLocation('HTTP/1.1 200 OK\r\nLocation: file:///etc/passwd\r\n'), null);
  assert.deepEqual(U.services(DESC, 'http://192.168.1.1:5000/rootDesc.xml').map(s => s.url), ['http://192.168.1.1:5000/ctl/IPConn', 'http://192.168.1.1:5000/ppp'], 'najpierw WANIPConnection');
  assert.deepEqual(U.services(DESC.replace('/ctl/IPConn', 'http://8.8.8.8/x'), 'http://192.168.1.1/'), [{ url: 'http://192.168.1.1/ppp', type: 'urn:schemas-upnp-org:service:WANPPPConnection:1' }], 'sterowanie tylko w domu');
  assert.match(U.soapBody('urn:x:1', 'AddPortMapping', { NewPortMappingDescription: 'a<b' }), /<NewPortMappingDescription>a&lt;b<\/NewPortMappingDescription>/);
});

test('otwarcie portu: adres zewnętrzny, przekierowanie na ten komputer, zamknięcie', async () => {
  const R = router();
  const r = await U.openPort({ ...base, fetch: R.fetch });
  assert.equal(r.ok, true);
  assert.equal(r.ip, '83.10.20.30');
  assert.equal(r.lease, 0);
  assert.deepEqual(R.maps, ['25565>192.168.1.20 lease 0']);
  assert.equal(R.calls[0].url, 'http://192.168.1.1:5000/ctl/IPConn');
  await U.closePort(r, R.fetch);
  assert.deepEqual(R.maps.at(-1), 'usunięte 25565');
});

test('router bez stałych przekierowań — na godzinę; CGNAT, zajęty port, brak routera', async () => {
  let R = router({ fail: { AddPortMapping: { code: 725, lease: 0 } } });
  let r = await U.openPort({ ...base, fetch: R.fetch });
  assert.deepEqual([r.ok, r.lease], [true, 3600]);
  await U.renewPort(r, R.fetch);
  assert.deepEqual(R.maps, ['25565>192.168.1.20 lease 3600', '25565>192.168.1.20 lease 3600']);
  R = router({ ip: '100.72.1.9' });
  r = await U.openPort({ ...base, fetch: R.fetch });
  assert.deepEqual([r.ok, r.why], [false, 'cgnat']);
  assert.ok(!R.calls.some(c => c.action === 'AddPortMapping'), 'za CGNAT nic nie przekierowuje');
  R = router({ fail: { AddPortMapping: { code: 718 } } });
  assert.deepEqual(await U.openPort({ ...base, fetch: R.fetch }), { ok: false, why: 'conflict' });
  assert.deepEqual(await U.openPort({ ...base, discoverFn: async () => [], fetch: R.fetch }), { ok: false, why: 'no_router' });
  R = router({ fail: { GetExternalIPAddress: { code: 501 } } });
  assert.deepEqual(await U.openPort({ ...base, fetch: R.fetch }), { ok: false, why: 'error' });
});

test('szukanie routera: M-SEARCH na 239.255.255.250:1900, adresy z odpowiedzi', async () => {
  const { EventEmitter } = require('events'), sent = [];
  let sock;
  const dgram = { createSocket: () => (sock = Object.assign(new EventEmitter(), { bind: (p, cb) => cb(), close() {},
    send: (m, port, host) => { sent.push([String(m).split('\r\n')[0], port, host]); setImmediate(() => sock.emit('message', Buffer.from('HTTP/1.1 200 OK\r\nLOCATION: http://192.168.0.1:1900/igd.xml\r\n'))); } })) };
  const l = await U.discover({ dgram, timeout: 60 });
  assert.deepEqual(l, ['http://192.168.0.1:1900/igd.xml']);
  assert.deepEqual(sent[0], ['M-SEARCH * HTTP/1.1', 1900, '239.255.255.250']);
});
