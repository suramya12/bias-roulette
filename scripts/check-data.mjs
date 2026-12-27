// Is the data of the four sides fit to be published?   npm run check:data
// It asks nothing of the internet. A line that begins with a side names what to mend; the last line sums up.
//
// What must be true, on every side:
//   videos   an id has the form of a YouTube id, and no two songs share one
//   titles   a title is the name of the song: no "(Official Video)", no "M/V", no name of a channel
//   names    every song that can be won says whose it is, and everybody on the dial has a name of their own and a song;
//            a singer or a star has a letter in their name, and no name has half a pair of brackets
//   photos   an address the page may load, the name of the maker, the licence and a page to look it up, and how much it weighs (npm run photos)
//   sets     every song of every set can be won, so every set can be finished
//   cards    nothing that could be won in the last release is gone: somebody has it in the Collection
//   counts   data/landing.json, which the home page shows, has the numbers of today (npm run landing)
//   weight   a visitor loads at most 260 KB up to the first video, the photo of the artist included: with this data, and with 10,000 songs of 800 artists
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECKS, collectible } from '../pop/src/deck.js';
import { CREDIT_HOSTS, IMAGE_HOSTS, safeUrl } from '../src/validation.js';
import { copySource, root, temporary } from './pwa/copy-source.mjs';
import { LARGE, grown } from './pwa/large.mjs';
import { buildFiles } from './pwa/site.mjs';
import { LIMIT, PHOTO_LIMIT, weigh } from './pwa/weigh.mjs';

const VIDEO = /^[\w-]{11}$/;
/** What uploaders put around the name of a song. "Video Games" and "Official Girl" are songs; "(Official Song UEFA EURO 2016)" is part of one. */
const WRAPPING = [
  /\bofficial\s+(?:\w+\s+)?(?:music\s+|lyrics?\s+|hd\s+|4k\s+)?(?:video|audio|mv|m\/v|visuali[sz]er|teaser|trailer)\b/i,
  /\bM\/V\b/, /[([\s]MV[)\]]?$/, /[([](?:[^)\]]*\s)?(?:music|lyrics?|lyrical|full|dance|performance|video)\s+(?:video|song|clip)[^)\]]*[)\]]/i,
  /[([](?:official|audio|video|lyrics?|lyrical|visuali[sz]er|HD|HQ|4K)[)\]]/i, /\bfull\s+(?:video|audio)\b/i,
  /[([|]\s*official\s+(?:song|track|music|performance|clip)\s*(?:[)\]|]|$)/i, /\blyric(?:s|al)?\s+video\b/i, /(?:\||\s[-–—])\s*(?:music|dance|performance)\s+video\b/i,
];
/** Channels that sign their titles. A name an artist could have too is not here. */
const CHANNEL = /VEVO\b|\s-\sTopic$|\b(?:T-Series|YRF|Zee Music(?: Company)?|Sony Music(?: \w+)?|Universal Music(?: \w+)?|Warner Music(?: \w+)?|Tips (?:Official|Films|Music)|Saregama|Eros Now(?: Music)?|Speed Records|HYBE LABELS|SMTOWN|1theK|JYP Entertainment|YG Entertainment|Stone Music(?: Entertainment)?|Crunchyroll|Aniplex)\b/i;

const CLOSES = { ')': '(', ']': '[', '}': '{' };
/** Is every bracket in this text one of a pair? */
function paired(text) {
  const open = [];
  for (const c of text) {
    if (Object.values(CLOSES).includes(c)) open.push(c);
    else if (c in CLOSES && open.pop() !== CLOSES[c]) return false;
  }
  return !open.length;
}
/** What is left of a list of names that was cut in the wrong place. people: a person has a letter in their name, and a group may be called 22/7. */
const isName = (text, people) => typeof text === 'string' && (people ? /\p{L}/u : /[\p{L}\p{N}]/u).test(text) && paired(text);

/** What is wrong with a side. -> { problems, notes }: a problem has to be mended, a note is worth knowing. weights: of data/photo-weights.json. */
export function checkSide(side, data, portraits, before = { artists: [], songs: '' }, gone = {}, weights = {}) {
  const problems = [], notes = [], say = (...parts) => problems.push(parts.join(' '));
  for (const artist of data.artists.filter((a) => !Array.isArray(a.songs))) say('names:', artist.name, 'has no list of songs');
  data = { ...data, artists: data.artists.map((a) => (Array.isArray(a.songs) ? a : { ...a, songs: [] })) };
  const { artists, songs } = collectible(data, DECKS[side].pool), winnable = new Set(songs.map((s) => s.id)), names = new Set(artists.map((a) => a.name));
  const seen = new Map();
  for (const song of data.songs) {
    const which = `"${song.t}" (${song.id})`;
    if (!VIDEO.test(song.id ?? '')) say('videos:', which, 'has no id of a video');
    if (seen.has(song.id)) say('videos:', which, `is there twice, also as "${seen.get(song.id)}"`);
    seen.set(song.id, song.t);
    if (!song.t?.trim()) say('titles:', song.id, 'has none');
    else if (WRAPPING.some((words) => words.test(song.t))) say('titles:', which, 'still says what kind of video it is');
    else if (CHANNEL.test(song.t)) say('titles:', which, 'has the name of a channel in it');
    if (winnable.has(song.id) && ![song.by, song.singers?.join(''), song.film].some((text) => text?.trim())) say('names:', which, 'does not say whose it is');
  }
  const odd = new Map(); // a name that is none -> the songs that have it
  for (const song of data.songs) {
    const wrong = [...[...(song.singers ?? []), ...(song.stars ?? [])].filter((name) => !isName(name, true)), ...[song.by].filter((name) => name && !isName(name))];
    for (const name of new Set(wrong)) odd.set(name, [...(odd.get(name) ?? []), song.id]);
  }
  for (const [name, [first, ...more]] of odd) say('names:', JSON.stringify(name), 'is no name:', first, ...(more.length ? [`and ${more.length} more`] : []));
  for (const { name } of data.artists) if (!isName(name)) say('names: somebody on the list is called', JSON.stringify(name));
  const twice = data.artists.map((a) => a.name).filter((name, i, all) => all.indexOf(name) !== i);
  for (const name of new Set(twice)) say('names:', name, 'is there twice');
  const known = new Set(data.artists.map((a) => a.name));
  for (const artist of data.artists) for (const id of artist.songs) if (!seen.has(id)) say('names:', artist.name, 'has a song that is not in the list:', id);
  if (new Set(data.songs.map((s) => s.o)).size < seen.size) say('names: two songs share a place in the chart');
  for (const [name, photo] of Object.entries(portraits)) {
    if (!photo) { say('photos:', name, 'has an empty entry'); continue; }
    if (!photo.img) say('photos:', name, 'has no picture');
    else if (!safeUrl(photo.img, IMAGE_HOSTS)) say(`photos: the page may not load the one of ${name} from ${photo.img}`);
    const missing = [!photo.author?.trim() && 'its maker', !photo.license?.trim() && 'its licence', !safeUrl(photo.page, CREDIT_HOSTS) && 'a page to look it up'].filter(Boolean);
    if (missing.length) say('photos:', name, 'does not name', missing.join(' and '));
    if (photo.mv || !names.has(name)) continue;
    const weight = weights[photo.file];
    if (weight === undefined) say('photos: nobody knows how much the one of', name, 'weighs. Run npm run photos');
    else if (weight && !(weight[1] > 0 && weight[1] <= PHOTO_LIMIT)) say('photos: the one of', name, `may weigh ${PHOTO_LIMIT} KB before the first video, and data/photo-weights.json says ${weight[1]}. Run npm run photos -- --fresh`);
  }
  const replaced = new Set(data.songs.flatMap((song) => song.was ?? [])); // the card is the one of the new video
  for (const id of before.songs.split(' ').filter((one) => one && !winnable.has(one) && !gone[one] && !replaced.has(one))) say('cards: a song of the last release cannot be won any more:', id);
  for (const name of before.artists.filter((one) => !names.has(one) && !gone[one])) say('cards: not on the dial any more:', name);
  const nobody = data.songs.length - songs.length;
  const strangers = Object.keys(portraits).filter((name) => !known.has(name)).length;
  if (strangers) notes.push(`Photos of people who have no song here: ${strangers}. The site leaves them out.`);
  if (nobody) notes.push(`${nobody} of ${data.songs.length} songs are of nobody on the dial and not in the Top 100. Nobody can win them, and the site leaves them out.`);
  return { problems: problems.map((text) => `${side}: ${text}`), notes: notes.map((text) => `${side}: ${text}`), winnable, artists: artists.length, songs: songs.length };
}

/** sets: of data/sets.json. winnable: side -> the ids of the songs that can be won there. */
export function checkSets(sets, winnable) {
  return sets.flatMap((set) => [
    ...set.items.filter((item) => !winnable[item.side]?.has(item.id)).map((item) => `sets: "${set.name}" cannot be finished: ${item.side} ${item.id} cannot be won`),
    ...(new Set(set.items.map((item) => `${item.side} ${item.id}`)).size < set.items.length ? [`sets: "${set.name}" has a song twice`] : []),
  ]);
}
/** built: of buildFiles(). */
export function checkWeight(built, what, limit = LIMIT) {
  return Object.entries(weigh(built)).map(([side, { visit, spin, photo, later }]) => ({
    line: `${side}, ${what}: ${(visit + spin).toFixed(0)} KB up to the first video${photo ? `, ${photo} KB of it a photo` : ''}, ${later.toFixed(0)} KB after it`,
    problem: visit + spin > limit ? `${side}: weight: ${(visit + spin).toFixed(0)} KB up to the first video ${what}, and the limit is ${limit} KB` : null,
  }));
}

async function main() {
  const read = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8')), weights = await read('data/photo-weights.json');
  const before = await read('tests/fixtures/release-1.2.0.json'), landing = await read('data/landing.json'), problems = [], notes = [], winnable = {};
  for (const [side, { noun }] of Object.entries(DECKS)) {
    const found = checkSide(side, await read(`${side}/data/data.json`), await read(`${side}/data/portraits.json`), before[side], before.gone, weights);
    problems.push(...found.problems);
    notes.push(...found.notes);
    winnable[side] = found.winnable;
    const says = landing[side].stats.map((text) => Number(text.replace(/\D/g, '')));
    if (says[0] !== found.artists || says[1] !== found.songs) problems.push(`${side}: counts: the home page says ${landing[side].stats.join(' and ')}, there are ${found.artists} and ${found.songs}. Run npm run landing`);
    console.log(`${side}: ${found.artists} ${noun}s, ${found.songs} songs`);
  }
  problems.push(...checkSets((await read('data/sets.json')).sets, winnable));
  const temp = await temporary();
  try {
    await copySource(temp.folder, grown(LARGE));
    for (const [from, what] of [[root, 'as it is'], [temp.folder, 'with 10,000 songs of 800 artists']]) {
      for (const { line, problem } of checkWeight(await buildFiles({ root: from }), what)) { console.log(line); if (problem) problems.push(problem); }
    }
  } catch (error) {
    // Data that is broken as told above can stop the build. What is wrong with it is said all the same.
    if (!problems.length) throw error;
    problems.push(`weight: not known, the pages cannot be built from this data (${error.message})`);
  } finally { await temp.remove(); }
  for (const text of notes) console.log(`Note: ${text}`);
  for (const text of problems) console.error(text);
  console.log(problems.length ? `${problems.length} to mend.` : 'The data is fit to be published.');
  process.exitCode = problems.length ? 1 : 0;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
