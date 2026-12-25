// The offline copy. `npm run build` writes this file to sw.js with the three constants filled in.
//
// The rule that keeps an old version from getting stuck: this worker never decides which version a visitor sees.
//   - A page always comes from the network. The copy is used only when there is no answer within WAIT, or none at all.
//   - A page names its scripts, styles and pictures by content hash, so a new page can only get new files.
//   - Everything else (data) comes from the network too, with the copy behind it.
// A new build therefore shows at the next visit, whatever this worker does. The worker itself is replaced then as well,
// without waiting for other tabs to close: those keep working, because the copy of the build before is kept.
// Requests to other sites (YouTube, its pictures, Wikimedia) are never touched. localStorage is out of reach here.
const BUILD = __BUILD__;
/** What is kept: address -> start of its SHA-256. A page has the address of its folder. */
const COPIES = __COPIES__;
/** Large pictures: kept once shown, and until then replaced by the small one when there is no connection. */
const SMALL = __SMALL__;

const WAIT = 4000;
/** Ask the server whether a file changed. The browser's own ten-minute copy would hide a new build. */
const ASK = { cache: 'no-cache' };
const scope = new URL('./', self.location.href);
// Other projects may live on this host, so only names with this start are ours.
const PREFIX = `bias-roulette ${scope.pathname} `;
const CACHE = PREFIX + BUILD;
const DONE = new URL('copy-complete', scope).href;
const hasHash = (path) => /\.[0-9a-f]{10}\.\w+$/.test(path);
const ourCaches = async () => (await caches.keys()).filter((name) => name.startsWith(PREFIX));

async function sum(body) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** Copy one file, from an earlier copy if it has not changed. Wrong content (a login page, half a deploy) is refused. */
async function keep(cache, path, earlier) {
  const url = new URL(path, scope).href;
  const sources = [
    ...earlier.map((old) => () => old.match(url)),
    () => fetch(url, { cache: hasHash(path) ? 'default' : 'no-cache' }),
    () => fetch(url, { cache: 'reload' }),
  ];
  for (const source of sources) {
    const response = await source();
    if (!response?.ok) continue;
    const body = await response.arrayBuffer();
    if (await sum(body) !== COPIES[path]) continue;
    await cache.put(url, new Response(body, { headers: { 'Content-Type': response.headers.get('Content-Type') ?? '' } }));
    return;
  }
  throw new Error(`Could not copy ${path || 'the home page'}`);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // A copy that was cut short is in this list too, so the next try goes on from there.
    const earlier = await Promise.all((await ourCaches()).map((name) => caches.open(name)));
    const cache = await caches.open(CACHE);
    await Promise.all(Object.keys(COPIES).map((path) => keep(cache, path, earlier)));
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
  if (!(path in COPIES)) return Response.redirect(new URL(`${path}/`, scope).href); // "kpop" instead of "kpop/"
  const copy = await copyOf(path);
  if (!copy) return network;
  if (event.resultingClientId) fromCopy.add(event.resultingClientId);
  // client.js reads this mark and tells the visitor.
  const html = (await copy.text()).replace('<html', '<html data-offline');
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function hashedFile(event, path) {
  const copy = await copyOf(path);
  if (copy) return copy;
  try {
    const response = await fetch(event.request);
    // Only a picture is kept: the login page of a public network also answers with 200.
    if (response.ok && path in SMALL && response.headers.get('Content-Type')?.startsWith('image/')) {
      const kept = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(new URL(path, scope).href, kept)));
    }
    return response;
  } catch (error) {
    const stand = SMALL[path] && await copyOf(SMALL[path]);
    if (stand) return stand;
    throw error;
  }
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
  const path = new URL(request.url).pathname.slice(scope.pathname.length).replace(/(^|\/)index\.html$/, '$1');
  let answer = null;
  if (request.mode === 'navigate') answer = path in COPIES || `${path}/` in COPIES ? page : null;
  else if (hasHash(path)) answer = hashedFile;
  else if (path in COPIES) answer = latest;
  // Whatever goes wrong in here (damaged storage, a browser that differs), the visitor gets the site as if there were no worker.
  if (answer) event.respondWith(answer(event, path).catch(() => fetch(request)));
});
