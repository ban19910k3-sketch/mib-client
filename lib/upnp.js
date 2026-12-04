// Otwarcie portu serwera dla znajomych w routerze (UPnP IGD, od 1.2.1) — dla wersji gry bez e4mc (1.8.9–1.16.5) albo gdy
// sieć blokuje e4mc. SSDP (UDP 239.255.255.250:1900) → opis routera (XML) → usługa WANIPConnection/WANPPPConnection →
// SOAP: GetExternalIPAddress, AddPortMapping, DeletePortMapping. Tylko router z sieci domowej (adres prywatny, http).
// Za CGNAT (adres zewnętrzny routera też prywatny, np. 100.64.x.x u operatorów komórkowych) przekierowanie nic nie da —
// wtedy { ok: false, why: 'cgnat' }. Bez Electrona — testy w test/upnp.test.js (sieć i router podmieniane).
const SSDP_ADDR = '239.255.255.250', SSDP_PORT = 1900;
const ST = ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2',
  'urn:schemas-upnp-org:service:WANIPConnection:1', 'urn:schemas-upnp-org:service:WANPPPConnection:1'];
const SERVICE_RE = /^urn:schemas-upnp-org:service:(WANIPConnection:[12]|WANPPPConnection:1)$/;
const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

const isPrivate = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(String(ip));
const isCgnat = ip => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(String(ip));
const isPublic = ip => IP_RE.test(String(ip)) && String(ip).split('.').every(n => +n <= 255) && !isPrivate(ip) && !isCgnat(ip) && !/^(0|22[4-9]|2[3-5]\d)\./.test(ip);

// Odpowiedź SSDP → adres opisu routera (tylko http na adres w sieci domowej) albo null
function ssdpLocation(msg) {
  const m = /^location:\s*(\S+)/im.exec(String(msg || ''));
  if (!m) return null;
  let u; try { u = new URL(m[1]); } catch { return null; }
  return u.protocol === 'http:' && isPrivate(u.hostname) ? u.href : null;
}

// Routery w sieci (adresy opisów), czekanie `timeout` ms
function discover({ dgram = require('dgram'), timeout = 2500 } = {}) {
  return new Promise(resolve => {
    const found = [];
    let sock, end = false;
    const done = () => { if (end) return; end = true; try { sock.close(); } catch {} resolve(found); };
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { resolve(found); return; }
    sock.on('message', m => { const l = ssdpLocation(m); if (l && !found.includes(l)) found.push(l); });
    sock.on('error', done);
    sock.bind(0, () => {
      for (const st of ST) {
        const msg = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: ' + SSDP_ADDR + ':' + SSDP_PORT + '\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ' + st + '\r\n\r\n');
        try { sock.send(msg, SSDP_PORT, SSDP_ADDR, () => {}); } catch {}
      }
    });
    setTimeout(done, timeout);
  });
}

const tag = (xml, n) => (new RegExp('<(?:[\\w-]+:)?' + n + '>\\s*([^<]*?)\\s*</(?:[\\w-]+:)?' + n + '>', 'i').exec(String(xml || '')) || [])[1] ?? null;
// Usługi przekierowań z opisu routera: [{url, type}] — najpierw WANIPConnection, potem WANPPPConnection
function services(xml, location) {
  const base = tag(xml, 'URLBase') || location, out = [];
  const re = /<service>([\s\S]*?)<\/service>/gi;
  let m;
  while ((m = re.exec(String(xml || '')))) {
    const type = tag(m[1], 'serviceType'), ctrl = tag(m[1], 'controlURL');
    if (!type || !ctrl || !SERVICE_RE.test(type)) continue;
    let u; try { u = new URL(ctrl, base); } catch { continue; }
    if (u.protocol === 'http:' && isPrivate(u.hostname)) out.push({ url: u.href, type });
  }
  return out.sort((a, b) => /PPP/.test(a.type) - /PPP/.test(b.type));
}

const xmlEsc = s => String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
const soapBody = (type, action, args = {}) => '<?xml version="1.0"?>\n<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
  + '<u:' + action + ' xmlns:u="' + type + '">' + Object.entries(args).map(([k, v]) => '<' + k + '>' + xmlEsc(v) + '</' + k + '>').join('') + '</u:' + action + '></s:Body></s:Envelope>';

async function timed(fetch, url, opts = {}, ms = 4000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ac.signal }); } finally { clearTimeout(t); }
}
// Zapytanie SOAP do routera; błąd UPnP ma code (np. 718 — port zajęty przez inne urządzenie, 725 — tylko stałe przekierowania)
async function soap(fetch, svc, action, args) {
  const r = await timed(fetch, svc.url, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: '"' + svc.type + '#' + action + '"' }, body: soapBody(svc.type, action, args) });
  const text = await r.text();
  if (!r.ok) { const code = tag(text, 'errorCode'); throw Object.assign(new Error('UPnP ' + action + ': ' + r.status + (code ? ' (' + code + ')' : '')), { code: code ? +code : r.status }); }
  return text;
}

// Adres tego komputera w sieci, którą widzi router (połączenie UDP niczego nie wysyła)
function localAddressFor(host, dgram = require('dgram')) {
  return new Promise(resolve => {
    let s;
    try { s = dgram.createSocket('udp4'); } catch { resolve(null); return; }
    s.on('error', () => { try { s.close(); } catch {} resolve(null); });
    s.connect(9, host, () => { let a = null; try { a = s.address().address; } catch {} try { s.close(); } catch {} resolve(a); });
  });
}

const mapArgs = (port, me, lease, desc) => ({ NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP', NewInternalPort: port, NewInternalClient: me, NewEnabled: 1, NewPortMappingDescription: desc, NewLeaseDuration: lease });
// Przekierowanie portu TCP na ten komputer: {ok, ip, svc, me, lease} albo {ok: false, why: no_router|cgnat|conflict|error}.
// Najpierw na stałe (lease 0, do DeletePortMapping), a gdy router tego nie przyjmie — na godzinę (trzeba odnawiać: lease).
async function openPort({ port, fetch, dgram, desc = 'MiB Client', discoverFn = discover, localFn = localAddressFor, log = () => {} }) {
  const locs = await discoverFn({ dgram });
  if (!locs.length) return { ok: false, why: 'no_router' };
  let why = 'no_router';
  for (const loc of locs) {
    let xml;
    try { xml = await (await timed(fetch, loc)).text(); } catch { continue; }
    for (const svc of services(xml, loc)) {
      try {
        const ip = tag(await soap(fetch, svc, 'GetExternalIPAddress'), 'NewExternalIPAddress');
        if (!isPublic(ip)) { log('UPnP: router ma adres ' + ip + ' (bez publicznego adresu IP)'); why = 'cgnat'; continue; }
        const me = await localFn(new URL(svc.url).hostname, dgram);
        if (!me) continue;
        let lease = 0;
        try { await soap(fetch, svc, 'AddPortMapping', mapArgs(port, me, 0, desc)); }
        catch (e) { if (e.code === 718) { why = 'conflict'; continue; } lease = 3600; await soap(fetch, svc, 'AddPortMapping', mapArgs(port, me, lease, desc)); }
        return { ok: true, ip, svc, me, lease, port, desc };
      } catch (e) { log(String(e.message || e)); if (why === 'no_router') why = 'error'; }
    }
  }
  return { ok: false, why };
}
// Odnowienie przekierowania na czas (lease > 0) i jego usunięcie
const renewPort = (m, fetch) => soap(fetch, m.svc, 'AddPortMapping', mapArgs(m.port, m.me, m.lease, m.desc));
const closePort = (m, fetch) => soap(fetch, m.svc, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: m.port, NewProtocol: 'TCP' });

module.exports = { isPrivate, isCgnat, isPublic, ssdpLocation, discover, services, soapBody, soap, tag, localAddressFor, openPort, renewPort, closePort };
