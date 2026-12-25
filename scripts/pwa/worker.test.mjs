// The worker's decisions with stand-ins for the browser. The real thing is in browser-check.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { root } from './copy-source.mjs';
import { buildFiles } from './site.mjs';

const { files } = await buildFiles({ root });
const HOST = 'https://example.org/bias-roulette/';
const style = [...files.keys()].find((file) => /^landing\.[0-9a-f]{10}\.css$/.test(file));

/** Start sw.js. `ask(address, mode)` is a request of a page: the text of the answer, or null when the worker keeps out of it. */
function start({ caches, network }) {
  const listeners = {};
  vm.runInNewContext(files.get('sw.js'), {
    self: { location: new URL('sw.js', HOST), addEventListener: (type, listen) => { listeners[type] = listen; } },
    caches, URL, Response, crypto, setTimeout: (done) => setTimeout(done, 20),
    Request: class { constructor(request, init) { Object.assign(this, request, init); } },
    fetch: async (request) => network(request),
  });
  return async (address, { mode = 'no-cors', method = 'GET' } = {}) => {
    let answer = null;
    listeners.fetch({ request: { url: new URL(address, HOST).href, mode, method }, clientId: 'a', resultingClientId: 'b', waitUntil() {}, respondWith: (promise) => { answer = promise; } });
    return answer && (await answer).text();
  };
}
const holding = (copies) => ({ keys: async () => [], open: async () => ({ match: async (url) => (copies[url] == null ? undefined : new Response(copies[url])) }) });
const broken = { keys: async () => { throw new Error('storage'); }, open: async () => { throw new Error('storage'); } };
const online = () => new Response('from the site');
const down = () => { throw new TypeError('Failed to fetch'); };

test('pages and data come from the site, also when there is a copy', async () => {
  const ask = start({ caches: holding({ [`${HOST}pop/`]: '<html>copy', [`${HOST}pop/data/data.json`]: 'copy' }), network: online });
  assert.equal(await ask('pop/#top100', { mode: 'navigate' }), 'from the site');
  assert.equal(await ask('pop/index.html?x=1', { mode: 'navigate' }), 'from the site');
  assert.equal(await ask('pop/data/data.json'), 'from the site');
});

test('without an answer, or with an error of the server, the copy is shown and marked', async () => {
  const copies = holding({ [`${HOST}pop/`]: '<html lang="en">copy', [`${HOST}pop/data/data.json`]: 'copy' });
  for (const network of [down, () => new Response('', { status: 503 }), () => new Promise(() => {})]) {
    assert.equal(await start({ caches: copies, network })('pop/', { mode: 'navigate' }), '<html data-offline lang="en">copy');
  }
  assert.equal(await start({ caches: copies, network: down })('pop/data/data.json'), 'copy');
});

test('a large picture is kept once shown, a login page in its place is not', async () => {
  const large = [...files.keys()].find((file) => /^landing-art\/[^/]+\.[0-9a-f]{10}\.webp$/.test(file));
  for (const [type, kept] of [['image/webp', [HOST + large]], ['text/html', []]]) {
    const put = [];
    const caches = { keys: async () => [], open: async () => ({ match: async () => undefined, put: async (url) => { put.push(url); } }) };
    const ask = start({ caches, network: () => new Response('body', { headers: { 'Content-Type': type } }) });
    assert.equal(await ask(large), 'body');
    await new Promise(setImmediate);
    assert.deepEqual(put, kept, type);
  }
});

test('damaged storage never stands between a visitor and the site', async () => {
  const ask = start({ caches: broken, network: online });
  assert.equal(await ask('pop/', { mode: 'navigate' }), 'from the site');
  assert.equal(await ask(style), 'from the site');
  assert.equal(await ask('pop/data/data.json'), 'from the site');
  await assert.rejects(start({ caches: broken, network: down })('pop/', { mode: 'navigate' }), /Failed to fetch/);
});

test('other sites, other projects, unknown files and anything but GET are left alone', async () => {
  const ask = start({ caches: broken, network: down });
  for (const address of ['https://www.youtube.com/iframe_api', 'https://i.ytimg.com/vi/kJQP7kiw5Fk/mqdefault.jpg', 'https://example.org/other/', 'build.json', 'sw.js', 'og.png']) {
    assert.equal(await ask(address), null, address);
  }
  assert.equal(await ask('no-such-page', { mode: 'navigate' }), null);
  assert.equal(await ask('pop/', { mode: 'navigate', method: 'POST' }), null);
});
