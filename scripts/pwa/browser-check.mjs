// The offline copy in a real browser:  node scripts/pwa/browser-check.mjs [part of a name]
// Every check has its own site address and its own visitor, so they run side by side, four at a time.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { codeOf, encodeCup } from '../../pop/src/cup/link.js';
import { createCup } from '../../pop/src/cup/rules.js';
import { DECKS, collectible, ownerOf } from '../../pop/src/deck.js';
import { dayOf, sideOf } from '../../src/daily.js';
import { cupsOf } from '../../tests/browser/choices.mjs';
import { atMost } from '../../tests/slack.mjs';
import { launch, wait } from './chrome.mjs';
import { copySource, root, temporary } from './copy-source.mjs';
import { LARGE, grown } from './large.mjs';
import { servePages } from './preview.mjs';
import { buildSite } from './site.mjs';
import { byLetter } from '../../pop/src/type.js';
import { photoAt } from '../../src/validation.js';
import { LIMIT, PHOTO_LIMIT } from './weigh.mjs';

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
const [one, two, three, without, large] = await Promise.all([
  build('one', release('8.0.1')), build('two', release('8.0.2')), build('three', release('8.0.3')), build('without', null, { worker: false }), build('large', grown(LARGE)),
]);
const chrome = await launch();

const SHOWN = `JSON.stringify({ version: document.querySelector('.version').textContent.replace('Version', '').trim(),
  data: document.querySelector('#chartMethod').textContent.match(/for [\\d.]*\\d/)?.[0],
  style: getComputedStyle(document.documentElement).getPropertyValue('--release').trim() })`;
const allOf = (version) => ({ version, data: `for ${version}`, style: `"${version}"` });
const TOP = 'pop/#top100';
const STARTED = 'document.querySelector("#tab-collection")?.disabled === false';
const READY = `document.querySelector("#chart li") && ${STARTED}`;
const HUB = 'document.querySelector("#hub")', LABEL = 'document.querySelector("#hubLabel").textContent';
/** The page this tab is on is in the copy. */
const COPIED = `(async () => !!navigator.serviceWorker.controller && !!await caches.match(location.origin + location.pathname))()`;
/** Every song of the side this tab is on is in the copy too. That begins after the first video. */
const WHOLE = `(async () => !!await caches.match(location.origin + location.pathname + 'rest'))()`;
/** One press, until the player says that there is no video: YouTube is out of reach here. */
async function spin(page) {
  await page.eval(`${HUB}.click()`);
  await page.until(`/^This video can't play here/.test(${PLAYER})`, 40_000);
}
const SIDES = ['kpop', 'pop', 'anime', 'bollywood'];
/** No other site, YouTube included. This one is on http. */
const alone = (page) => page.cdp('Network.setBlockedURLs', { urls: ['https://*'] });
/** The photos this page asked for. They are on another site, which is out of reach here, so what they weigh is not in the log. */
const photosOf = (page) => [...new Set(page.requests.filter((url) => /^https:\/\/\w+\.wikimedia\.org\//.test(url)))];
const lightOf = ({ img, light }) => (light === null ? null : new URL(light ? photoAt(img, light) : img).href);
const portraitsOf = async (folder, side) => JSON.parse(await readFile(path.join(folder, side, 'data/portraits.json'), 'utf8'));
/** For each light photo of a side its address and its KB, from data/photo-weights.json: a build keeps the picture and not the name of its file. */
const lightPhotos = async (folder, side) => {
  const weights = JSON.parse(await readFile(path.join(root, 'data/photo-weights.json'), 'utf8')), files = new Map(Object.values(await portraitsOf(root, side)).map(({ img, file }) => [img, file]));
  return new Map(Object.values(await portraitsOf(folder, side)).map((portrait) => [lightOf(portrait), weights[files.get(portrait.img)]?.[1] ?? PHOTO_LIMIT]));
};
const PLAYER = 'document.querySelector(".mode:not([hidden]) .player").textContent';
const ACTIVE = (page) => page.eval(`(async () => { const names = (await caches.keys()).filter((n) => n.startsWith('bias-roulette ')); return names.map((n) => n.split(' ').at(-1)); })()`);
/**
 * For what waits until the new worker has taken over. Chrome stops the old one for that. A request of the page at that very
 * moment starts it again, and Chrome then waits until it has been idle for 30 seconds. The page is of the new build already.
 */
const TAKEOVER = 75_000;
const id = async (folder) => JSON.parse(await readFile(path.join(folder, 'build.json'), 'utf8')).build;

const WATCH_TASKS = `window.__most = 0; new PerformanceObserver((list) => { for (const e of list.getEntries()) __most = Math.max(__most, e.duration); }).observe({ type: 'longtask', buffered: true });`;
/** The longest task of the start and of each step after it, in ms. */
const STEPS = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (s) => document.querySelector(s), out = {};
  const until = async (there) => { for (let i = 0; i < 400 && !there(); i++) await wait(50); };
  const step = async (name, act) => { await act(); await wait(500); out[name] = Math.round(__most); __most = 0; };
  await step('start', () => wait(1500));
  await step('collection', () => $('#tab-collection').click());
  await step('songs', async () => { $('[data-show=s]').click(); await until(() => $('#colMissing .name-btn')); });
  await step('scroll', async () => { for (let i = 0; i < 12; i++) { $('#collection').scrollTop += 900; await wait(60); } $('#collection').scrollTop = 1e6; await wait(200); });
  const type = async (text) => { $('#colSearch').value = text; $('#colSearch').dispatchEvent(new Event('input', { bubbles: true })); await wait(400); };
  await step('search', async () => { for (const text of ['l', 'lo', 'lov', 'love', '']) await type(text); });
  await step('top 100', () => $('#tab-top100').click());
  await step('cup', async () => { $('#tab-cup').click(); await until(() => document.querySelectorAll('.cup-pair .cup-sleeve').length === 2); });
  return out;
})()`;
/** The dial turns: how long the page works on one picture of it, in ms. The middle one of all. */
const FRAMES = `(async () => {
  const later = window.requestAnimationFrame, took = [];
  window.requestAnimationFrame = (fn) => later((now) => { const from = performance.now(); fn(now); took.push(performance.now() - from); });
  document.querySelector('#hub').click();
  await new Promise((done) => setTimeout(done, 2000));
  window.requestAnimationFrame = later;
  return took.sort((a, b) => a - b)[took.length >> 1];
})()`;

async function shown(page, url) {
  await page.go(url);
  await page.until(READY);
  return JSON.parse(await page.eval(SHOWN));
}

const checks = {
  async 'a page that was opened in the moment the worker began is copied too'({ site, visitor }) {
    const page = await visitor.tab();
    await page.go(site.url);
    await page.until(COPIED);
    // The same state without the race: the worker is at work, and this page was opened past it.
    await page.cdp('Network.setBypassServiceWorker', { bypass: true });
    await page.go(`${site.url}pop/#roulette`);
    await page.cdp('Network.setBypassServiceWorker', { bypass: false });
    await page.until(COPIED);
  },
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
    await page.eval('document.querySelector("#tab-collection").click()');
    assert.equal(await page.eval('document.querySelector("#colCount").textContent'), '1', 'the collection is still there');
    const ids = await Promise.all([one, two, three].map(id));
    await page.until(`caches.keys().then((names) => names.some((name) => name.endsWith('${ids[1]}')))`);
    // Asked of the browser, not with a request: one every 50 ms would keep the old worker busy, and the new one waits until it is idle.
    await page.until(`navigator.serviceWorker.getRegistration().then(({ installing, waiting, active }) => !installing && !waiting && active.state === 'activated')`, TAKEOVER); // activated: it has deleted what it deletes
    assert.ok(await page.eval(`fetch('../sw.js').then((r) => r.text()).then((text) => text.includes('${ids[1]}'))`), 'the new worker is on the site');
    assert.deepEqual(await ACTIVE(page), ids.slice(0, 2), 'the build before is kept for open tabs');
    assert.equal(await other.eval(`fetch(${JSON.stringify(old)}).then((r) => r.status)`), 200, 'an open tab still gets its old files');
    assert.equal((await fetch(old)).status, 404, 'which the site itself no longer has');

    site.root = three;
    assert.deepEqual(await shown(page, site.url + TOP), allOf('8.0.3'));
    await page.until(`caches.keys().then((names) => names.filter((name) => name.startsWith('bias-roulette ')).length === 2 && !names.some((name) => name.endsWith('${ids[0]}')))`, TAKEOVER);
    assert.deepEqual(await ACTIVE(page), ids.slice(1));
    assert.ok((await page.eval('caches.keys()')).includes('another project'), 'copies of other projects on this host are left alone');
    assert.deepEqual([...page.errors, ...other.errors], []);
  },

  async 'a first visit moves what the page needs, copy included, and the other sides say how to get them'({ site, visitor, stop, start }) {
    // Every page for a visitor of its own, on a phone. The limits are those of the plan for a cold load.
    // That is up to and with the first video, and also with the largest catalogue the site is made for.
    for (const [at, limit, folder] of [['', 420, one], ...[one, large].flatMap((folder) => SIDES.map((side) => [`${side}/`, LIMIT, folder]))]) {
      const single = await chrome.visitor(), own = await servePages({ root: folder });
      try {
        const page = await single.tab();
        await alone(page);
        await page.go(own.url + at);
        await page.until(COPIED, 20_000);
        await wait(500);
        if (at) await spin(page);
        const photos = photosOf(page), light = at ? await lightPhotos(folder, at.slice(0, -1)) : new Map();
        assert.ok(photos.length <= 1 && photos.every((url) => light.has(url)), `${at}: one photo at most, and a light one: ${photos}`);
        // Which artist it is, is chance: `npm run check:data` works out the one with the most.
        const sum = () => own.log.reduce((all, [, , bytes]) => all + bytes, 0) / 1024 + photos.reduce((all, url) => all + light.get(url), 0), size = sum(), name = `${at || 'home'}${folder === large ? ' with 10,000 songs' : ''}`;
        assert.ok(size > 50 && size <= limit, `${name}: ${size.toFixed(0)} KB, limit ${limit}`);
        assert.ok(!own.log.some(([file]) => /data\/(?:songs|photos|data|portraits)\b/.test(file)), `${name}: every song and every photo wait until a video was there`);
        if (at) await page.until(WHOLE);
        console.log(`     ${name}: ${size.toFixed(0)} KB on a first visit${at ? ` with a video, ${(sum() - size).toFixed(0)} KB after it` : ''}`);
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
    assert.equal(await page.eval('document.fonts.ready.then(() => document.fonts.check("600 20px Instrument Sans"))'), true, 'in the letters of the site, from the copy');
    for (const [width, height] of [[320, 640], [844, 390], [1440, 900]]) {
      await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 });
      assert.deepEqual(await page.eval(`[...document.querySelectorAll('h1, p, button, a')].filter((node) => { const { left, right, top, bottom } = node.getBoundingClientRect(); return left < 0 || right > innerWidth || top < 0 || bottom > innerHeight; }).map((node) => node.textContent)`), [], `all of it is in sight at ${width}`);
    }
    await page.eval('window.first = true; document.querySelector("button").click()');
    await page.until('!window.first && document.querySelector("h1")?.textContent === "No connection"'); // "Try again" asks again
    await page.eval('document.links[0].click()');
    await page.until(`location.pathname.endsWith('/pop/') && ${STARTED}`);
    await page.go(`${site.url}anime/`);
    assert.equal(await page.eval('document.title'), 'No connection · Bias Roulette');
    await page.eval('globalThis.same = true');
    await page.offline(false);
    await page.offline(true);
    await wait(1500);
    assert.equal(await page.eval('globalThis.same'), true, 'a connection of a moment does not reload the page');
    await start();
    await page.offline(false);
    await page.until(STARTED); // it opens by itself
  },

  async 'before the first video a photo is light, or the songs stand there; after it the photo comes as it is'({ site, visitor }) {
    for (const side of ['kpop', 'pop', 'bollywood']) {
      const portraits = await portraitsOf(one, side), data = JSON.parse(await readFile(path.join(one, side, 'data/data.json'), 'utf8'));
      const dial = byLetter(collectible(data, DECKS[side].pool).artists, (a) => a.name);
      for (const [kind, fits] of [['heavy', ({ light }) => light === null], ['light', ({ light, img }) => light > 0 && !img.includes(`/${light}px-`)]]) {
        const at = dial.findIndex(({ name }) => portraits[name] && !portraits[name].mv && fits(portraits[name])), { name } = dial[at] ?? assert.fail(`${side} has no ${kind} photo`);
        // By chance it would take hundreds of spins to meet this one.
        const page = await visitor.tab({ before: `Math.random = () => ${(at + 0.5) / dial.length};` });
        await alone(page);
        await page.go(`${site.url}${side}/#roulette`);
        await page.until(STARTED);
        await page.eval(`${HUB}.click()`);
        await page.until(`!document.querySelector('.picture').hidden`);
        if (kind === 'heavy') assert.match(await page.eval(`document.querySelector('.picture').className`), /words/, `${name}: the songs stand there`);
        await page.until(`/^This video can't play here/.test(${PLAYER})`, 40_000);
        assert.deepEqual(photosOf(page), kind === 'light' ? [lightOf(portraits[name])] : [], `${side}, ${name}: before the first video`);
        page.requests.length = 0;
        await page.eval(`${HUB}.click()`);
        for (const end = Date.now() + 30_000; Date.now() < end && !photosOf(page).length;) await wait(100);
        assert.deepEqual(photosOf(page), [new URL(portraits[name].img).href], `${side}, ${name}: after it`);
        await page.close();
      }
    }
  },

  async 'before the first video the Cup and the Collection ask for light photos only, and the photos as they are come after it'({ site }) {
    const stores = { kpop: 'kpop', pop: 'encore', bollywood: 'bolly' };
    for (const side of Object.keys(stores)) {
      const portraits = await portraitsOf(one, side), data = JSON.parse(await readFile(path.join(one, side, 'data/data.json'), 'utf8'));
      const withPhoto = collectible(data, DECKS[side].pool).artists.map((a) => a.name).filter((name) => portraits[name] && !portraits[name].mv);
      const heavy = withPhoto.filter((name) => portraits[name].light === null), light = withPhoto.filter((name) => portraits[name].light > 0 && !portraits[name].img.includes(`/${portraits[name].light}px-`));
      assert.ok(heavy.length >= 2 && light.length >= 6, `${side}: ${heavy.length} heavy and ${light.length} light photos`);
      const photoOf = (name) => new URL(portraits[name].img).href, lightOnes = (names) => names.map((name) => lightOf(portraits[name])).sort();
      const visitor = await chrome.visitor();
      try {
        // A friend's link to a cup of artists, in a browser that was never here.
        const page = await visitor.tab();
        await alone(page);
        const cup = [light[0], heavy[0], light[1], light[2], light[3], light[4], light[5], heavy[1]];
        await page.go(`${site.url}${side}/#cup=${encodeCup('artist', createCup(cup.map(codeOf)))}`);
        const pair = `document.querySelectorAll('.cup-pair .cup-pic:is(.photo, .words)').length === 2`, count = '[...document.querySelectorAll(".cup-rail .done")].length';
        const pick = async (done) => { await page.until(`(() => { if (${count} < ${done}) document.querySelector('.cup-pair .cup-sleeve').click(); return ${count} === ${done} && !document.querySelector('.won'); })()`); await wait(300); };
        await page.until(pair);
        await wait(500);
        assert.deepEqual(photosOf(page).sort(), lightOnes([light[0]]), `${side}: the first two, and nobody else yet`);
        // That there is no connection to Wikimedia makes a poster of the light one too. The other one is a poster without having asked.
        assert.match(await page.eval(`document.querySelectorAll('.cup-pair .cup-pic')[1].className`), /words/, `${side}, ${heavy[0]}: the songs stand there`);
        await pick(1);
        assert.deepEqual(photosOf(page).sort(), lightOnes(light.slice(0, 5)), `${side}: the second match, and the third before it is there`);
        await page.eval(`document.querySelector('.cup-pair .cup-play').click()`);
        await page.until(`/^This video can't play here/.test(document.querySelector('.cup .player')?.textContent)`, 40_000);
        page.requests.length = 0;
        await pick(2);
        assert.deepEqual(photosOf(page).slice(0, 2).sort(), [light[3], light[4]].map(photoOf).sort(), `${side}: after a video, as they are`);
        assert.deepEqual(page.errors.filter((text) => !/ERR_BLOCKED_BY_CLIENT|Failed to load/.test(text)), []);
        await page.close();
      } finally { await visitor.close(); }

      // The page of an artist, and the cards of the ones that are won.
      const second = await chrome.visitor();
      try {
        const page = await second.tab({ before: `if (location.protocol === 'http:') localStorage.setItem('${stores[side]}.collection.v1', ${JSON.stringify(JSON.stringify({ a: [light[0], heavy[0]], s: [] }))});` });
        await alone(page);
        for (const [name, asked] of [[light[0], lightOnes([light[0]])], [heavy[0], []]]) {
          page.requests.length = 0;
          await page.go(`${site.url}${side}/#collection=${encodeURIComponent(`a.${name}`)}`);
          await page.until(`!document.querySelector('#colItem').hidden && document.querySelector('#colItem h2').textContent && !document.querySelector('#collection .picture').hidden`);
          await wait(300);
          assert.deepEqual(photosOf(page).filter((url) => !url.includes('/330px-') || asked.includes(url)), asked, `${side}: the page of ${name}`);
        }
        page.requests.length = 0;
        await page.go(`${site.url}${side}/#collection`);
        await page.until(`document.querySelectorAll('#colWon .card').length === 2`);
        await wait(800);
        const card = [new URL(photoAt(portraits[light[0]].img, 330)).href];
        assert.deepEqual(photosOf(page), card, `${side}: the cards`);
        await page.eval('document.querySelector("#tab-roulette").click()');
        await spin(page);
        page.requests.length = 0;
        await page.eval('document.querySelector("#tab-collection").click()');
        for (const end = Date.now() + 15_000; Date.now() < end && !photosOf(page).length;) await wait(100);
        assert.ok(photosOf(page).some((url) => decodeURIComponent(url).includes(decodeURIComponent(photoOf(heavy[0]).split('/').at(-1)).replace(/^\d+px-/, ''))), `${side}, ${heavy[0]}: the card has its photo after a video`);
      } finally { await second.close(); }
    }
  },

  async 'an artist who is gone since this page was opened: Spin and the Collection offer a reload, the Cup goes on'({ site }) {
    const stores = { kpop: 'kpop', pop: 'encore', anime: 'anime', bollywood: 'bolly' };
    for (const side of SIDES) {
      const data = JSON.parse(await readFile(path.join(one, side, 'data/data.json'), 'utf8')), top = new Set(data.songs.filter((s) => s.o <= 100).map((s) => s.id));
      const { artists } = collectible(data, DECKS[side].pool), gone = artists.find((a) => a.songs.every((id) => !top.has(id))), others = artists.filter((a) => a !== gone).slice(0, 7);
      const next = JSON.stringify({ ...data, artists: data.artists.filter((a) => a !== gone), songs: data.songs.filter((s) => !gone.songs.includes(s.id)) });
      /** A page is open, and then the next release comes: the parts that this page knows are gone. */
      const outdated = async (act) => {
        const visitor = await chrome.visitor(); // of its own: what the offline copy has kept of the old songs can still be used
        try {
          const page = await visitor.tab({ before: `if (location.protocol === 'http:') localStorage.setItem('${stores[side]}.collection.v1', ${JSON.stringify(JSON.stringify({ a: [gone.name], s: [] }))});` });
          await alone(page);
          await page.go(`${site.url}${side}/#roulette`);
          await page.until(STARTED);
          site.reply = (rel, res) => {
            if (new RegExp(`^${side}/data/(artists/|songs\\.)`).test(rel ?? '')) { res.writeHead(404).end(); return true; }
            if (rel === `${side}/data/data.json`) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(next); return true; }
            return false;
          };
          await act(page);
          assert.deepEqual(page.errors.filter((text) => !/404|ERR_BLOCKED_BY_CLIENT|Failed to load/.test(text)), [], side);
        } finally { site.reply = null; await visitor.close(); }
      };
      const reloaded = async (page, press) => { site.reply = null; await page.eval('globalThis.__old = true'); await page.eval(press); await page.until(`!globalThis.__old && ${STARTED}`); };

      await outdated(async (page) => {
        await page.eval(`location.hash = 'roulette=' + encodeURIComponent(${JSON.stringify(`a.${gone.name}`)})`);
        await page.until(`/^Choose /.test(${LABEL})`);
        await page.eval(`document.querySelector('#hub').click()`);
        await page.until(`${LABEL} === 'Reload'`);
        await wait(600); // to read why: a second press at once is the other half of a double press (stage.js)
        assert.equal(await page.eval(`document.querySelector('#roulette .over').textContent`), 'The songs have changed since you opened this page.');
        await reloaded(page, `${HUB}.click()`);
        assert.equal(await page.eval(LABEL), 'Spin', `${side}: a page that can spin`);
      });
      await outdated(async (page) => {
        await page.eval('document.querySelector("#tab-collection").click()');
        await page.until(`document.querySelector('#colWon .card-open')`);
        await page.eval(`document.querySelector('#colWon .card-open').click()`);
        await page.until(`!document.querySelector('#colNote').hidden && document.activeElement.textContent === 'reload it'`);
        assert.equal(await page.eval(`document.querySelector('#colNote').textContent`), 'The songs have changed since you opened this page. To see them, reload it');
        await reloaded(page, 'document.activeElement.click()');
      });
      await outdated(async (page) => {
        await page.eval(`location.hash = '#cup=${encodeCup('artist', createCup([gone, ...others].map((a) => codeOf(a.name))))}'`);
        await page.until(`document.querySelectorAll('.cup-pair .cup-sleeve strong span').length >= 2`);
        assert.equal(await page.eval(`document.querySelector('.cup-pair .gone .cup-sleeve strong')?.textContent.replace(/\\s+/g, ' ')`), 'No longer in the deck');
        const played = `document.querySelectorAll('.cup-rail .done').length`;
        await page.until(`(() => { if (!${played}) document.querySelectorAll('.cup-pair .cup-sleeve')[1].click(); return ${played} === 1 && !document.querySelector('.won, .cup-pair .gone'); })()`);
      });
    }
  },

  async 'the start of a side measures nothing outside a frame, and compares no names'({ site, visitor }) {
    // Measuring a page that is still empty costs nothing. After that, each of these took a phone 60 to 160 ms in one piece with the rest of the start.
    const page = await visitor.tab({ before: `(() => {
      window.early = [];
      let frame = 0;
      const inFrame = (fn) => typeof fn === 'function' ? function (...args) { frame++; try { return fn.apply(this, args); } finally { frame--; } } : fn;
      const note = (what) => { if (!frame && document.querySelector('.top')) early.push(what + new Error().stack.split('\\n').slice(2, 5).join('')); };
      for (const name of ['ResizeObserver', 'IntersectionObserver']) {
        const Old = window[name];
        window[name] = class extends Old { constructor(fn, ...rest) { super(inFrame(fn), ...rest); } };
      }
      const later = window.requestAnimationFrame;
      window.requestAnimationFrame = (fn) => later(inFrame(fn));
      // The browser reports a new window size inside a frame. The phone it plays here sends one after every navigation, on a busy computer late.
      const listen = window.addEventListener;
      window.addEventListener = (type, fn, ...rest) => listen.call(window, type, type === 'resize' ? (event) => (event.isTrusted ? inFrame(fn) : fn)(event) : fn, ...rest);
      const style = window.getComputedStyle;
      window.getComputedStyle = (...args) => { note('getComputedStyle'); return style(...args); };
      const box = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () { note('getBoundingClientRect'); return box.call(this); };
      const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
      Object.defineProperty(Element.prototype, 'clientWidth', { ...width, get() { note('clientWidth'); return width.get.call(this); } });
      const span = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { ...span, get() { note('offsetWidth'); return span.get.call(this); } });
      const wide = Object.getOwnPropertyDescriptor(window, 'innerWidth');
      Object.defineProperty(window, 'innerWidth', { ...wide, get() { note('innerWidth'); return wide.get.call(window); } });
      const compare = String.prototype.localeCompare;
      String.prototype.localeCompare = function (...args) { if (!early.includes('localeCompare')) early.push('localeCompare'); return compare.apply(this, args); };
    })()` });
    await alone(page);
    for (const side of SIDES) {
      await page.go(`${site.url}${side}/#roulette`);
      await page.until(STARTED);
      assert.deepEqual(await page.eval('early'), [], side);
      await page.until(`(() => { const dial = document.querySelector('#dial'); // its face is there: the lower right corner is always on it
        return dial.getContext('2d').getImageData(dial.width >> 1, dial.height - 2, 1, 1).data[3] === 255; })()`);
      await page.go(`${site.url}${side}/#top100`);
      await page.until(READY);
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
    site.reply = async (rel) => { if (/InstrumentSans.*woff2/.test(rel)) await wait(500); return false; }; // later than all the scripts
    await page.cdp('DOM.enable');
    await page.cdp('CSS.enable');
    for (const at of SIDES.flatMap((side) => [`${side}/#roulette`, `${side}/#top100`])) {
      await page.go(site.url + at);
      await page.until(STARTED);
      assert.equal(await page.eval('window.fontThere'), 'Instrument Sans loaded', `${at}: the font is there before the text`);
      // Looked at again while there is hardly any text; a system font counts in every look.
      const system = new Set();
      let texts = 0, nodeIds = [];
      for (let look = 0; look < 20 && texts <= 10; look++) {
        if (look) await wait(250);
        // Rows of the chart that nobody has scrolled to are not laid out, and a few names in them hold a sign the font lacks.
        await page.eval(`document.querySelectorAll('.top *, #hub *, .mode:not([hidden]) *').forEach((node) => { if (node.checkVisibility({ contentVisibilityAuto: true })) node.dataset.laidOut = ''; })`);
        const { root: doc } = await page.cdp('DOM.getDocument');
        const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: doc.nodeId, selector: 'body' });
        ({ nodeIds } = await page.cdp('DOM.querySelectorAll', { nodeId, selector: '[data-laid-out]' }));
        const used = (await Promise.all(nodeIds.map((node) => page.cdp('CSS.getPlatformFontsForNode', { nodeId: node })))).flatMap(({ fonts }, i) => fonts.map((font) => ({ ...font, node: nodeIds[i] })));
        texts = used.length;
        for (const font of used) if (!font.isCustomFont) system.add(`${font.familyName}: ${(await page.cdp('DOM.getOuterHTML', { nodeId: font.node })).outerHTML}`);
      }
      assert.ok(texts > 10, `${at}: text was looked at. ${nodeIds.length} nodes, ${texts} texts, the page says: ${await page.eval('document.body.innerText.slice(0, 200)')}`);
      assert.deepEqual([...system], [], at);
    }
    const slow = await visitor.tab();
    await alone(slow);
    site.reply = (rel) => /InstrumentSans.*woff2/.test(rel);
    await slow.cdp('Network.setCacheDisabled', { cacheDisabled: true });
    await slow.cdp('Network.setBypassServiceWorker', { bypass: true });
    slow.go(`${site.url}pop/`).catch(() => {}); // the page never counts as loaded
    await slow.until('location.pathname.endsWith("/pop/") && document.querySelector("#tab-collection")?.disabled === false');
    assert.equal(await slow.eval('document.fonts.check("1rem Instrument Sans")'), false, 'the font is not there');
  },

  async 'an address that leads nowhere says so, and leads on'({ site, visitor }) {
    const page = await visitor.tab();
    await page.go(`${site.url}no/such/page`);
    assert.equal(await page.eval('document.querySelector("h1").textContent'), 'Nothing here');
    assert.equal(await page.eval('document.fonts.ready.then(() => document.fonts.check("600 20px Instrument Sans"))'), true, 'the font comes from any address');
    assert.deepEqual(page.errors.filter((text) => !/status of 404.*no\/such\/page/.test(text)), []);
    await page.eval('document.links[1].click()');
    await page.until(`location.pathname.endsWith('/kpop/') && ${STARTED}`);
  },

  async 'from the home page into a side the ring becomes the dial, every time, and never with reduced motion'({ site, visitor }) {
    // Chrome drops the transition when it reaches the body before it knows the styles: scripts/pwa/early.js holds it back.
    const page = await visitor.tab({ width: 1440, height: 900, before: `addEventListener('pagereveal', ({ viewTransition }) => {
      window.moved = viewTransition ? viewTransition.ready.then(() => document.getAnimations().some((a) => a.effect.pseudoElement === '::view-transition-group(ring)'), String) : false; });
      addEventListener('pagehide', () => { delete window.moved; });` });
    await alone(page);
    const press = async (k) => {
      await page.go(site.url);
      await page.until('[...document.querySelectorAll(".band small")].filter((node) => node.textContent).length === 4');
      await wait(400); // pressed in the very moment it is drawn, about one visit in thirty has no transition. Nobody is that quick
      const point = await page.eval(`(() => { const r = document.querySelectorAll('.band b')[${k}].getBoundingClientRect(); return { x: r.x + 20, y: r.y + 60 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point });
      await page.until(`location.pathname.endsWith('/${SIDES[k]}/') && ${STARTED}`);
      await page.until('"moved" in window');
      return page.eval('moved');
    };
    for (let i = 0; i < 8; i++) assert.equal(await press(i % 4), true, `${SIDES[i % 4]}, visit ${i + 1}`);
    await page.eval('history.back()');
    await page.until('document.querySelectorAll(".band").length === 4 && "moved" in window');
    assert.equal(await page.eval('moved'), true, 'and back');
    await page.until('[...document.querySelectorAll(".band")].every((band) => !band.style.viewTransitionName)');
    await wait(400);
    await page.eval('document.querySelector("#collection").click()');
    await page.until('location.hash === "#collection" && "moved" in window');
    assert.notEqual(await page.eval('moved'), true, 'the dial of the Collection stands elsewhere: nothing flies there');
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await press(1), false, 'with reduced motion');
    assert.deepEqual(page.errors.filter((text) => !/ERR_|Failed to load resource/.test(text)), []);
  },

  async 'without a connection every side opens, spins, picks and shows the Collection'({ site, visitor, stop, start }) {
    const page = await visitor.tab();
    await alone(page);
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const at of ['', ...SIDES.map((side) => `${side}/`)]) {
      await page.go(site.url + at);
      await page.until(COPIED);
      if (!at) continue;
      await page.until(STARTED);
      await spin(page);
      await page.until(WHOLE);
      await page.eval('localStorage.clear()'); // the Collection below begins empty
    }
    await stop();
    await page.offline(true);
    await page.go(site.url);
    await page.until('[...document.querySelectorAll(".band small")].filter((node) => /[0-9]/.test(node.textContent)).length === 4');
    await page.until('document.querySelector(".offline-note")?.offsetHeight > 20');
    assert.match(await page.eval('document.querySelector(".offline-note").textContent'), /No connection\. Videos need one/);
    /** The line about the connection covers nothing: what is at the top begins under it. */
    const clear = (what, where) => page.until(`document.querySelector('.offline-note').getBoundingClientRect().bottom <= document.querySelector('${what}').getBoundingClientRect().top`).catch(() => assert.fail(`${where}: the line covers ${what}`));
    await clear('header button', 'home');
    await clear('h1', 'home');
    const windows = [[320, 640], [768, 1024], [844, 390], [1440, 900], [390, 844]];
    const size = (width, height) => page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 });
    for (const [width, height] of windows) {
      await size(width, height);
      await clear('header button', `home at ${width}`);
      await clear('h1', `home at ${width}`);
      await page.until(`(() => { const [a, b] = ['header', 'h1'].map((s) => document.querySelector(s).getBoundingClientRect()); return a.bottom <= b.top || a.right <= b.left || b.bottom <= a.top; })()`).catch(() => assert.fail(`home at ${width}: the title and the links lie on each other`));
    }
    for (const side of SIDES) {
      await page.go(`${site.url}${side}/#roulette`);
      await page.until(STARTED);
      await page.until('document.querySelector(".offline-note")?.offsetHeight > 20');
      for (const [width, height] of windows) {
        await size(width, height);
        await clear('#musicOpen', `${side} at ${width}`);
        await clear('#tab-cup', `${side} at ${width}`);
      }
      assert.equal(await page.eval(LABEL), 'Spin');
      await page.eval(`${HUB}.click()`);
      await page.until(`${PLAYER} === 'No connection. Videos need one.'`, 40_000);
      await clear('.mode:not([hidden]) .player', side);
      assert.equal(await page.eval(LABEL), 'Spin again');
      assert.doesNotMatch(await page.eval('document.querySelector(".mode:not([hidden])").innerText'), /playing/i, `${side}: nothing is said to play`);
      await page.eval('document.querySelector("#tab-top100").click()');
      await page.until('document.querySelectorAll("#chart li").length >= 90');
      await page.until('document.querySelector("#chart img").style.visibility === "hidden"'); // its picture did not come
      assert.ok(await page.eval('document.querySelector("#chart .row-text").offsetWidth') > 100, `${side}: titles in the chart have their room`);
      await page.eval(`${HUB}.click()`);
      await page.until(`document.querySelector('#tResult').offsetHeight > 0 && ${PLAYER} === 'No connection. Videos need one.'`, 15_000);
      assert.match(await page.eval('document.querySelector("#topAnnounce").textContent'), /^No\. \d+, ./, `${side}: the song is announced`);
      await page.eval('document.querySelector("#tab-collection").click()');
      await page.until('document.querySelectorAll("#colWon > li").length === 1 && document.querySelector("#colCount").textContent === "1"');
      await page.eval('document.querySelector("#tab-cup").click()');
      await page.until('document.querySelectorAll(".cup-pair .cup-sleeve").length === 2');
    }
    await page.go(`${site.url}kpop`); // without the last slash, as people type it
    await page.until(`location.pathname.endsWith("/kpop/") && ${STARTED}`);
    assert.deepEqual(page.errors.filter((text) => !/ERR_|Failed to load resource/.test(text)), []);
    const missing = page.requests.filter((url) => url.startsWith(site.url) && !/build\.json|sw\.js/.test(url));
    assert.ok(missing.length > 50, 'the pages were loaded');

    await page.eval(`${HUB}.click()`);
    await page.until(`${PLAYER} === 'No connection. Videos need one.'`, 40_000);
    await start();
    await page.offline(false); // Chrome tells the page with an "online" event
    await page.until('document.querySelector(".offline-note").hidden');
    await page.until('document.querySelector(".top").getBoundingClientRect().top === 0 && document.querySelector("#musicOpen").getBoundingClientRect().top < 20'); // and the page takes its room back
    // The player tries again by itself. YouTube is out of reach here, so it now says what it says for any video that fails.
    await page.until(`/^This video can't play here\\..*Watch on YouTube$/.test(${PLAYER})`);
  },

  async 'a side that was opened but not played opens without a connection, and says what is missing'({ site, visitor, stop, start }) {
    const page = await visitor.tab(), text = (what) => page.eval(`document.querySelector('${what}').textContent`);
    await alone(page);
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.go(`${site.url}pop/#roulette`);
    await page.until(COPIED);
    await stop();
    await page.offline(true);
    await page.go(`${site.url}pop/#roulette`);
    await page.until(STARTED);
    await page.eval(`${HUB}.click()`);
    await page.until(`${LABEL} === 'Try again'`, 40_000);
    assert.match(await page.eval('document.querySelector("#roulette").innerText'), /The songs did not load\. Check the connection\./);
    await page.eval('document.querySelector("#tab-top100").click()');
    await page.until('document.querySelectorAll("#chart li").length >= 90');
    await page.eval('document.querySelector("#tab-collection").click()');
    await page.eval('document.querySelector("#collection .col-list input[type=search]").value = "love"; document.querySelector("#collection .col-list input[type=search]").dispatchEvent(new Event("input", { bubbles: true }))');
    await page.until('/The songs did not load\\. Check the connection, then try again/.test(document.querySelector("#collection").innerText)');
    await start();
    await page.offline(false);
    await page.eval(`[...document.querySelectorAll('#collection button')].find((button) => button.textContent === 'try again').click()`);
    await page.until('!/did not load|Getting the songs/.test(document.querySelector("#collection").innerText)');
    await page.eval('document.querySelector("#tab-roulette").click()');
    await page.until(`${LABEL} === 'Try again'`);
    await spin(page);
    assert.equal(await text('#hubLabel'), 'Spin again');
  },

  async 'without a connection the cup of the day, the ranking, the sets and the pictures are all there after a complete visit'({ site, visitor, stop }) {
    const page = await visitor.tab({ before: `{ const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.saved = this.download; else click.call(this); }; }` }); // a picture is not put on this computer
    const side = sideOf(dayOf()), storage = { kpop: 'kpop', pop: 'encore', anime: 'anime', bollywood: 'bolly' }[side];
    const { songs, artists } = collectible(JSON.parse(await readFile(path.join(root, `${side}/data/data.json`), 'utf8')), DECKS[side].pool);
    const all = new Map(songs.map((song) => [song.id, song])), { sets } = JSON.parse(await readFile(path.join(root, 'data/sets.json'), 'utf8'));
    const set = sets.find((one) => one.side === side && one.items.every(({ id }) => all.has(id) && ownerOf(all.get(id), artists))), song = all.get(set.items.at(-1).id);
    await alone(page);
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.go(site.url);
    await page.until(COPIED);
    await page.go(`${site.url}${side}/`);
    await page.until(COPIED);
    await page.until(STARTED);
    await spin(page);
    await page.until(WHOLE);
    await page.eval(`localStorage.removeItem('${storage}.collection.v1')`); // the song that came may be the one that is missing below
    // Four cups were played, half of them with songs from below the Top 100.
    await page.eval(`localStorage.setItem('${storage}.cup', ${JSON.stringify(cupsOf([...songs.slice(0, 12), ...songs.slice(-12)], 4))})`);
    await stop();
    await page.offline(true);

    await page.go(site.url);
    await page.until('!!document.querySelector("#today:not([hidden]) a")');
    await page.eval('document.querySelector("#today a").click()');
    await page.until(`location.pathname.endsWith('/${side}/') && document.querySelectorAll('.cup-pair .cup-sleeve strong').length === 2`);
    const picks = `JSON.parse(localStorage.getItem('${storage}.cup')).cups[0].picks.length`;
    for (let n = 0; n < 7; n++) await page.until(`(() => { const n = () => ${picks}; if (n() === ${n} && !document.querySelector('.won')) document.querySelector('.cup-pair .cup-sleeve').click(); return n() === ${n + 1}; })()`);
    await page.until('!!document.querySelector(".cup-result h2")?.getClientRects().length');
    assert.equal(await page.eval('document.querySelector(".cup-over").textContent'), 'Today’s champion');
    await page.eval('document.querySelector(".cup-save").click()');
    await page.until('window.saved');
    assert.equal(await page.eval('document.querySelector(".cup-said").textContent'), 'Picture saved.');

    // The sheet of the wheel and the one for friends came with the songs, though nobody opened them before.
    await page.go(`${site.url}${side}/?wheel#roulette`);
    await page.until('document.querySelector(".which")?.checkVisibility()');
    await page.eval('document.querySelector(".which").click()');
    await page.until('document.querySelector(".wheel-sheet")?.open && document.querySelectorAll(".wheel-names .name-btn").length > 20');
    await page.eval('document.querySelector(".wheel-together button").click()');
    await page.until('document.querySelector(".together-sheet")?.open');
    await page.eval(`{ const field = document.querySelector('.together-sheet .pick-search'); field.value = ${JSON.stringify(song.t.split(' (')[0])}; field.dispatchEvent(new Event('input', { bubbles: true })); }`);
    await page.until('document.querySelectorAll(".pick-found .row").length > 0');

    await page.go(`${site.url}${side}/?ranking#collection=ranking`);
    await page.until('document.querySelectorAll("#colRanking li").length > 4');
    await page.go(`${site.url}${side}/?set#collection=${encodeURIComponent(`t.${set.id}`)}`);
    await page.until('document.querySelector("#colItem")?.hidden === false');
    await page.eval(`[...document.querySelectorAll('#colRest .name-btn')].find((node) => node.textContent.startsWith(${JSON.stringify(song.t.split(' (')[0])})).click()`);
    await page.until(`!document.querySelector('#roulette').hidden && /^Choose /.test(document.querySelector('#hubLabel').textContent)`);
    assert.equal(await page.eval('document.querySelector("#tuner").getAttribute("aria-valuetext")'), ownerOf(song, artists).name);
    await page.eval('document.querySelector("#hub").click()');
    await page.until(`${PLAYER} === 'No connection. Videos need one.'`, 40_000);
    await page.eval('window.saved = null; document.querySelector(".mode:not([hidden]) .share").click()');
    await page.until('window.saved');
    await page.eval('window.saved = null; document.querySelector("#tab-collection").click()');
    await page.until('document.querySelector("#colPicture")?.hidden === false');
    await page.eval('document.querySelector("#colPicture").click()');
    await page.until('window.saved');
    await page.go(site.url);
    await page.until(`(() => { const [day] = Object.values(JSON.parse(localStorage.getItem('bias-roulette.daily.v1')).cups); return !!day.champion && document.querySelector('#today').textContent.includes(day.champion); })()`);
    assert.deepEqual(page.errors.filter((text) => !/ERR_|Failed to load resource/.test(text)), []);
  },

  async 'without a connection a side that was only opened plays the cup of the day and ranks its songs'({ site, visitor, stop }) {
    const page = await visitor.tab(), side = sideOf(dayOf()), storage = { kpop: 'kpop', pop: 'encore', anime: 'anime', bollywood: 'bolly' }[side];
    const { songs } = collectible(JSON.parse(await readFile(path.join(root, `${side}/data/data.json`), 'utf8')), DECKS[side].pool);
    await alone(page);
    await page.go(`${site.url}${side}/`);
    await page.until(COPIED);
    await page.eval(`localStorage.setItem('${storage}.cup', ${JSON.stringify(cupsOf(songs.slice(0, 24), 4))})`);
    await stop();
    await page.offline(true);
    await page.go(`${site.url}${side}/?today#cup=today`);
    await page.until('document.querySelectorAll(".cup-pair .cup-sleeve strong").length === 2');
    await page.go(`${site.url}${side}/?ranking#collection=ranking`);
    await page.until('document.querySelectorAll("#colRanking li").length > 4');
    // With songs from further down it needs all of them, and says so.
    await page.eval(`localStorage.setItem('${storage}.cup', ${JSON.stringify(cupsOf([...songs.slice(0, 12), ...songs.slice(-12)], 4))})`);
    await page.go(`${site.url}${side}/?more#collection=ranking`);
    await page.until('/^The songs did not load\\. Check the connection, then try again/.test(document.querySelector("#colNote")?.textContent ?? "")');
  },

  async 'links and cards from before the site had parts still lead to their songs'({ site, visitor }) {
    const { songs, artists } = collectible(JSON.parse(await readFile(path.join(root, 'kpop/data/data.json'), 'utf8')), DECKS.kpop.pool), deep = songs.filter((song) => song.o > 100);
    const page = await visitor.tab();
    await alone(page);
    const PAIR = '[...document.querySelectorAll(".cup-pair .cup-sleeve strong")].map((node) => node.textContent)', shows = '[...document.querySelectorAll(".cup-pair .cup-sleeve")].some((node) => node.getClientRects().length)';
    // A friend's cup of songs that this page has not loaded, one of them no longer there. The first match is the first two.
    const cup = encodeCup('song', createCup([codeOf('gone-gone-1'), ...deep.slice(-7).map((song) => codeOf(song.id))]));
    await page.go(`${site.url}kpop/#cup=${cup}`);
    await page.until(shows);
    await page.until(`${PAIR}.every(Boolean)`); // the titles stand there when the songs have come
    const pair = await page.eval(PAIR);
    assert.equal(pair[0], 'No longer in the deck');
    assert.ok(deep.slice(-7).some((song) => song.t.toLowerCase().startsWith(pair[1].toLowerCase().slice(0, 4))), `the other one is one of them: ${pair[1]}`);
    // A song's own page, and an artist's.
    const song = deep.at(-1);
    await page.go(`${site.url}kpop/?song#collection=${encodeURIComponent(`s.${song.id}`)}`);
    await page.until('!document.querySelector("#colItem").hidden');
    assert.equal(await page.eval('document.querySelector("#colItem .rows, #colItem h2") && !document.querySelector("#colItem").innerText.includes("undefined") && document.querySelector("#colItem").innerText.toLowerCase().includes(' + JSON.stringify(song.t.split(' (')[0].toLowerCase()) + ')'), true, 'the page names the song');
    await page.go(`${site.url}kpop/?artist#collection=${encodeURIComponent(`a.${artists[0].name}`)}`);
    await page.until(`!document.querySelector("#colItem").hidden && document.querySelector("#colItem h2").textContent.includes(${JSON.stringify(artists[0].name.split(' (')[0])})`);
    // Cards under the key of the very first K-pop page.
    await page.eval(`localStorage.clear(); localStorage.setItem('bias-roulette.collection', ${JSON.stringify(JSON.stringify({ idol: { [artists[0].name]: 2, Nobody: 1 }, song: { [`${song.by} | ${song.t}`]: 1 } }))})`);
    await page.go(`${site.url}kpop/?old#collection`);
    await page.until(STARTED);
    assert.deepEqual(await page.eval('JSON.parse(localStorage.getItem("kpop.collection.v1"))'), { a: [artists[0].name], s: [song.id] });
    assert.deepEqual(page.errors.filter((text) => !/ERR_|Failed to load resource/.test(text)), []);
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
    assert.ok(took > 3500 && took < atMost(20_000), `${took} ms`); // a busy machine adds seconds; the site itself would never answer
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
      if (!/^pop\/data\/start\./.test(rel ?? '')) return false;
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

/** These measure time: they run after the others, one by one. */
const timed = {
  async 'with 10,000 songs and 800 artists nothing keeps a slow phone waiting'({ site, visitor }) {
    const SOURCE = path.join(temp.folder, 'large-source');
    for (const [form, root] of [['built', large], ['npm start', SOURCE]]) for (const side of SIDES) {
      site.root = root;
      let longest = null, frames = Infinity;
      // Other programs use the same computer, so a wait has to come back in each of five runs to count.
      for (let run = 0; run < 5 && !(longest && Math.max(...Object.values(longest)) <= atMost(200) && frames < atMost(4)); run++) {
        const single = await chrome.visitor(), page = await single.tab({ before: WATCH_TASKS });
        await alone(page);
        await page.cdp('Emulation.setCPUThrottlingRate', { rate: 4 });
        await page.go(`${site.url}${side}/#roulette`);
        await page.until(STARTED);
        const now = await page.eval(STEPS);
        await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
        await page.eval('document.querySelector("#tab-roulette").click()');
        await wait(500);
        frames = Math.min(frames, await page.eval(FRAMES));
        await single.close();
        longest = Object.fromEntries(Object.entries(now).map(([step, ms]) => [step, Math.min(ms, longest?.[step] ?? ms)]));
      }
      console.log(`     ${side}, ${form}: longest task in ms ${JSON.stringify(longest)}, a picture of the dial ${frames.toFixed(1)} ms`);
      assert.ok(Math.max(...Object.values(longest)) <= atMost(200), `${side}, ${form}: ${JSON.stringify(longest)}`);
      assert.ok(frames < atMost(4), `${side}, ${form}: ${frames} ms for a picture of the dial`);
    }
  },
};

let failed = 0;
try {
  const named = (list) => Object.entries(list).filter(([name]) => name.includes(process.argv[2] ?? ''));
  const wanted = named(checks);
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
  for (const check of named(timed)) await run(check);
} finally {
  await chrome.close();
  await temp.remove();
}
console.log(failed ? `${failed} failed` : 'Offline and update check passed.');
process.exitCode = failed ? 1 : 0;
