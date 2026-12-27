// The offline copy. `npm run build` writes this file to sw.js with the four constants filled in.
//
// It holds the pages this visitor opened, each with everything it needs. A page is copied when it asks for it
// (client.js), after it has loaded: nearly all of it is in the browser by then, so a visit costs no second download.
// The songs of a side are large and come after the first video. The page says when they are there, and then they are copied
// too. Before that, a side opens without a connection and shows its artists and its Top 100, but Spin has no songs to pick.
//
// The rule that keeps an old version from getting stuck: this worker never decides which version a visitor sees.
//   - A page always comes from the network. The copy is used only when there is no answer within WAIT, or none at all.
//   - A page names its scripts, styles and pictures by content hash, so a new page can only get new files.
//   - Everything else (data) comes from the network too, with the copy behind it.
// A new build therefore shows at the next visit, whatever this worker does. The worker itself is replaced then as well,
// without waiting for other tabs to close: those keep working, because the copy of the build before is kept.
// Requests to other sites (YouTube, its pictures, Wikimedia) are never touched. localStorage is out of reach here.
const BUILD = __BUILD__;
/** What may be kept: address -> start of its SHA-256. A page has the address of its folder. */
const COPIES = __COPIES__;
/** The pages: address -> its name, the files it needs, pictures that are kept if this browser has seen them, and what comes later. */
const PAGES = __PAGES__;
/** The page for no connection and no copy (plain.html), with its words still open. */
const OFFLINE = __OFFLINE__;

const WAIT = 4000;
/** Ask the server whether a file changed. The browser's own ten-minute copy would hide a new build. */
const ASK = { cache: 'no-cache' };
const scope = new URL('./', self.location.href);
// Other projects may live on this host, so only names with this start are ours.
const PREFIX = `bias-roulette ${scope.pathname} `;
const CACHE = PREFIX + BUILD;
const DONE = new URL('copy-complete', scope).href;
const pathOf = (url) => new URL(url).pathname.slice(scope.pathname.length).replace(/(^|\/)index\.html$/, '$1');
const isPicture = (path) => /\.(?:svg|png|webp)$/.test(path);
const hasHash = (path) => /\.[0-9a-f]{10}\.\w+$/.test(path);
const ourCaches = async () => (await caches.keys()).filter((name) => name.startsWith(PREFIX));

async function sum(body) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** Get one file, from an earlier copy if it has not changed. Wrong content (a login page, half a deploy) is refused. */
async function get(path, earlier, seen = false) {
  const url = new URL(path, scope).href;
  const sources = [
    ...earlier.map((old) => () => old.match(url)),
    ...(seen ? [() => fetch(url, { cache: 'only-if-cached', mode: 'same-origin' })] : [
      () => fetch(url, { cache: hasHash(path) ? 'default' : 'no-cache' }),
      () => fetch(url, { cache: 'reload' }),
    ]),
  ];
  for (const source of sources) {
    const response = await source();
    if (!response?.ok) continue;
    const body = await response.arrayBuffer();
    if (await sum(body) === COPIES[path]) return new Response(body, { headers: { 'Content-Type': response.headers.get('Content-Type') ?? '' } });
  }
  throw new Error(`Could not copy ${path || 'the home page'}`);
}

/** Copy a page and what it needs. The page itself goes in last: a page that is in the copy is there as a whole. */
async function copyPage(cache, address, earlier) {
  if (await has(cache, address)) return;
  const page = await get(address, earlier); // first: when the site has another build by now, nothing else is asked for
  const keep = async (path, seen) => {
    if (!await has(cache, path)) await cache.put(new URL(path, scope).href, await get(path, earlier, seen));
  };
  await Promise.all(PAGES[address].files.map((path) => keep(path)));
  await Promise.all(PAGES[address].seen.map((path) => keep(path, true).catch(() => {})));
  await cache.put(new URL(address, scope).href, page);
}
/** This is in the copy when every song of the side is. */
const restOf = (address) => `${address}rest`;
/** Copy the songs and photos of a side. free: only what is here already, because the visitor saves data. */
async function copyRest(cache, address, earlier, free = false) {
  if (!PAGES[address].later.length || await has(cache, restOf(address))) return;
  for (const path of PAGES[address].later) {
    if (await has(cache, path)) continue;
    if (free && !(await Promise.all(earlier.map((old) => has(old, path)))).includes(true)) return;
    await cache.put(new URL(path, scope).href, await get(path, earlier));
  }
  await cache.put(new URL(restOf(address), scope).href, new Response(BUILD));
}
const has = async (cache, path) => !!await cache.match(new URL(path, scope).href);
const openAll = async () => Promise.all((await ourCaches()).map((name) => caches.open(name)));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // What this visitor has of the build before, they get of this one. A copy that was cut short goes on from there.
    const earlier = await openAll(), cache = await caches.open(CACHE);
    await Promise.all(Object.keys(PAGES).map(async (address) => {
      const kept = await Promise.all(earlier.map((old) => has(old, address)));
      if (kept.includes(true)) await copyPage(cache, address, earlier);
      const rest = await Promise.all(earlier.map((old) => has(old, restOf(address))));
      if (rest.includes(true)) await copyRest(cache, address, earlier, !!self.navigator?.connection?.saveData);
    }));
    await cache.put(DONE, new Response(BUILD));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const complete = [];
    for (const name of await ourCaches()) {
      if (name !== CACHE && await (await caches.open(name)).match(DONE)) complete.push(name);
    }
    const before = complete.at(-1); // for tabs that still show the build before this one
    for (const name of await ourCaches()) if (name !== CACHE && name !== before) await caches.delete(name);
    await self.clients.claim();
  })());
});

const copying = new Map(); // two tabs may ask for the same page
self.addEventListener('message', (event) => {
  const address = pathOf(event.source.url), rest = event.data === 'keep the rest', key = rest ? restOf(address) : address;
  if (!(address in PAGES)) return;
  event.waitUntil(self.clients.claim().catch(() => {})); // a page that was just opening when this worker began was missed then
  if (!copying.has(key)) {
    copying.set(key, (async () => (rest ? copyRest : copyPage)(await caches.open(CACHE), address, await openAll()))()
      .catch(() => {}) // the next visit tries again
      .finally(() => copying.delete(key)));
  }
  event.waitUntil(copying.get(key));
});

/** A file from this build's copy, or for a hashed name from any copy: the name says what is in it. */
async function copyOf(path) {
  for (const name of hasHash(path) ? [CACHE, ...await ourCaches()] : [CACHE]) {
    const found = await (await caches.open(name)).match(new URL(path, scope).href);
    if (found) return found;
  }
  return null;
}

/** Pages that were opened from the copy. Their data comes from the copy too, so that both are of one build. */
const fromCopy = new Set();

async function page(event, path) {
  const network = fetch(new Request(event.request, ASK));
  const answer = await Promise.race([
    network.catch(() => null),
    new Promise((resolve) => { setTimeout(resolve, WAIT, null); }),
  ]);
  if (answer && answer.status < 500) return answer;
  if (!(path in PAGES)) return Response.redirect(new URL(`${path}/`, scope).href); // "kpop" instead of "kpop/"
  const copy = await copyOf(path);
  if (!copy) return network.catch(() => notHere(path));
  if (event.resultingClientId) fromCopy.add(event.resultingClientId);
  // client.js reads this mark and tells the visitor.
  const html = (await copy.text()).replace('<html', '<html data-offline');
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/**
 * Instead of the browser's error page: which sides do open without a connection. It loads the page that was asked for
 * once the connection has held for a second: a shorter one would only cancel a link that was just followed.
 */
async function notHere(path) {
  const cache = await caches.open(CACHE), ready = [];
  for (const address of Object.keys(PAGES)) if (await has(cache, address)) ready.push(address);
  const name = (address) => PAGES[address].name.replace(/&/g, '&amp;');
  const link = (address) => `<li><a href="${new URL(address, scope).pathname}">${address ? name(address) : 'Home'}</a></li>`;
  const parts = {
    side: path && ` data-side="${path.slice(0, -1)}"`,
    text: `<p>${path ? name(path) : 'The home page'} opens without one after you have visited it once online.</p><button type="button">Try again</button>`,
    rows: ready.length ? `<li><small>Ready now</small></li>${ready.map(link).join('')}` : '',
  };
  const html = OFFLINE.replace(/{{(\w+)}}/g, (whole, part) => parts[part]);
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function hashedFile(event, path) {
  const copy = await copyOf(path);
  if (copy) return copy;
  const response = await fetch(event.request);
  // Only a picture is kept: the login page of a public network also answers with 200.
  if (response.ok && isPicture(path) && response.headers.get('Content-Type')?.startsWith('image/')) {
    const kept = response.clone();
    event.waitUntil(caches.open(CACHE).then((cache) => cache.put(new URL(path, scope).href, kept)));
  }
  return response;
}

async function latest(event, path) {
  if (fromCopy.has(event.clientId)) return await copyOf(path) ?? fetch(event.request);
  let answer, problem;
  try { answer = await fetch(new Request(event.request, ASK)); } catch (error) { problem = error; }
  if (answer && answer.status < 500) return answer;
  const copy = await copyOf(path);
  if (copy) return copy;
  if (answer) return answer;
  throw problem;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope.href)) return;
  const path = pathOf(request.url);
  let answer = null;
  if (request.mode === 'navigate') answer = path in PAGES || `${path}/` in PAGES ? page : null;
  else if (hasHash(path)) answer = hashedFile;
  else if (path in COPIES) answer = latest;
  // Whatever goes wrong in here (damaged storage, a browser that differs), the visitor gets the site as if there were no worker.
  if (answer) event.respondWith(answer(event, path).catch(() => fetch(request)));
});
