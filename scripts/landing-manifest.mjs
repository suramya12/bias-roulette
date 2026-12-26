// Writes data/landing.json, the two numbers under each name on the home page, and the same numbers into README.md,
// between <!-- kpop --> and <!-- -->.
//   npm run landing
// The counts come from each side's engine data through pop/src/deck.js, the same rules the
// pages use, so the hub, the wheel ("All N idols are on the wheel") and the Collection agree.
import { readFile, writeFile } from 'node:fs/promises';
import { DECKS, collectible } from '../pop/src/deck.js';

const readJson = async (path) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
const format = new Intl.NumberFormat('en');
const count = (n, noun) => `${format.format(n)} ${noun}${n === 1 ? '' : 's'}`;

const manifest = {};
for (const [side, deck] of Object.entries(DECKS)) {
  const data = await readJson(`${side}/data/data.json`);
  const { artists, songs } = collectible(data, deck.pool);
  if (!artists.length || !songs.length) throw new Error(`There is nothing to play on ${side}`);
  manifest[side] = { stats: [count(artists.length, deck.noun), count(songs.length, 'song')] };
}

const json = JSON.stringify(manifest) + '\n';
const bytes = Buffer.byteLength(json);
if (bytes >= 5000) throw new Error(`Landing manifest is too large (${bytes} bytes)`);
await writeFile(new URL('../data/landing.json', import.meta.url), json);
const readme = new URL('../README.md', import.meta.url);
let text = await readFile(readme, 'utf8');
for (const [side, { stats }] of Object.entries(manifest)) {
  const place = new RegExp(`(<!-- ${side} -->).*?(<!-- -->)`);
  if (!place.test(text)) throw new Error(`README.md has no place for the numbers of ${side}: <!-- ${side} --><!-- -->`);
  text = text.replace(place, `$1${stats.join(', ')}$2`);
}
await writeFile(readme, text);
console.log(`Wrote data/landing.json (${bytes} bytes) and the numbers in README.md.`);
