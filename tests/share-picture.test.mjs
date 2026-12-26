import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia ??= () => ({ matches: true, addEventListener() {} }); // the dial asks for it as soon as it is loaded
const { addressOf } = await import('../src/share-picture.js');

test('the address in a picture is one that a friend can open, or none', () => {
  const of = (href) => addressOf(new URL(href));
  assert.equal(of('https://suramya12.github.io/bias-roulette/pop/?x#cup=1.s.abc'), 'suramya12.github.io/bias-roulette/pop');
  assert.equal(of('https://example.org/index.html'), 'example.org');
  for (const name of ['localhost.example.org', 'my.local.example.com', 'test.example']) assert.equal(of(`https://${name}/pop/`), `${name}/pop`);
  for (const own of ['http://localhost:4173/pop/', 'https://localhost/pop/', 'http://127.0.0.1:8000/', 'https://127.0.0.1/', 'http://[::1]:4173/', 'https://[::1]/', 'https://game.localhost/', 'https://desk.local/', 'https://game.test/', 'https://nas.lan/pop/', 'https://desk/', 'https://192.168.1.20/pop/', 'http://192.168.1.20:4173/pop/', 'file:///C:/game/index.html']) assert.equal(of(own), '', own);
});
