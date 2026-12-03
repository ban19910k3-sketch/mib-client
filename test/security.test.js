// Bezpieczeństwo (1.2.0): hasła i tokeny w czacie, tryb streamera w powiadomieniach
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/profile');

test('secretLike: tokeny i hasła, zwykłe wiadomości przechodzą', () => {
  assert.equal(P.secretLike(['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'dozjgNryP4J3jVmN' + 'Hl0w5N_XgL0n3I9PlFUP0THsR8U'].join('.')), 'token');
  assert.equal(P.secretLike('masz: M.C507_BAY.0.U.-CsAbcdefghijklmnopqrstuvwxyz123'), 'token');
  assert.equal(P.secretLike('EwBQA8l6BAAUbDba3x2OMJElkF7gJ4z/VbCPEz0AAZ2hKwE3hp4z0w1uBo9LXaCLIBmhXdPRjEq5H7a6Q7EmtvjLqZ'), 'token');
  // przykładowe tokeny składane z kawałków: skaner sekretów GitHuba nie przepuściłby całych (to nie są prawdziwe tokeny)
  const fakeDiscord = ['MTA4NzY1NDMyMTA5ODc2NTQz', 'Gab' + 'cDe', 'abcdefghij' + 'klmnopqrstuvwxyz01234567'].join('.');
  assert.equal(P.secretLike(fakeDiscord), 'token');
  assert.equal(P.secretLike('kod: aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7dE'), 'token');
  assert.equal(P.secretLike('moje hasło: Kotek123'), 'password');
  assert.equal(P.secretLike('haslo do konta - tajne12'), 'password');
  assert.equal(P.secretLike('password=qwerty1'), 'password');
  for (const ok of ['hej, wchodzisz na serwer?', 'mc.hypixel.net', 'zapomniałem hasła, co robić?', 'https://modrinth.com/mod/sodium', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'MIB-000123'])
    assert.equal(P.secretLike(ok), null, ok);
});

test('streamerNotice: bez treści wiadomości i adresu serwera', () => {
  assert.equal(P.streamerNotice({ type: 'message', nick: 'Kuba', text: 'mój adres to…' }, 'pl').text, '(ukryte — tryb streamera)');
  assert.equal(P.streamerNotice({ type: 'party_msg', nick: 'Ola', text: 'x' }, 'en').text, '(hidden — streamer mode)');
  assert.equal(P.streamerNotice({ type: 'started', nick: 'Kuba', server: 'mc.prywatny.pl', version: '1.8.9' }, 'pl').server, null);
  const inv = P.friendNotice(P.streamerNotice({ type: 'invite', nick: 'Kuba', server: 'mc.prywatny.pl', version: '1.8.9' }, 'pl'), 'pl');
  assert.ok(!inv.body.includes('mc.prywatny.pl') && inv.body.includes('serwer (ukryty)'));
  const st = P.friendNotice(P.streamerNotice({ type: 'started', nick: 'Kuba', server: 'mc.prywatny.pl', version: '1.8.9' }, 'pl'), 'pl');
  assert.equal(st.body, 'Kuba gra teraz w Minecraft 1.8.9.');
  assert.deepEqual(P.streamerNotice({ type: 'gift', nick: 'MiB', text: 'Peleryna' }, 'pl'), { type: 'gift', nick: 'MiB', text: 'Peleryna' });
});
