// Finds another photo for every artist whose photo is too heavy to come before the first video.   npm run photos:lighter
//
// Wikimedia sends a PNG as a PNG, five times as heavy as a JPEG of the same size. Another Wikipedia often shows the same
// person on a JPEG. So this asks Wikidata and the other Wikipedias which picture they have, and takes the one that most of
// them show, if its licence is a free one and it is light enough (npm run photos).
//
//   data/lighter-photos.json   "File:Heavy.png": "File:Light.jpg", or null where nothing was found. Edit it to choose by hand.
//
// It changes the three portraits.json. Run it after one of them was made anew: what is in the list is not looked for again.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lightest } from './photo-weights.mjs';
import { photoAuthor } from './photo-author.mjs';
import { safeFetch } from './safe-fetch.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), at = (file) => path.join(root, file);
const LANGUAGES = ['ko', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'it', 'id', 'vi', 'th', 'ru', 'ar', 'hi', 'tr', 'pl', 'ms', 'simple'];
const UA = 'BiasRoulette-photos/1.0 (static fan site; contact via repository)';
const wait = (ms) => new Promise((done) => setTimeout(done, ms)), strip = (html = '') => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
/** "https://.../File:A_B.png", "A B.png" and "File:A_B.png" are one file. */
export const fileOf = (name) => `File:${decodeURIComponent(name.split('/File:').at(-1)).replace(/^File:/, '').replaceAll('_', ' ')}`;

/** The pictures of a person that could take the place of the heavy one, best first. seen: [file, file, ...], one for each place that shows it. */
export function rank(seen, heavy) {
  const count = new Map();
  for (const file of seen.map(fileOf)) if (file !== fileOf(heavy) && /\.jpe?g$/i.test(file) && !/signature|autograph|logo|wordmark|cover|poster|wax|tussauds/i.test(file)) count.set(file, (count.get(file) ?? 0) + 1);
  const year = (file) => Math.max(0, ...[...file.matchAll(/(?<!\d)(20[0-2]\d)|(?<!\d)([12]\d)[01]\d[0-3]\d(?!\d)/g)].map(([, full, short]) => Number(full ?? `20${short}`)));
  return [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || year(b) - year(a) || (a < b ? -1 : 1));
}

let last = 0;
async function ask(host, query) {
  for (let attempt = 0; ; attempt++) {
    await wait(Math.max(0, last + 6200 - Date.now())); // what Wikipedia allows a visitor without an account
    last = Date.now();
    const answer = await safeFetch(`https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', ...query })}`, { hosts: [host], headers: { 'User-Agent': UA } });
    if (answer.ok) return answer.json();
    if (attempt === 3) throw new Error(`${answer.status} from ${host}`);
    await wait(60000 * (attempt + 1));
  }
}

/** people: [{ name, article }] -> Map(article -> [files], one for each Wikipedia that shows it, and Wikidata) */
async function shown(people) {
  const found = new Map(people.map(({ article }) => [article, []])), titles = new Map(LANGUAGES.map((language) => [language, new Map()]));
  for (const part of chunks([...found.keys()], 50)) {
    const { entities } = await ask('www.wikidata.org', { action: 'wbgetentities', sites: 'enwiki', titles: part.join('|'), props: 'claims|sitelinks' });
    for (const { sitelinks, claims } of Object.values(entities ?? {})) {
      const article = sitelinks?.enwiki?.title, list = found.get(article);
      if (!list) continue;
      for (const claim of claims?.P18 ?? []) if (claim.mainsnak.datavalue) list.push(claim.mainsnak.datavalue.value);
      for (const [language, map] of titles) if (sitelinks[`${language}wiki`]) map.set(sitelinks[`${language}wiki`].title, article);
    }
  }
  for (const [language, map] of titles) for (const part of chunks([...map.keys()], 50)) {
    const { query } = await ask(`${language}.wikipedia.org`, { action: 'query', prop: 'pageimages', piprop: 'name', pilimit: '50', titles: part.join('|') });
    for (const page of query?.pages ?? []) if (page.pageimage && map.has(page.title)) found.get(map.get(page.title)).push(page.pageimage);
  }
  return found;
}

/** files -> Map(file -> { img, page, author, license }), of those on Commons with a free licence. */
async function details(files) {
  const found = new Map();
  for (const part of chunks([...new Set(files)], 50)) {
    const { query } = await ask('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata|size', iiurlwidth: '500', titles: part.join('|') });
    for (const { title, imageinfo: [image] = [] } of query?.pages ?? []) {
      const license = strip(image?.extmetadata?.LicenseShortName?.value), author = photoAuthor(strip(image?.extmetadata?.Artist?.value));
      if (!image || !author || !/^(CC|Public domain|KOGL Type 1|No restrictions)/i.test(license) || Math.min(image.width, image.height) < 300 || image.width > image.height * 1.6) continue;
      found.set(title, { img: (image.thumburl ?? image.url).split('?')[0], page: image.descriptionurl, author, license });
    }
  }
  return found;
}

async function main() {
  const read = async (file, none) => JSON.parse(await readFile(at(file), 'utf8').catch((error) => { if (none) return none; throw error; }));
  const weights = await read('data/photo-weights.json'), chosen = await read('data/lighter-photos.json', '{}');
  const sides = { kpop: 'data/portraits.json', pop: 'pop/data/portraits.json', bollywood: 'bollywood/data/portraits.json' };
  const portraits = Object.fromEntries(await Promise.all(Object.entries(sides).map(async ([side, file]) => [side, await read(file)])));
  const { ALL } = await import('../pop/scripts/roster.mjs'), articles = { pop: new Map(ALL.map((one) => [one.name, one.wiki])), bollywood: new Map([['Kareena Kapoor Khan', 'Kareena Kapoor']]) };
  const all = Object.entries(portraits).flatMap(([side, people]) => Object.entries(people).filter(([, photo]) => !photo.mv)
    .map(([name, photo]) => ({ side, name, photo, file: fileOf(photo.file), article: (photo.article ?? articles[side].get(name) ?? name).replaceAll('_', ' ') })));
  const known = new Map(Object.entries(weights).map(([file, weight]) => [fileOf(file), weight]));
  const search = all.filter(({ file }) => known.get(file) === null && !(file in chosen)), used = new Set(all.map(({ file }) => file));
  if (search.length) {
    const seen = await shown(search), ranked = new Map(search.map(({ file, article }) => [file, rank(seen.get(article), file)]));
    const about = await details([...ranked.values()].flat());
    for (const { name, file } of search) {
      chosen[file] = null;
      for (const other of ranked.get(file)) {
        if (used.has(other) || !about.has(other) || !await lightest(about.get(other).img)) continue;
        chosen[file] = other; used.add(other); break;
      }
      console.log(`${name}: ${chosen[file] ?? `nothing among ${ranked.get(file).length}`}`);
    }
    await writeFile(at('data/lighter-photos.json'), `${JSON.stringify(chosen, null, 1)}\n`);
  }
  const change = all.filter(({ file }) => chosen[file]), about = await details(change.map(({ file }) => chosen[file]));
  for (const { side, name, photo, file } of change) {
    const light = about.get(chosen[file]);
    if (!light) { console.warn(`${name}: ${chosen[file]} is not to be had`); continue; }
    const { img, page, author, license } = light; // the K-pop file has other names for the same things
    Object.assign(photo, side === 'kpop' ? { src: img, file: page, author, license } : { img, file: chosen[file], page, author, license });
  }
  await writeFile(at(sides.kpop), `${JSON.stringify(portraits.kpop, null, 1)}\n`);
  await writeFile(at(sides.pop), JSON.stringify(portraits.pop));
  await writeFile(at(sides.bollywood), JSON.stringify(portraits.bollywood));
  console.log(`${change.length} photos changed, ${Object.values(chosen).filter((one) => !one).length} stay as they are. Now: npm run data:kpop, then npm run photos.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main().catch((error) => { console.error(error.stack); process.exitCode = 1; });
