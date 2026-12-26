// Takes the pictures of the game for the README, from a fresh build, with Chrome:
//   node scripts/screenshots.mjs [folder, docs/screenshots] [--dark] [--only part-of-a-name]
// Six screens, each as a phone (390 x 844, twice as sharp) and as a desktop window (1440 x 900): home, spin, landing,
// watch, cup, collection. No photo of a person and no still of a video is in them: names stand where photos would be, and
// every video has a drawn stand-in. Nothing is asked of another site. The dice are loaded, so the same lists give the same
// pictures.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launch, wait } from './pwa/chrome.mjs';
import { root, temporary } from './pwa/copy-source.mjs';
import { servePages } from './pwa/preview.mjs';
import { buildSite } from './pwa/site.mjs';

const args = process.argv.slice(2), dark = args.includes('--dark'), at = args.indexOf('--only');
const only = at < 0 ? '' : args.splice(at, 2)[1] ?? '';
const folder = path.resolve(root, args.find((arg) => !arg.startsWith('--')) ?? 'docs/screenshots');
const WINDOWS = { phone: { width: 390, height: 844, scale: 2 }, desktop: { width: 1440, height: 900, scale: 1 } };

/** A dial and its pointer in greys, another turn and tone for each video. */
function standIn(address) {
  let sum = 7;
  for (const letter of address) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  const tone = 26 + sum % 5 * 5, turn = sum % 60 - 30, x = 80 + sum % 4 * 55;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 320 180"><path fill="hsl(210 6% ${tone}%)" d="M0 0h320v180H0z"/>
    <circle cx="${x}" cy="230" r="150" fill="hsl(210 6% ${tone + 12}%)"/><circle cx="${x}" cy="230" r="92" fill="hsl(210 6% ${tone + 26}%)"/>
    <path transform="rotate(${turn} ${x} 230)" fill="hsl(210 8% 84%)" d="M${x - 2} 66h4v36h-4z"/></svg>`;
}

/** In the page, before its own scripts: loaded dice, and a player that shows its stand-in. */
const BEFORE = `(() => {
  let seed = 20;
  Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  window.YT = { Player: class {
    constructor(mount, { events, videoId }) {
      Object.assign(this, { events, state: -1, frame: Object.assign(new Image(), { src: 'https://i.ytimg.com/vi/' + videoId + '/mqdefault.jpg', alt: '' }) });
      Object.assign(this.frame.style, { width: '100%', height: '100%', objectFit: 'cover', display: 'block' });
      mount.replaceWith(this.frame);
      queueMicrotask(() => events.onReady({ target: this }));
    }
    playVideo() { this.state = 1; this.events.onStateChange({ target: this, data: 1 }); }
    pauseVideo() { this.state = 2; }
    stopVideo() {}
    destroy() { this.frame.remove(); }
    getPlayerState() { return this.state; }
  } };
})()`;

const HUB = '!document.querySelector("#hub").disabled', TEXT = (selector) => `[...document.querySelectorAll('${selector}')].some((node) => node.checkVisibility() && node.textContent.trim())`;
const press = (page) => page.eval('document.querySelector("#hub").click()');
/** A collection of a while: every fourth artist, and the first songs. */
const collect = (side, storage) => `(async () => {
  const { artists, songs } = await (await fetch('${side}/data/data.json')).json();
  localStorage.setItem('${storage}.collection.v1', JSON.stringify({ a: artists.filter((_, i) => i % 4 === 0).map((a) => a.name), s: songs.slice(0, 90).map((s) => s.id) }));
})()`;

const SCREENS = {
  async home(page, url) { await page.go(url); await page.until(TEXT('.band .count')); },
  async spin(page, url) { await page.go(`${url}kpop/#roulette`); await page.until(`${HUB} && ${TEXT('.hint')}`); },
  async landing(page, url) { await page.go(`${url}pop/#roulette`); await page.until(`${HUB} && ${TEXT('.hint')}`); await press(page); await page.until('document.querySelector(".readout.landed")'); },
  async watch(page, url) { await SCREENS.landing(page, url); await page.until('document.querySelector(".watch:not([hidden]) .player img")?.complete'); },
  async cup(page, url) { await page.go(`${url}anime/#cup`); await page.until(`${HUB} && ${TEXT('.cup-pair')}`); },
  async collection(page, url) { await page.go(url); await page.eval(collect('bollywood', 'bolly')); await page.go(`${url}bollywood/#collection`); await page.until(TEXT('#collection li')); },
};
const SETTLED = 'document.fonts.status === "loaded" && [...document.images].every((image) => image.complete || !image.checkVisibility()) && document.getAnimations().every((motion) => motion.playState !== "running")';

const temp = await temporary(), output = path.join(temp.folder, 'site');
await buildSite({ root, output, worker: false });
const site = await servePages({ root: output }), chrome = await launch(), strangers = new Set();
site.reply = async (file, response) => { // no photos: the page goes on with names, as it does for an artist without one
  const [, part] = /\/data\/(photos|artists)\b.*\.json$/.exec(file ?? '') ?? [];
  if (!part) return false;
  const { photo, ...songs } = part === 'artists' ? JSON.parse(await readFile(path.join(output, file), 'utf8')) : {};
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(songs));
  return true;
};
try {
  await mkdir(folder, { recursive: true });
  for (const [name, open] of Object.entries(SCREENS)) {
    for (const [window, size] of Object.entries(WINDOWS)) {
      const file = `${name}-${window}${dark ? '-dark' : ''}.png`;
      if (!file.includes(only)) continue;
      const visitor = await chrome.visitor(), page = await visitor.tab({ ...size, before: BEFORE });
      page.heard = (method, { requestId, request }) => {
        if (method !== 'Fetch.requestPaused') return;
        const { hostname } = new URL(request.url), still = hostname === 'i.ytimg.com';
        if (!still) strangers.add(hostname);
        page.cdp(...(still ? ['Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(standIn(request.url)).toString('base64'),
          responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }, { name: 'Access-Control-Allow-Origin', value: '*' }] }]
          : ['Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }])).catch(() => {}); // the page may be gone by now
      };
      await page.cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
      await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      await open(page, site.url);
      await page.until(SETTLED);
      await wait(150); // the dial is drawn with the next picture
      const picture = await page.shot();
      await writeFile(path.join(folder, file), picture);
      console.log(`${file}, ${Math.round(picture.length / 1024)} KB`);
      if (page.errors.length) throw new Error(`${file}: ${page.errors.join('\n')}`);
      await visitor.close();
    }
  }
  if (strangers.size) throw new Error(`The pages asked ${[...strangers].join(', ')}: a picture may lack something`);
} finally { await chrome.close(); await site.close(); await temp.remove(); }
