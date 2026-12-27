// Asks Wikimedia how much the photos of artists weigh: data/photo-weights.json.   npm run photos [-- --fresh]
//
// The first photo a visitor sees comes before the first video, and has to fit under the limit of a first visit together
// with the page (scripts/pwa/weigh.mjs). So for every photo this looks for the largest size that is light enough, and
// the build writes that size beside it. Run it when a portraits.json has changed; `npm run check:data` says when.
//
//   "File:Name.jpg": [330, 36]   330 pixels wide, 36 KB
//   "File:Name.jpg": [0, 41]     the photo as portraits.json has it, 41 KB
//   "File:Name.png": null        too heavy in every size worth showing. The songs of the artist stand there until a video played.
//
// It reads the headers only. --fresh asks again for the ones that are known.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECKS } from '../pop/src/deck.js';
import { photoAt } from '../src/validation.js';
import { PHOTO_LIMIT } from './pwa/weigh.mjs';
import { safeFetch } from './safe-fetch.mjs';

/** Widths that Wikimedia keeps ready. The next one, 250, is a blur at the size of the page, and the song titles look better. */
const WIDTHS = [500, 330];
const HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];
const UA = 'BiasRoulette-photos/1.0 (static fan site; contact via repository)';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** KB of a picture, or null when there is none at this address: a photo is not made larger than it is. */
export async function weight(address, { pause = 1000, fetchImpl = (url, options) => fetch(url, { ...options, method: 'HEAD' }) } = {}) {
  for (let attempt = 0; ; attempt++) {
    await wait(pause);
    // The browser may get a smaller WebP of it. This asks for the file as it is, so the number is the most it can be.
    const response = await safeFetch(address, { hosts: HOSTS, headers: { 'User-Agent': UA, Accept: 'image/jpeg,image/png' }, fetchImpl }).catch((problem) => { if (attempt < 5) return null; throw problem; });
    // Asked too often, or a size that Wikimedia has yet to make.
    if (!response || (response.status === 429 && attempt < 5)) { await wait(pause * 40 * (attempt + 1)); continue; }
    if (response.status === 400 || response.status === 404) return null;
    if (!response.ok) throw new Error(`${response.status} for ${address}`);
    const bytes = Number(response.headers.get('content-length'));
    if (!bytes) throw new Error(`No size for ${address}`);
    return bytes / 1024;
  }
}

/** The largest size of a photo that is light enough: [width, KB], or null. */
export async function lightest(img, options) {
  for (const width of WIDTHS) {
    const kb = await weight(photoAt(img, width), options);
    if (kb !== null && kb <= PHOTO_LIMIT) return [width, Math.ceil(kb)];
    // No such size: the photo itself is smaller.
    if (kb === null && width === WIDTHS[0]) { const own = await weight(img, options); if (own !== null && own <= PHOTO_LIMIT) return [0, Math.ceil(own)]; }
  }
  return null;
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), at = path.join(root, 'data/photo-weights.json');
  const known = process.argv.includes('--fresh') ? {} : JSON.parse(await readFile(at, 'utf8').catch(() => '{}')), photos = new Map();
  for (const side of Object.keys(DECKS)) {
    for (const { file, img, mv } of Object.values(JSON.parse(await readFile(path.join(root, side, 'data/portraits.json'), 'utf8')))) if (!mv) photos.set(file, img);
  }
  const found = {}, save = () => writeFile(at, `{\n${Object.keys(found).sort().map((file) => `${JSON.stringify(file)}: ${JSON.stringify(found[file])}`).join(',\n')}\n}\n`);
  let asked = 0;
  for (const [file, img] of photos) {
    if (file in known) { found[file] = known[file]; continue; }
    found[file] = await lightest(img);
    if (++asked % 25 === 0) { console.log(`${asked} asked`); await writeFile(at, JSON.stringify({ ...known, ...found })); } // so that a run that is cut off goes on where it was
  }
  await save();
  const heavy = Object.values(found).filter((one) => !one).length;
  console.log(`${photos.size} photos, ${asked} of them new. ${heavy} are too heavy to come before the first video.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
