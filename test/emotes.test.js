// Etap 7 (1.2.0): emotki ze sklepu widoczne w grze — pozy wspólne z modem (Emotes.java), most z grą (emote-request.json,
// emotes.json), kosmetyki dla menu gry bez emotek (emotki idą osobno, do koła emotek)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const P = require('../lib/profile');
const M = require('../lib/mibmod');

test('emotePose: te same liczby co Emotes.java (Stage7Test)', () => {
  for (const id of [...P.EMOTES_FREE, ...P.EMOTES_SHOP]) assert.ok(Array.isArray(P.emotePose(id, 0.3)) && P.emotePose(id, 0.3).length === 18, id);
  assert.equal(P.emotePose('nope', 0), null);
  const { HEAD, RIGHT_ARM, RIGHT_LEG } = P.EMOTE_PART;
  const s = P.emotePose('salute', 1.0);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} != ${b}`);
  near(s[RIGHT_ARM], -2.39); near(s[RIGHT_ARM + 1], -0.19); near(s[HEAD], -0.1);
  assert.ok(Number.isNaN(s[RIGHT_LEG]), 'salut nie rusza nóg');
  near(P.emotePose('heart', 2.5)[RIGHT_ARM + 1], 0.785);
  near(P.emotePose('shrug', 0.5)[HEAD + 1], 0.17711);
  near(P.emotePose('think', 4)[RIGHT_ARM], -2.8); // pomysł: ręka w górę
  near(P.emotePose('robot', 0.4)[RIGHT_ARM], -1.57); near(P.emotePose('robot', 0.85)[HEAD + 1], -0.6);
  near(P.emotePose('laugh', 1.1)[HEAD], -0.43704 + 0.06 * Math.sin(1.1 * Math.PI * 9));
  near(P.emotePose('take_l', 0.36)[RIGHT_LEG + 2], 0.75); near(P.emotePose('floss', 0.36)[RIGHT_ARM + 2], -0.55);
  for (const id of [...P.EMOTES_FREE, ...P.EMOTES_SHOP]) {
    assert.ok(P.emotePose(id, -1)[RIGHT_ARM] === P.emotePose(id, 0)[RIGHT_ARM], id + ': czas przed startem');
    // bez skoków: między klatkami gry (60 na sekundę) żadna część nie przeskakuje, także przy powtórzeniu ruchu
    if (id !== 'robot') for (let t = 0; t < 15; t += 1 / 60) for (let i = 0; i < 18; i++)
      assert.ok(!(Math.abs(P.emotePose(id, t + 1 / 60)[i] - P.emotePose(id, t)[i]) >= 0.45), `${id} ${t.toFixed(2)} ${i}`);
  }
  // darmowe jak w Stage5LogicTest: machanie ręką w górze, nogi bez zmian
  assert.ok(P.emotePose('wave', 0.5)[RIGHT_ARM] < -2);
  assert.ok(Number.isNaN(P.emotePose('wave', 0)[RIGHT_LEG]));
  assert.equal(P.emoteOf({ id: 'emote_heart' }), 'heart');
  assert.equal(P.emoteOf({ id: 'emote_nope' }), null);
  assert.equal(P.emoteOf({ id: 'cape_x' }), null);
});

test('kosmetyki dla menu gry: emotki osobno (koło emotek), bez kafelków', () => {
  const j = JSON.parse(M.cosmeticsPayload({ loggedIn: true, items: [
    { id: 'cape_a', name: 'Peleryna', type: 'cape', equipped: true, texture: 'data:image/png;base64,AAAA' },
    { id: 'emote_heart', name: 'Serce', type: 'emote', texture: null },
    { id: 'emote_robot', name: 'Robot', type: 'emote', texture: null },
  ] }));
  assert.deepEqual(j.items.map(x => x.id), ['cape_a']);
  assert.deepEqual(j.emotes, ['heart', 'robot']);
  assert.deepEqual(M.SHOP_EMOTES, P.EMOTES_SHOP, 'te same emotki w lib/mibmod.js i lib/profile.js');
  assert.deepEqual(M.FREE_EMOTES, P.EMOTES_FREE);
});

test('most: emotka z gry do bazy i emotki graczy obok do emotes.json', async () => {
  const now = 1_000_000;
  assert.deepEqual(M.readEmote(JSON.stringify({ id: 'heart', len: 4000, at: now - 500 }), now), { id: 'heart', len: 4000 });
  assert.equal(M.readEmote(JSON.stringify({ id: 'heart', len: 4000, at: now - 60000 }), now), null, 'stara prośba');
  assert.equal(M.readEmote(JSON.stringify({ id: 'nope', at: now }), now), null);
  assert.equal(M.readEmote('zły', now), null);
  assert.equal(M.readEmote(JSON.stringify({ id: 'wave', len: 1e9, at: now }), now).len, 15000);
  const out = JSON.parse(M.emotesPayload([{ uuid: '069A79F4-44E9-4726-A5BE-FCA90E38AAF5', name: 'Notch', emote: 'robot', age: 1500, len: 5000 }, { emote: 'zle', age: 1 }, { name: 'x y', emote: 'wave', age: 1 }], now));
  assert.deepEqual(out.emotes[0], { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch', id: 'robot', start: now - 1500, len: 5000 });
  assert.equal(out.emotes.length, 2);
  assert.equal(out.emotes[1].name, null, 'zły nick pominięty');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mib-emote-'));
  const sent = [], asked = [];
  let t = now;
  const b = M.createBridge({ dir, accounts: () => ({ list: [] }), onSwitch: async () => {}, now: () => t,
    players: async () => [{ uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch' }],
    onEmote: async e => { sent.push(e); }, emotes: async req => { asked.push(req); return [{ uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch', emote: 'heart', age: 200, len: 3000 }]; } });
  fs.writeFileSync(path.join(dir, 'players-request.json'), JSON.stringify({ ids: ['069a79f4-44e9-4726-a5be-fca90e38aaf5'], names: ['Notch'] }));
  fs.writeFileSync(path.join(dir, 'emote-request.json'), JSON.stringify({ id: 'wave', len: 5000, at: t }));
  for (let i = 0; i < 3; i++) { await b.pollOnce(); t += 1000; }
  assert.deepEqual(sent, [{ id: 'wave', len: 5000 }], 'emotka zgłoszona raz');
  assert.ok(!fs.existsSync(path.join(dir, 'emote-request.json')));
  assert.ok(asked.length >= 1, 'gracz MiB obok: pytanie o emotki');
  const e = JSON.parse(fs.readFileSync(path.join(dir, 'emotes.json'), 'utf8'));
  assert.equal(e.emotes[0].id, 'heart');
  fs.rmSync(dir, { recursive: true, force: true });
});
