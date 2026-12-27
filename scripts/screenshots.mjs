// Takes the pictures of the game that README.md shows, from a fresh build, with Chrome:
//   npm run pictures                             # all of them, light and dark, into docs/pictures
//   npm run pictures -- FOLDER --only part       # some of them, into another folder
//
// The dice are loaded, so the same songs give the same pictures. The photos of artists come from Wikimedia Commons, as in the
// game; only photos that ask for nothing but a credit are taken, and README.md names them between <!-- photos --> and <!-- -->.
// A still of a video belongs to its owner, so a drawn dial stands in for each of them, and YouTube is not asked for anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launch, wait } from './pwa/chrome.mjs';
import { root, temporary } from './pwa/copy-source.mjs';
import { servePages } from './pwa/preview.mjs';
import { buildSite } from './pwa/site.mjs';

const args = process.argv.slice(2), at = args.indexOf('--only');
const only = at < 0 ? '' : args.splice(at, 2)[1] ?? '';
const folder = path.resolve(root, args[0] ?? 'docs/pictures'), forReadme = !args[0] && !only;
const PHONE = { width: 390, height: 844, scale: 2 }, DESKTOP = { width: 1280, height: 720, scale: 1.5 };

/** A dial and its pointer, another turn and colour for each video. */
function standIn(address) {
  let sum = 7;
  for (const letter of address) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  const hue = sum % 360, turn = sum % 60 - 30, x = 80 + sum % 4 * 55;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 320 180"><path fill="hsl(${hue} 32% 30%)" d="M0 0h320v180H0z"/>
    <circle cx="${x}" cy="230" r="150" fill="hsl(${hue} 32% 42%)"/><circle cx="${x}" cy="230" r="92" fill="hsl(${hue} 34% 56%)"/>
    <path transform="rotate(${turn} ${x} 230)" fill="hsl(${hue} 30% 90%)" d="M${x - 2} 66h4v36h-4z"/></svg>`;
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
const POINTER = 'document.querySelector("#tuner").getAttribute("aria-valuetext")';
/** A collection of a while: every fourth artist, the first songs and some whole sets. The sets are shown, because each photo of an artist would need a credit. */
const collect = (side, storage) => `(async () => {
  const load = async (file) => (await fetch(file)).json(), { artists, songs } = await load('${side}/data/data.json');
  const done = (await load('data/sets.json')).sets.filter((set) => set.side === '${side}').slice(1, 4).flatMap((set) => set.items.map((item) => item.id));
  localStorage.setItem('${storage}.collection.v1', JSON.stringify({ a: artists.filter((_, i) => i % 4 === 0).map((a) => a.name), s: [...new Set([...done, ...songs.slice(0, 90).map((s) => s.id)])] }));
})()`;

/** The artist on the first picture. Their photo has to be under a licence that asks for a credit and no more, and light enough to come before the first video. */
const STAR = { side: 'pop', name: 'Lady Gaga' };
const SCREENS = {
  async artist(page, url) {
    await page.go(`${url}${STAR.side}/#roulette`);
    await page.until(`${HUB} && ${TEXT('.hint')}`);
    const name = JSON.stringify(STAR.name);
    await page.eval(`(() => { const tuner = document.querySelector('#tuner'); for (let i = +tuner.getAttribute('aria-valuemax'); i > 0 && ${POINTER} !== ${name}; i--) tuner.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`);
    if (await page.eval(POINTER) !== STAR.name) throw new Error(`${STAR.name} is not on the dial`);
    await page.eval('document.querySelector(".take").click()');
    await page.until('document.querySelector(".readout.landed") && document.querySelector("figcaption")?.checkVisibility()');
    // The song follows after a second. It waits for the picture.
    await page.eval('(() => { const id = setTimeout(() => {}); for (let i = 0; i <= id; i++) clearTimeout(i); })()');
  },
  async home(page, url) { await page.go(url); await page.until(TEXT('.band .count')); },
  async spin(page, url) { await page.go(`${url}kpop/#roulette`); await page.until(`${HUB} && ${TEXT('.hint')}`); },
  async cup(page, url) { await page.go(`${url}anime/#cup`); await page.until(`${HUB} && ${TEXT('.cup-pair')}`); },
  async top100(page, url) { await page.go(`${url}kpop/#top100`); await page.until(TEXT('#chart li')); },
  async collection(page, url) { await page.go(url); await page.eval(collect('bollywood', 'bolly')); await page.go(`${url}bollywood/#collection=sets`); await page.until(TEXT('#collection li')); await wait(500); await page.until('!document.querySelector(".toast")'); },
};
const PICTURES = [['artist', DESKTOP], ['home', PHONE], ['spin', PHONE], ['cup', PHONE], ['top100', PHONE], ['collection', PHONE]];
const SETTLED = 'document.fonts.status === "loaded" && [...document.images].every((image) => image.complete || !image.checkVisibility() || image.getBoundingClientRect().top > innerHeight) && document.getAnimations().every((motion) => motion.playState !== "running")';

const portrait = JSON.parse(await readFile(path.join(root, `${STAR.side}/data/portraits.json`), 'utf8'))[STAR.name];
if (!/^(?:CC BY(?: \d\.\d)?|CC0|Public domain)$/.test(portrait?.license ?? '')) throw new Error(`The photo of ${STAR.name} is under "${portrait?.license}". Choose another artist: STAR in scripts/screenshots.mjs`);
if (!JSON.parse(await readFile(path.join(root, 'data/photo-weights.json'), 'utf8'))[portrait.file]) throw new Error(`The photo of ${STAR.name} is too heavy to be there before the first video, or not weighed yet (npm run photos). Choose another artist: STAR in scripts/screenshots.mjs`);

const temp = await temporary(), output = path.join(temp.folder, 'site');
await buildSite({ root, output, worker: false });
const site = await servePages({ root: output }), chrome = await launch(), strangers = new Set();
let shown = ''; // the picture that is being taken
site.reply = async (file, response) => { // photos only where one is credited: elsewhere the page goes on with names, as it does for an artist without one
  const [, part] = /\/data\/(photos|artists)\b.*\.json$/.exec(file ?? '') ?? [];
  if (!part || shown === 'artist') return false;
  const { photo, ...songs } = part === 'artists' ? JSON.parse(await readFile(path.join(output, file), 'utf8')) : {};
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(songs));
  return true;
};
try {
  await mkdir(folder, { recursive: true });
  let all = 0;
  for (const [name, size] of PICTURES) {
    for (const look of ['light', 'dark']) {
      const file = `${name}-${look}.webp`;
      if (!file.includes(only)) continue;
      shown = name;
      const visitor = await chrome.visitor(), page = await visitor.tab({ ...size, before: BEFORE });
      page.heard = (method, { requestId, request }) => {
        if (method !== 'Fetch.requestPaused') return;
        const { hostname } = new URL(request.url), still = hostname === 'i.ytimg.com', photo = name === 'artist' && hostname.endsWith('.wikimedia.org');
        if (!still && !photo) strangers.add(hostname);
        page.cdp(...(photo ? ['Fetch.continueRequest', { requestId }] : still ? ['Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(standIn(request.url)).toString('base64'),
          responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }, { name: 'Access-Control-Allow-Origin', value: '*' }] }]
          : ['Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }])).catch(() => {}); // the page may be gone by now
      };
      await page.cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
      await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: look }] });
      await SCREENS[name](page, site.url);
      await page.until(SETTLED);
      await wait(150); // the dial is drawn with the next picture
      const picture = await page.shot({ format: 'webp', quality: 84 });
      await writeFile(path.join(folder, file), picture);
      all += picture.length;
      console.log(`${file}, ${Math.round(picture.length / 1024)} KB`);
      if (page.errors.length) throw new Error(`${file}: ${page.errors.join('\n')}`);
      await visitor.close();
    }
  }
  console.log(`Together ${Math.round(all / 1024)} KB, in ${path.relative(root, folder) || folder}`);
  if (strangers.size) throw new Error(`The pages asked ${[...strangers].join(', ')}: a picture may lack something`);
  if (forReadme) {
    const readme = path.join(root, 'README.md'), text = await readFile(readme, 'utf8'), place = /(<!-- photos -->).*?(<!-- -->)/;
    if (!place.test(text)) throw new Error('README.md has no place for the credit of the photo: <!-- photos --><!-- -->');
    await writeFile(readme, text.replace(place, (_, open, close) => `${open}Photo of ${STAR.name}: [${portrait.author}](${encodeURI(decodeURI(portrait.page)).replace(/[()]/g, escape)}), ${portrait.license}, cropped${close}`));
  }
} finally { await chrome.close(); await site.close(); await temp.remove(); }
