// The offline copy in a real browser:  node scripts/pwa/browser-check.mjs [part of a name]
// Every check has its own site address and its own visitor, so they run side by side, four at a time.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { launch, wait } from './chrome.mjs';
import { copySource, root, temporary } from './copy-source.mjs';
import { servePages } from './preview.mjs';
import { buildSite } from './site.mjs';

const temp = await temporary();
const build = async (name, changes, options = {}) => {
  const output = path.join(temp.folder, name);
  await buildSite({ root: changes ? await copySource(path.join(temp.folder, `${name}-source`), changes) : root, output, ...options });
  return output;
};
/** What a later release looks like: another version, other data, other styles. */
const release = (version) => ({
  'src/version.js': (text) => text.replace(/VERSION = '[^']+'/, `VERSION = '${version}'`),
  'pop/data/data.json': (text) => text.replace(/"updated":"[^"]*"/, `"updated":"for ${version}"`),
  'pop/styles.css': (text) => `${text}\n:root { --release: "${version}"; }\n`,
});
const [one, two, three, without] = await Promise.all([
  build('one', release('8.0.1')), build('two', release('8.0.2')), build('three', release('8.0.3')), build('without', null, { worker: false }),
]);
const chrome = await launch();

const SHOWN = `JSON.stringify({ version: document.querySelector('.version').textContent.trim(),
  data: document.querySelector('#chartMethod').textContent.match(/for [\\d.]*\\d/)?.[0],
  style: getComputedStyle(document.documentElement).getPropertyValue('--release').trim() })`;
const allOf = (version) => ({ version: `v${version}`, data: `for ${version}`, style: `"${version}"` });
const TOP = 'pop/#top100';
const READY = 'document.querySelector("#chart li") && !document.querySelector("#openBinder").disabled';
/** The page this tab is on is in the copy. */
const COPIED = `(async () => !!navigator.serviceWorker.controller && !!await caches.match(location.origin + location.pathname))()`;
const SIDES = ['kpop', 'pop', 'anime', 'bollywood'];
/** No other site, YouTube included. This one is on http. */
const alone = (page) => page.cdp('Network.setBlockedURLs', { urls: ['https://*'] });
const PLAYER = 'document.querySelector(".mode:not([hidden]) .player").textContent';
const ACTIVE = (page) => page.eval(`(async () => { const names = (await caches.keys()).filter((n) => n.startsWith('bias-roulette ')); return names.map((n) => n.split(' ').at(-1)); })()`);
const id = async (folder) => JSON.parse(await readFile(path.join(folder, 'build.json'), 'utf8')).build;

async function shown(page, url) {
  await page.go(url);
  await page.until(READY);
  return JSON.parse(await page.eval(SHOWN));
}

const checks = {
  async 'a new build shows at the next visit, and an open tab goes on'({ site, visitor }) {
    const page = await visitor.tab(), other = await visitor.tab();
    await page.go(site.url);
    await page.eval(`caches.open('another project').then(() => localStorage.setItem('encore.collection.v1', '{"a":["Taylor Swift"],"s":[]}'))`);
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.1'));
    await page.until(COPIED);
    await other.go(`${site.url}kpop/#roulette`);
    await other.until(COPIED);
    const old = await other.eval(`performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => /src\\/version\\./.test(name))`);

    site.root = two;
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.2'), 'first visit after the release');
    assert.equal(await page.eval('document.querySelector("#binderCount").textContent'), '1', 'the collection is still there');
    const ids = await Promise.all([one, two, three].map(id));
    await page.until(`caches.keys().then((names) => names.some((name) => name.endsWith('${ids[1]}')))`);
    await page.until(`(async () => (await fetch('../sw.js').then((r) => r.text())).includes('${ids[1]}') && (await navigator.serviceWorker.getRegistration()).waiting === null && (await navigator.serviceWorker.getRegistration()).installing === null)()`);
    assert.deepEqual(await ACTIVE(page), ids.slice(0, 2), 'the build before is kept for open tabs');
    assert.equal(await other.eval(`fetch(${JSON.stringify(old)}).then((r) => r.status)`), 200, 'an open tab still gets its old files');
    assert.equal((await fetch(old)).status, 404, 'which the site itself no longer has');

    site.root = three;
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.3'));
    await page.until(`caches.keys().then((names) => names.filter((name) => name.startsWith('bias-roulette ')).length === 2 && !names.some((name) => name.endsWith('${ids[0]}')))`);
    assert.deepEqual(await ACTIVE(page), ids.slice(1));
    assert.ok((await page.eval('caches.keys()')).includes('another project'), 'copies of other projects on this host are left alone');
    assert.deepEqual([...page.errors, ...other.errors], []);
  },

  async 'a first visit moves what the page needs, copy included, and the other sides say how to get them'({ site, visitor, stop, start }) {
    // Every page for a visitor of its own, on a phone. The limits are those of the plan for a cold load.
    for (const [at, limit] of [['', 420], ...SIDES.map((side) => [`${side}/`, 260])]) {
      const single = await chrome.visitor(), own = await servePages({ root: one });
      try {
        const page = await single.tab();
        await alone(page);
        await page.go(own.url + at);
        await page.until(COPIED, 20_000);
        await wait(500);
        const size = own.log.reduce((all, [, , bytes]) => all + bytes, 0) / 1024;
        assert.ok(size > 100 && size <= limit, `${at || 'home'}: ${size.toFixed(0)} KB, limit ${limit}`);
        const named = own.log.filter(([, status]) => status === 200).map(([name]) => name);
        assert.equal(new Set(named).size, named.length, `${at || 'home'}: nothing is loaded twice`);
      } finally { await single.close(); await own.close(); }
    }
    const page = await visitor.tab();
    await alone(page);
    await page.go(`${site.url}pop/`);
    await page.until(COPIED);
    await stop();
    await page.offline(true);
    await page.go(`${site.url}anime`);
    assert.match(await page.eval('document.querySelector("main").innerText'), /No connection\s+Anime opens without one after you have visited it once online/);
    assert.deepEqual(await page.eval('[...document.links].map((link) => link.textContent)'), ['Pop & Latin'], 'only what is there');
    await page.eval('document.links[0].click()');
    await page.until(`location.pathname.endsWith('/pop/') && document.querySelector("#openBinder").disabled === false`);
    await page.go(`${site.url}anime/`);
    assert.equal(await page.eval('document.title'), 'No connection · Bias Roulette');
    await page.eval('globalThis.same = true');
    await page.offline(false);
    await page.offline(true);
    await wait(1500);
    assert.equal(await page.eval('globalThis.same'), true, 'a connection of a moment does not reload the page');
    await start();
    await page.offline(false);
    await page.until('document.querySelector("#openBinder")?.disabled === false'); // it opens by itself
  },

  async 'the start of a side lays out the page once, draws the wheel in two frames, and compares no names'({ site, visitor }) {
    // Each of these took a phone 60 to 160 ms in one piece with the rest of the start.
    const page = await visitor.tab({ before: `(() => {
      window.early = [];
      let frame = 0, turn = 0;
      window.wheel = {}; // the frame in which each kind of drawing was first done
      const inFrame = (fn) => typeof fn === 'function' ? function (...args) { frame++; turn++; try { return fn.apply(this, args); } finally { frame--; } } : fn;
      const note = (what) => { if (!frame) early.push(what + new Error().stack.split('\\n').slice(2, 5).join('')); };
      for (const name of ['ResizeObserver', 'IntersectionObserver']) {
        const Old = window[name];
        window[name] = class extends Old { constructor(fn, ...rest) { super(inFrame(fn), ...rest); } };
      }
      const later = window.requestAnimationFrame;
      window.requestAnimationFrame = (fn) => later(inFrame(fn));
      const style = window.getComputedStyle;
      window.getComputedStyle = (...args) => { note('getComputedStyle'); return style(...args); };
      const box = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () { note('getBoundingClientRect'); return box.call(this); };
      const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
      Object.defineProperty(Element.prototype, 'clientWidth', { ...width, get() { note('clientWidth'); return width.get.call(this); } });
      const pen = CanvasRenderingContext2D.prototype;
      for (const name of ['clearRect', 'fillText']) {
        const old = pen[name];
        pen[name] = function (...args) { window.wheel[name] ??= turn; return old.apply(this, args); };
      }
      const span = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { ...span, get() { note('offsetWidth'); return span.get.call(this); } });
      // Not the page zoom: it reads the window before there is a page, and again when the window changes.
      const wide = Object.getOwnPropertyDescriptor(window, 'innerWidth');
      Object.defineProperty(window, 'innerWidth', { ...wide, get() { if (document.querySelector('.top') && !/display-scale/.test(new Error().stack)) note('innerWidth'); return wide.get.call(window); } });
      const compare = String.prototype.localeCompare;
      String.prototype.localeCompare = function (...args) { if (!early.includes('localeCompare')) early.push('localeCompare'); return compare.apply(this, args); };
    })()` });
    await alone(page);
    for (const side of SIDES) {
      await page.go(`${site.url}${side}/#roulette`);
      await page.until('!document.querySelector("#openBinder").disabled');
      assert.deepEqual(await page.eval('early'), [], side);
      await page.until(`(() => { const wheel = document.querySelector('.wheel-canvas'), at = wheel.width >> 1;
        return wheel.getContext('2d').getImageData(at, at >> 1, 1, 1).data[3] === 255; })()`);
      await page.until('wheel.fillText');
      assert.ok(await page.eval('wheel.fillText > wheel.clearRect'), `${side}: the names have a frame of their own`);
      await page.go(`${site.url}${side}/#top100`);
      await page.until('!document.querySelector("#openBinder").disabled && document.querySelector("#ring .slot").style.transform');
      assert.deepEqual(await page.eval('early'), [], `${side}, Top 100`);
    }
  },

  async 'the first layout of a side opens no system font, and a font that never comes does not keep the page away'({ site, visitor }) {
    // On a phone each system font took 50 ms or more of the first layout: one per weight, one for a sign the site's font lacks.
    const page = await visitor.tab({ before: `(() => {
      const later = window.setTimeout;
      window.setTimeout = (fn, ms, ...rest) => later(fn, ms >= 100 ? ms * 100 : ms, ...rest); // a slow machine is no slow font
      new MutationObserver((_, watch) => {
        if (!document.querySelector('.top')) return;
        watch.disconnect();
        window.fontThere = [...document.fonts].map((font) => font.family + ' ' + font.status).join();
      }).observe(document, { childList: true, subtree: true });
    })()` });
    await alone(page);
    site.reply = async (rel) => { if (/outfit.*woff2/.test(rel)) await wait(500); return false; }; // later than all the scripts
    await page.cdp('DOM.enable');
    await page.cdp('CSS.enable');
    for (const at of SIDES.flatMap((side) => [`${side}/#roulette`, `${side}/#top100`])) {
      await page.go(site.url + at);
      await page.until('!!document.querySelector("#openBinder") && !document.querySelector("#openBinder").disabled');
      assert.equal(await page.eval('window.fontThere'), 'Outfit loaded', `${at}: the font is there before the text`);
      // The names of the songs in the ring are drawn by lot, and a few hold a sign that needs another font.
      const { root: doc } = await page.cdp('DOM.getDocument');
      const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: doc.nodeId, selector: 'body' });
      const { nodeIds } = await page.cdp('DOM.querySelectorAll', { nodeId, selector: ':is(.top, .mode:not([hidden]), .title, .credits) :not(#ring *)' });
      const used = (await Promise.all(nodeIds.map((node) => page.cdp('CSS.getPlatformFontsForNode', { nodeId: node })))).flatMap(({ fonts }) => fonts);
      assert.ok(used.length > 10, `${at}: text was looked at`);
      assert.deepEqual([...new Set(used.filter((font) => !font.isCustomFont).map((font) => font.familyName))], [], at);
    }
    const slow = await visitor.tab();
    await alone(slow);
    site.reply = (rel) => /outfit.*woff2/.test(rel);
    await slow.cdp('Network.setCacheDisabled', { cacheDisabled: true });
    await slow.cdp('Network.setBypassServiceWorker', { bypass: true });
    slow.go(`${site.url}pop/`).catch(() => {}); // the page never counts as loaded
    await slow.until('location.pathname.endsWith("/pop/") && document.querySelector("#openBinder")?.disabled === false');
    assert.equal(await slow.eval('document.fonts.check("1rem Outfit")'), false, 'the font is not there');
  },

  async 'without a connection every side opens, spins, pulls and shows the Collection'({ site, visitor, stop, start }) {
    const page = await visitor.tab();
    await alone(page);
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const at of ['', ...SIDES.map((side) => `${side}/`)]) {
      await page.go(site.url + at);
      await page.until(COPIED);
    }
    await stop();
    await page.offline(true);
    await page.go(site.url);
    await page.until('document.querySelectorAll(".stat:not([hidden])").length === 4');
    await page.until('[...document.images].every((image) => image.complete && image.naturalWidth)');
    assert.match(await page.eval('document.querySelector(".offline-note").textContent'), /No connection.*videos/);
    for (const side of SIDES) {
      await page.go(`${site.url}${side}/#roulette`);
      await page.until('document.querySelector(".mode:not([hidden]) .spin")');
      await page.until('document.querySelector(".offline-note")?.offsetHeight > 20');
      await page.eval('document.querySelector(".mode:not([hidden]) button.auto").click()');
      await page.until('Number(document.querySelector("#binderCount").textContent) >= 2', 40_000);
      await page.until(`${PLAYER} === 'No connection. Videos need one.'`);
      assert.match(await page.eval('document.querySelector(".mode:not([hidden]) .now").textContent'), /^Your song: ./, `${side}: nothing is playing`);
      await page.eval('document.querySelector("#tab-top100").click()');
      await page.until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
      await page.eval('document.querySelector("#chartBox").open = true');
      await page.until('document.querySelector("#chart .row-thumb").hidden'); // its picture did not come
      assert.ok(await page.eval('document.querySelector("#chart .row-text").offsetWidth') > 100, `${side}: titles in the chart have their room`);
      await page.eval('document.querySelector("#pull").click()');
      await page.until('Number(document.querySelector("#binderCount").textContent) >= 2 && document.querySelector("#top100 .card")', 15_000);
      await page.until(`${PLAYER} === 'No connection. Videos need one.'`);
      assert.match(await page.eval('document.querySelector("#topAnnounce").textContent'), /^#\d+: ./, `${side}: nothing is playing`);
      await page.eval('document.querySelector("#openBinder").click()');
      await page.until('document.querySelector("#binder").open && document.querySelector("#binderGrid").childElementCount > 0');
    }
    await page.go(`${site.url}kpop`); // without the last slash, as people type it
    await page.until('location.pathname.endsWith("/kpop/") && document.querySelector(".mode:not([hidden]) .spin")');
    assert.deepEqual(page.errors.filter((text) => !/ERR_|Failed to load resource/.test(text)), []);
    const missing = page.requests.filter((url) => url.startsWith(site.url) && !/build\.json|sw\.js/.test(url));
    assert.ok(missing.length > 50, 'the pages were loaded');

    await page.eval('document.querySelector(".mode:not([hidden]) button.auto").click()');
    await page.until(`${PLAYER} === 'No connection. Videos need one.'`, 40_000);
    await start();
    await page.offline(false); // Chrome tells the page with an "online" event
    await page.until('document.querySelector(".offline-note").hidden');
    // The player tries again by itself. YouTube is out of reach here, so it now says what it says for any video that fails.
    await page.until(`/^This video can't play here\\..*Watch on YouTube$/.test(${PLAYER})`);
  },

  async 'a large sleeve that was never shown has the small one in its place'({ site, visitor, stop }) {
    const phone = await visitor.tab(), desk = await visitor.tab({ width: 1440, height: 900 });
    await phone.go(site.url);
    await phone.until(COPIED);
    assert.ok(!phone.requests.some((url) => /landing-art\/kpop/.test(url)), 'a phone does not load the large pictures');
    await stop();
    await desk.go(site.url);
    await desk.until('[...document.querySelectorAll(".artwork img")].every((image) => image.complete && image.naturalWidth === 512)');
  },

  async 'a slow answer does not keep the visitor waiting, and page and data stay of one build'({ site, visitor }) {
    const page = await visitor.tab();
    await shown(page, site.url + TOP);
    await page.until(COPIED);
    site.root = two;
    const held = [];
    site.reply = (rel, response) => /^(?:pop\/|build\.json)$/.test(rel) && held.push(response);
    const start = Date.now();
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.1'));
    const took = Date.now() - start;
    assert.ok(took > 3500 && took < 20_000, `${took} ms`); // a busy machine adds seconds; the site itself would never answer
    site.reply = null;
    for (const response of held) response.destroy();
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.2'));
  },

  async 'a login page or a broken deploy never gets into the copy'({ site, visitor, stop }) {
    const page = await visitor.tab();
    await shown(page, site.url + TOP);
    await page.until(COPIED);
    site.root = two;
    site.reply = (rel, response) => {
      if (rel !== 'pop/data/data.json') return false;
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Sign in to the network</title>');
      return true;
    };
    const failed = page.eval(`navigator.serviceWorker.getRegistration().then((r) => new Promise((resolve) => {
      r.addEventListener('updatefound', () => r.installing.addEventListener('statechange', ({ target }) => resolve(target.state))); r.update(); }))`);
    assert.equal(await failed, 'redundant', 'the new copy is refused');
    await stop();
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.1'), 'the old copy still works as a whole');
  },

  async 'the way out: a build with --remove-worker takes the copy off the browser'({ site, visitor }) {
    const page = await visitor.tab();
    await shown(page, site.url + TOP);
    await page.until(COPIED);
    site.root = without;
    await page.go(site.url + TOP);
    await page.until(`(async () => !(await navigator.serviceWorker.getRegistration()) && !(await caches.keys()).length)()`, 15_000);
    await page.go(`${site.url}kpop/#top100`);
    await page.until(READY);
    assert.equal(await page.eval('navigator.serviceWorker.controller'), null, 'no worker between the page and the site');
  },

  async 'a site published without any worker file is shown as it is'({ site, visitor }) {
    const page = await visitor.tab();
    await shown(page, site.url + TOP);
    await page.until(COPIED);
    site.root = path.join(temp.folder, 'two-source'); // the plain files, as when Pages serves the repository itself
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.2'));
  },

  async 'no copy for a visitor who asked to save data'({ site, visitor }) {
    const page = await visitor.tab({ before: 'Object.defineProperty(navigator, "connection", { value: { saveData: true } })' });
    await page.go(site.url);
    await wait(6000);
    assert.equal(await page.eval('navigator.serviceWorker.getRegistration().then((r) => !r)'), true);
  },

  async 'Chrome can install it, from every page'({ site, visitor }) {
    const page = await visitor.tab();
    for (const at of ['', 'kpop/', 'pop/', 'anime/', 'bollywood/']) {
      await page.go(site.url + at);
      const { url, errors, data } = await page.cdp('Page.getAppManifest');
      assert.equal(url, `${site.url}manifest.webmanifest`);
      assert.deepEqual(errors, []);
      assert.equal(new URL(JSON.parse(data).start_url, url).href, site.url);
      const { installabilityErrors } = await page.cdp('Page.getInstallabilityErrors');
      // A visitor of this check is a private window, where Chrome never installs anything. That is the only objection.
      assert.deepEqual(installabilityErrors.map((error) => error.errorId).filter((id) => id !== 'in-incognito'), []);
    }
  },

  async 'a second visit loads next to nothing'({ site, visitor }) {
    const page = await visitor.tab();
    for (const at of ['', 'pop/', 'kpop/', 'anime/', 'bollywood/']) await page.go(site.url + at);
    await page.until(COPIED);
    await wait(500);
    for (const at of ['', 'pop/', 'kpop/', 'anime/', 'bollywood/']) {
      site.log.length = 0;
      await page.go(site.url + at);
      await wait(1000);
      const bytes = site.log.reduce((all, [, , size]) => all + size, 0);
      assert.ok(bytes < 20 * 1024, `${at}: ${bytes} bytes`);
    }
  },
};

let failed = 0;
try {
  const wanted = Object.entries(checks).filter(([name]) => name.includes(process.argv[2] ?? ''));
  const run = async ([name, check]) => {
    let site = await servePages({ root: one });
    const port = Number(new URL(site.url).port), visitor = await chrome.visitor(), began = Date.now();
    try {
      await check({ site, visitor, stop: () => site.close(), start: async () => { site = await servePages({ root: site.root, port }); } });
      console.log(`ok   ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${name}\n${error.stack}`);
    } finally {
      await visitor.close().catch(() => {});
      await site.close().catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: 4 }, async () => { while (wanted.length) await run(wanted.shift()); }));
} finally {
  await chrome.close();
  await temp.remove();
}
console.log(failed ? `${failed} failed` : 'Offline and update check passed.');
process.exitCode = failed ? 1 : 0;
