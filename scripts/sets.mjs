// Builds data/sets.json (the Passport sets) from the hand-written list in data/sets-source.json.
//   npm run sets                          # or: node scripts/sets.mjs path/to/other-source.json
// Only songs a player can win get into a set. The rule is collectible() in pop/src/deck.js, the same
// one the wheel, the Collection and the hub use, so every set can be completed.
//
// A song in the source: { "side": "pop", "artist": "Robyn", "song": "Dancing On My Own", "id": "CcNo07Xp8aQ" }
// The id wins while it can be won. If it left the catalogue, artist and song find the replacement upload.
// For anime, "artist" may be the show; for Bollywood the film, a singer or a star.
// The script stops without writing when a song cannot be won: pick another one in the source.
// A song whose video was replaced keeps its old ids in "was", so an owner of the old card still counts.

import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DECKS, collectible } from '../pop/src/deck.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

const fold = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '');

const alnum = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

const baseTitle = (s) => fold(s)
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\[[^\]]*\]/g, ' ')
  .replace(/~[^~]*~/g, ' ')
  .replace(/\b(?:feat\.?|ft\.?|with)\b.*$/i, ' ')
  .replace(/\s+-\s+.*$/, ' ');

const ALIASES = new Map([
  ['gidle', 'idle'],
  ['txt', 'tomorrowxtogether'],
  ['snsd', 'girlsgeneration'],
  ['tvxq', 'dbsk'],
  ['suga', 'agustd'],
]);

function normArtist(name) {
  const k = alnum(name);
  return ALIASES.get(k) || k;
}

function splitArtists(raw) {
  return String(raw || '')
    .split(/\s*(?:,|&|\/|\bx\b|\bfeat\.?\b|\bft\.?\b|\bwith\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function artistMatches(queryArtist, candidateArtists) {
  const qParts = splitArtists(queryArtist).map(normArtist).filter(Boolean);
  const qWhole = normArtist(queryArtist);
  const cSet = new Set();
  for (const raw of candidateArtists) {
    for (const p of splitArtists(raw)) {
      const k = normArtist(p);
      if (k) cSet.add(k);
    }
    const whole = normArtist(raw);
    if (whole) cSet.add(whole);
  }
  if (qWhole && cSet.has(qWhole)) return true;
  for (const q of qParts) {
    if (cSet.has(q)) return true;
    for (const c of cSet) {
      if (q.length >= 4 && c.length >= 4 && (c.includes(q) || q.includes(c))) return true;
    }
  }
  return false;
}

/** Per side, the songs that can be won, with every name a source entry may use for them. */
export async function loadCatalogs(root = ROOT) {
  const catalogs = {};
  for (const [side, deck] of Object.entries(DECKS)) {
    const data = await readJson(resolve(root, side, 'data/data.json'));
    catalogs[side] = collectible(data, deck.pool).songs.map((s) => ({
      id: s.id, title: s.t, by: s.by || s.film || s.show, artists: [s.by, s.show, s.film, ...(s.singers ?? []), ...(s.stars ?? [])].filter(Boolean),
      ...(s.was?.length && { was: s.was }),
    }));
  }
  return catalogs;
}

export function matchSong(catalog, entry) {
  const pinned = entry.id && catalog.find((c) => c.id === entry.id);
  if (pinned) return pinned;
  const qExact = alnum(entry.song);
  const qBase = alnum(baseTitle(entry.song));

  // 1. Exact folded title + artist/show match
  for (const c of catalog) {
    if (alnum(c.title) === qExact && artistMatches(entry.artist, c.artists)) return c;
  }
  // 2. Base folded title (without parens/feat) + artist/show match
  if (qBase) {
    for (const c of catalog) {
      const cBase = alnum(baseTitle(c.title));
      if ((cBase === qBase || alnum(c.title) === qBase || cBase === qExact) && artistMatches(entry.artist, c.artists)) {
        return c;
      }
    }
  }
  // 3. Substring title match (min 5 chars) + artist/show match
  if (qBase.length >= 5) {
    for (const c of catalog) {
      const cBase = alnum(baseTitle(c.title));
      if (cBase.length >= 5 && (cBase.includes(qBase) || qBase.includes(cBase)) && artistMatches(entry.artist, c.artists)) {
        return c;
      }
    }
  }
  // 4. Unique exact title match for anime/bollywood (handles EN/JP show names & singer credit differences)
  if ((entry.side === 'anime' || entry.side === 'bollywood') && qExact.length >= 5) {
    const hits = catalog.filter((c) => alnum(c.title) === qExact || (qBase.length >= 6 && alnum(baseTitle(c.title)) === qBase));
    const uniqueIds = new Set(hits.map((h) => h.id));
    if (uniqueIds.size === 1) return hits[0];
  }
  return null;
}

/** { sets, problems }: the finished list, and a sentence for everything in the source that does not work. */
export function buildSets(source, catalogs) {
  if (!Array.isArray(source?.sets)) throw new Error('The source must contain a sets[] array');
  const problems = [];
  const sets = source.sets.map(({ id, side, name, blurb = '', songs = [] }) => {
    const items = []; // a side knows its own songs; one from another side brings its title and who it is by
    for (const song of songs) {
      const hit = catalogs[song.side] && matchSong(catalogs[song.side], song);
      if (!hit) problems.push(`${id}: ${song.artist} - ${song.song} (${song.side}) cannot be won`);
      else if (items.some((item) => item.side === song.side && item.id === hit.id)) problems.push(`${id}: ${song.artist} - ${song.song} is in the set twice`);
      else items.push({ side: song.side, id: hit.id, ...(hit.was && { was: hit.was }), ...(side === 'bridge' ? { t: hit.title, by: hit.by } : {}) });
    }
    const sides = new Set(items.map((item) => item.side)).size;
    if (items.length < 5) problems.push(`${id}: ${items.length} songs, a set needs at least 5`);
    if (side === 'bridge' && sides < 3) problems.push(`${id}: a bridge set needs songs from at least 3 sides`);
    return { id, side, name, blurb, items };
  });
  return { sets, problems };
}

async function main() {
  const source = await readJson(resolve(process.argv[2] ?? resolve(ROOT, 'data/sets-source.json')));
  const { sets, problems } = buildSets(source, await loadCatalogs());
  if (problems.length) throw new Error(`data/sets.json was not written:\n  ${problems.join('\n  ')}`);
  await writeFile(resolve(ROOT, 'data/sets.json'), `{"sets": [\n${sets.map((set) => JSON.stringify(set)).join(',\n')}\n]}\n`, 'utf8');
  console.log(`Wrote ${sets.length} sets, ${sets.reduce((n, set) => n + set.items.length, 0)} songs, to data/sets.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
