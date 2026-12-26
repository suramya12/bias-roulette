// The worker's decisions with stand-ins for the browser. The real thing is in browser-check.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { root } from './copy-source.mjs';
import { buildFiles } from './site.mjs';

const { files } = await buildFiles({ root });
const HOST = 'https://example.org/bias-roulette/';
const style = [...files.keys()].find((file) => /^landing\.[0-9a-f]{10}\.css$/.test(file));

/**
 * Start sw.js. `ask(address, mode)` is a request of a page: the text of the answer, or null when the worker keeps out of it.
 * `ask.keep(address)` is the message of a page that wants to be in the copy.
 */
function start({ caches, network }) {
  const listeners = {};
  vm.runInNewContext(files.get('sw.js'), {
    self: { location: new URL('sw.js', HOST), addEventListener: (type, listen) => { listeners[type] = listen; } },
    caches, URL, Response, crypto, setTimeout: (done) => setTimeout(done, 20),
    Request: class { constructor(request, init) { Object.assign(this, request, init); } },
    fetch: async (request) => network(request),
  });
  const ask = async (address, { mode = 'no-cors', method = 'GET' } = {}) => {
    let answer = null;
    listeners.fetch({ request: { url: new URL(address, HOST).href, mode, method }, clientId: 'a', resultingClientId: 'b', waitUntil() {}, respondWith: (promise) => { answer = promise; } });
    return answer && (await answer).text();
  };
  ask.keep = async (address) => {
    let done;
    listeners.message({ source: { url: new URL(address, HOST).href }, waitUntil: (promise) => { done = promise; } });
    await done;
  };
  return ask;
}
/** Working storage: `kept` is what is in it. */
function storage(kept = new Map()) {
  const cache = { match: async (url) => kept.get(url)?.clone(), put: async (url, response) => { kept.set(url, response); } };
  return { kept, keys: async () => [], open: async () => cache };
}
/** The published site. */
const published = (request) => {
  const path = (request.url ?? request).slice(HOST.length).replace(/(^|\/)$/, '$1index.html');
  return files.has(path) ? new Response(files.get(path)) : new Response('', { status: 404 });
};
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

test('a picture is kept once shown, a login page in its place is not', async () => {
  const picture = [...files.keys()].find((file) => /^favicon\.[0-9a-f]{10}\.svg$/.test(file));
  for (const [type, kept] of [['image/svg+xml', [HOST + picture]], ['text/html', []]]) {
    const put = [];
    const caches = { keys: async () => [], open: async () => ({ match: async () => undefined, put: async (url) => { put.push(url); } }) };
    const ask = start({ caches, network: () => new Response('body', { headers: { 'Content-Type': type } }) });
    assert.equal(await ask(picture), 'body');
    await new Promise(setImmediate);
    assert.deepEqual(put, kept, type);
  }
});

test('a page that asks for it is copied with its own data, and no other side is touched', async () => {
  const store = storage(), asked = [];
  const ask = start({ caches: store, network: (request) => { asked.push(request); return published(request); } });
  await ask.keep('pop/#top100');
  const kept = [...store.kept.keys()].map((url) => url.slice(HOST.length));
  assert.ok(kept.includes('pop/data/data.json') && kept.some((file) => /^pop\/src\/app\./.test(file)));
  assert.equal(kept.at(-1), 'pop/', 'the page goes in last, so a copy that was cut short is never shown');
  assert.ok(![...kept, ...asked.map((url) => url.slice(HOST.length))].some((file) => /^(?:kpop|anime|bollywood)\//.test(file)));
  asked.length = 0;
  await ask.keep('pop/');
  assert.deepEqual(asked, [], 'the next visit asks for nothing');
  await ask.keep('build.json');
  assert.deepEqual(asked, []);
});

test('when the site has another build by now, the copy stops at the page and stays out of use', async () => {
  const store = storage(), asked = [];
  const newer = (request) => { asked.push(request); return new Response('<html>of another build'); };
  await start({ caches: store, network: newer }).keep('pop/');
  assert.equal(store.kept.size, 0);
  assert.deepEqual(new Set(asked), new Set([`${HOST}pop/`]));
  // Cut short halfway: files without their page are not a copy.
  await start({ caches: store, network: async (request) => { await new Promise(setImmediate); return /portraits/.test(request) ? down() : published(request); } }).keep('pop/');
  while (!store.kept.size) await new Promise(setImmediate); // the other files are still on their way
  assert.ok(!store.kept.has(`${HOST}pop/`));
});

test('a side that was never visited says so without a connection, and leads to those that were', async () => {
  const store = storage();
  await start({ caches: store, network: published }).keep('pop/');
  const text = await start({ caches: store, network: down })('kpop/', { mode: 'navigate' });
  assert.match(text, /K-pop opens without one after you have visited it once online/);
  assert.deepEqual([...text.matchAll(/<a href="([^"]+)">([^<]+)/g)].map((m) => m.slice(1)), [['/bias-roulette/pop/', 'Pop &amp; Latin']]);
  assert.match(text, /<html lang="en" data-side="kpop">/, 'in the colour of the side that was asked for');
  assert.doesNotMatch(text, /{{|undefined/);
  const none = await start({ caches: storage(), network: down })('', { mode: 'navigate' });
  assert.match(none, /The home page opens without one/);
  assert.doesNotMatch(none, /{{|undefined|Ready now|<li>/, 'nothing is ready yet, and nothing says it is');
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
