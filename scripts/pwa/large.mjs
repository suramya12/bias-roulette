// A catalogue of any size, made of the real one: what the game must still be quick with.
//   node scripts/pwa/large.mjs FOLDER [--songs 10000] [--artists 800]
// grows the data of all four sides to that size, and puts the files in FOLDER/source and the built site in FOLDER/site.
// Look at it with: node scripts/pwa/preview.mjs FOLDER/site. Same input, same output.
//
// A grown side is as hard to compress as a real one: the names and titles are made of the words of the real ones, each in
// an order of its own, and the ids are as random as YouTube's.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECKS, collectible } from '../../pop/src/deck.js';
import { copySource, root } from './copy-source.mjs';
import { buildSite } from './site.mjs';

/** The same numbers for the same seed, between 0 and 1. */
function numbers(seed) {
  let state = createHash('sha256').update(seed).digest().readUInt32LE();
  return () => { state = Math.imul(state ^ (state >>> 15), 1 | state) + 0x6D2B79F5 | 0; const x = Math.imul(state ^ (state >>> 7), 61 | state) ^ state; return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; };
}
const idOf = (text) => createHash('sha256').update(text).digest('base64url').slice(0, 11);

/** data, portraits: of one side. -> the same with at least this many artists on the dial, and at least this many songs that can be won. */
export function grow(side, data, portraits, { songs: wantSongs, artists: wantArtists }) {
  const rand = numbers(side), any = (list) => list[Math.floor(rand() * list.length)];
  const real = collectible(structuredClone(data), DECKS[side].pool), byId = new Map(real.songs.map((s) => [s.id, s]));
  const artists = real.artists.slice(), songs = real.songs.slice(), photos = { ...portraits };
  // A side that is larger than asked keeps all it has, and everybody new still gets a song.
  const atLeast = Math.max(wantSongs, songs.length + Math.max(0, wantArtists - artists.length));
  const taken = new Set(artists.map((a) => a.name)), words = (texts) => [...new Set(texts.flatMap((text) => text.split(/\s+/)))].filter((word) => /\p{L}/u.test(word));
  const ofNames = words(real.artists.map((a) => a.name)), ofTitles = words(real.songs.map((s) => s.t)), withPhoto = Object.entries(portraits);
  const phrase = (from, like) => like.split(/\s+/).map(() => any(from)).join(' ');
  while (artists.length < wantArtists) {
    const like = any(real.artists);
    let name = phrase(ofNames, like.name);
    while (taken.has(name)) name += ` ${any(ofNames)}`;
    taken.add(name);
    artists.push({ ...like, name, ...(like.show ? { show: name } : {}), songs: [] });
    if (portraits[like.name]) {
      const [, photo] = any(withPhoto), slug = encodeURIComponent(`${name} ${idOf(name)}`.replaceAll(' ', '_'));
      photos[name] = { ...photo, img: photo.img?.replace(/[^/]+$/, `500px-${slug}.jpg`), page: photo.page?.replace(/File:.*$/, `File:${slug}.jpg`), author: phrase(ofNames, photo.author ?? 'A B') };
    }
  }
  const has = new Map(artists.map((a) => [a, a.songs.filter((id) => byId.has(id))])), left = new Set(artists.filter((a) => !a.songs.length));
  while (songs.length < atLeast) {
    // Everybody new gets a song first. After that they come where they fall, some to two or three artists, as in life.
    const like = any(real.songs), first = left.size ? [...left][0] : any(artists), of = new Set([first, ...(rand() < 0.3 ? [any(artists)] : []), ...(rand() < 0.1 ? [any(artists)] : [])]);
    left.delete(first);
    const names = [...of].map((a) => a.name), song = { ...like, id: idOf(`${side} ${songs.length}`), t: phrase(ofTitles, like.t), v: Math.floor(rand() * 1e8), o: songs.length + 1 };
    if ('by' in like) song.by = names.join(' & ');
    if ('singers' in like) song.singers = names;
    if ('film' in like) song.film = phrase(ofTitles, like.film);
    if ('show' in like) song.show = first.name;
    songs.push(song);
    for (const a of of) has.get(a).push(song.id);
  }
  songs.sort((a, b) => a.o - b.o).forEach((s, i) => { s.o = i + 1; });
  for (const [a, ids] of has) a.songs = ids;
  return { data: { ...data, artists, songs }, portraits: photos };
}

/** The changes for copySource(): the data of these sides, grown. */
export function grown(size, sides = Object.keys(DECKS)) {
  return Object.fromEntries(sides.flatMap((side) => {
    let made;
    const make = async () => (made ??= grow(side, ...await Promise.all(['data', 'portraits'].map(async (name) => JSON.parse(await readFile(path.join(root, side, `data/${name}.json`), 'utf8')))), size));
    const change = (part) => async () => JSON.stringify((await make())[part]);
    return [[`${side}/data/data.json`, change('data')], ...(side === 'anime' ? [] : [[`${side}/data/portraits.json`, change('portraits')]])]; // shows have no photos
  }));
}
export const LARGE = { songs: 10_000, artists: 800 };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, ...options] = process.argv.slice(2), number = (name) => (options.includes(`--${name}`) ? Number(options[options.indexOf(`--${name}`) + 1]) : LARGE[name]);
  if (!folder || folder.startsWith('--')) throw new Error('Name an empty folder: node scripts/pwa/large.mjs FOLDER');
  const size = { songs: number('songs'), artists: number('artists') };
  const source = path.resolve(folder, 'source');
  await copySource(source, grown(size));
  await buildSite({ root: source, output: path.resolve(folder, 'site') });
  console.log(`Four sides with ${size.songs} songs and ${size.artists} artists each, in ${path.resolve(folder)}`);
}
