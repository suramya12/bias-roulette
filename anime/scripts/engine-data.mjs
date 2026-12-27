// Builds anime/data/data.json in the Pop engine's shape (see pop/data/data.json), so the
// Anime page can run on the Pop engine.
//   npm run data:anime-engine
//
// Wheel entries ("artists") are the shows (field `show`; add-on kinds that have no show use
// their `source`, e.g. the game or film an animated MV belongs to). Each song is one catalog
// song, played from its chosen `video`. Same playable rules as anime/scripts/runtime.mjs and
// anime/src/engine.js: a song needs at least one video; null entries in overrides.json drop a
// song; booted videos or videos with 3+ strikes in health.json are not used (the first healthy
// copy takes over, and a song with none left is dropped).
//
// o = rank by the chosen video's views, descending (ties keep catalog order).
// Power 1..10 by the show's total views: shows sorted ascending, cut into tenths of the shows
// (as Pop does): power = 1 + floor(10 * position / shows). Shows with equal totals share the
// middle position of their block.
// Song field `s` is omitted: there are no stream counts for anime.
// aka = the other names of a song (Japanese, English), for the search in the Collection.
//
// Cards are saved by video id. When a song gets another video, the id it had goes into
// anime/data/retired.json (old id -> song), the song carries it in `was`, and anime/new-videos.js
// tells the page, which turns the old card into the new one (pop/src/saved-cards.js). This script finds such songs itself, by
// comparing with the data.json it is about to replace. Nobody has to write the list by hand.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { songKey } from './lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * retired: old video id -> key of its song. before: the songs of the data.json that is replaced.
 * -> { data, retired, lost, dropped }; lost: songs of `before` that nothing in the new data stands for.
 */
export function engineData({ catalog, overrides = {}, health = {}, retired = {}, before = [] }) {
  const unhealthy = (v) => !!health[v.id]?.booted || (health[v.id]?.strikes?.length || 0) >= 3;
  const songs = [], seen = new Set(), byKey = new Map();
  let dropped = 0;
  for (const song of catalog.songs) {
    if (!song.videos?.length) continue;
    const key = `${song.artist} | ${song.title}`;
    if (Object.hasOwn(overrides, key) && overrides[key] === null) { dropped++; continue; }
    const copies = [song.video, ...song.videos].filter((v) => v && VIDEO_ID.test(v.id || ''));
    const video = copies.find((v) => !unhealthy(v));
    const show = song.show ?? song.source;
    if (!video || !show || seen.has(video.id)) { dropped++; continue; }
    seen.add(video.id);
    const aka = (song.aliases ?? []).filter((name) => name.toLowerCase() !== song.title.toLowerCase()).join('; ');
    const entry = {
      id: video.id, t: song.title, by: song.artist, v: Number(video.views) || 0,
      show, use: song.use, year: song.year, latin: false, band: false, ...(aka && { aka }),
    };
    songs.push(entry);
    byKey.set(songKey(song.artist, song.title), entry);
  }

  const old = { ...retired }, lost = [];
  for (const song of before) {
    if (seen.has(song.id)) continue;
    const key = songKey(song.by, song.t);
    if (byKey.has(key)) old[song.id] = key;
    else if (!byKey.has(old[song.id])) lost.push(song);
  }
  for (const [id, key] of Object.entries(old)) {
    const song = byKey.get(key);
    if (seen.has(id)) continue;
    if (song) (song.was ??= []).push(id);
    else if (!lost.some((one) => one.id === id)) lost.push({ id, by: key, t: 'renamed or gone' });
  }

  songs.forEach((s, i) => { s.i = i; });
  songs.sort((a, b) => b.v - a.v || a.i - b.i);
  songs.forEach((s, i) => { s.o = i + 1; delete s.i; });

  const byShow = new Map();
  for (const s of songs) {
    if (!byShow.has(s.show)) byShow.set(s.show, []);
    byShow.get(s.show).push(s);
  }
  const shows = [...byShow].map(([show, list]) => ({ show, list, total: list.reduce((t, s) => t + s.v, 0) }));
  const asc = [...shows].sort((a, b) => a.total - b.total || a.show.localeCompare(b.show));
  const n = asc.length;
  const block = new Map();
  asc.forEach((a, i) => { const b = block.get(a.total) || [i, i]; b[1] = i; block.set(a.total, b); });

  const artists = shows.map(({ show, list, total }) => {
    const [lo, hi] = block.get(total);
    return {
      name: show, show, kind: 'show', latin: false, bands: [], main: true, bias: 0,
      nBand: 0, nSolo: list.length,
      songs: list.map((s) => s.id), // already ordered by o
      power: Math.min(10, 1 + Math.floor((10 * ((lo + hi) / 2)) / n)),
    };
  });
  return {
    data: { updated: String(catalog.generated || '').slice(0, 10), scored: songs.length, artists, songs },
    retired: old, lost, dropped,
  };
}

const SAVED_CARDS = '../pop/src/saved-cards.js'; // as new-videos.js sees it
/** new-videos.js: the video a card stands for now, for every old one whose song is still here. */
export function newVideos(songs) {
  const pairs = songs.flatMap((song) => (song.was ?? []).map((id) => `  '${id}': '${song.id}',`)).sort();
  return `// Written by npm run data:anime-engine: the video that took the place of an older one.\nimport { renew } from '${SAVED_CARDS}';\n\nrenew('anime.collection.v1', {\n${pairs.join('\n')}\n});\n`;
}

export async function main(root = ROOT) {
  const readJson = async (rel, fallback) => {
    try { return JSON.parse(await readFile(join(root, rel), 'utf8')); } catch (e) { if (fallback !== undefined && e.code === 'ENOENT') return fallback; throw e; }
  };
  const [catalog, overrides, health, retired, previous] = await Promise.all([
    readJson('data/catalog.json'), readJson('data/overrides.json', {}), readJson('data/health.json', {}),
    readJson('data/retired.json', {}), readJson('data/data.json', { songs: [] }),
  ]);
  const result = engineData({ catalog, overrides, health, retired, before: previous.songs });
  await mkdir(join(root, 'data'), { recursive: true });
  await writeFile(join(root, 'data/data.json'), JSON.stringify(result.data));
  await writeFile(join(root, 'data/retired.json'), `${JSON.stringify(result.retired, null, 1)}\n`);
  await writeFile(join(root, 'new-videos.js'), newVideos(result.data.songs));
  if (!existsSync(join(root, 'data/portraits.json'))) await writeFile(join(root, 'data/portraits.json'), '{}');
  const { artists, songs } = result.data;
  const few = artists.filter((a) => a.songs.length < 3).length;
  console.log(`anime: ${artists.length} shows, ${songs.length} songs, ${few} shows with <3 songs, ${result.dropped} dropped -> anime/data/data.json`);
  for (const song of result.lost) console.warn(`No song any more for the card ${song.id}: ${song.by} | ${song.t}`);
  return result;
}

if (process.argv[1] && pathToFileURL(resolvePath(process.argv[1])).href === import.meta.url) await main();
