// The offline copy in a real browser:  node scripts/pwa/browser-check.mjs [part of a name]
// Every check has its own site address and its own visitor, so they run side by side.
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
const COPIED = `(async () => (await caches.keys()).some((name) => name.startsWith('bias-roulette ')) && !!navigator.serviceWorker.controller)()`;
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

  async 'without a connection every side opens, spins, pulls and shows the Collection'({ site, visitor, stop, start }) {
    const page = await visitor.tab();
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.go(site.url);
    await page.until(COPIED);
    await stop();
    await page.offline(true);
    await page.go(site.url);
    await page.until('document.querySelectorAll(".stat:not([hidden])").length === 4');
    await page.until('[...document.images].every((image) => image.complete && image.naturalWidth)');
    assert.match(await page.eval('document.querySelector(".offline-note").textContent'), /No connection.*videos/);
    for (const side of ['kpop', 'pop', 'anime', 'bollywood']) {
      await page.go(`${site.url}${side}/#roulette`);
      await page.until('document.querySelector(".mode:not([hidden]) .spin")');
      await page.until('document.querySelector(".offline-note")?.offsetHeight > 20');
      await page.eval('document.querySelector(".mode:not([hidden]) button.auto").click()');
      await page.until('Number(document.querySelector("#binderCount").textContent) >= 2', 40_000);
      await page.eval('document.querySelector("#tab-top100").click()');
      await page.until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
      await page.eval('document.querySelector("#chartBox").open = true');
      await page.until('document.querySelector("#chart .row-thumb").hidden'); // its picture did not come
      assert.ok(await page.eval('document.querySelector("#chart .row-text").offsetWidth') > 100, `${side}: titles in the chart have their room`);
      await page.eval('document.querySelector("#pull").click()');
      await page.until('Number(document.querySelector("#binderCount").textContent) >= 2 && document.querySelector("#top100 .card")', 15_000);
      await page.eval('document.querySelector("#openBinder").click()');
      await page.until('document.querySelector("#binder").open && document.querySelector("#binderGrid").childElementCount > 0');
    }
    await page.go(`${site.url}kpop`); // without the last slash, as people type it
    await page.until('location.pathname.endsWith("/kpop/") && document.querySelector(".mode:not([hidden]) .spin")');
    assert.deepEqual(page.errors.filter((text) => !/ERR_|Failed to load resource/.test(text)), []);
    const missing = page.requests.filter((url) => url.startsWith(site.url) && !/build\.json|sw\.js/.test(url));
    assert.ok(missing.length > 50, 'the pages were loaded');

    await start();
    await page.offline(false); // Chrome tells the page with an "online" event
    await page.until('document.querySelector(".offline-note").hidden');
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
    assert.ok(took > 3500 && took < 8000, `${took} ms`);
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
  await Promise.all(wanted.map(async ([name, check]) => {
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
  }));
} finally {
  await chrome.close();
  await temp.remove();
}
console.log(failed ? `${failed} failed` : 'Offline and update check passed.');
process.exitCode = failed ? 1 : 0;
