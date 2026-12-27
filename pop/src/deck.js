// One source of truth for what each side counts: who is on the Roulette wheel and which cards
// can be collected. Used by the page (app.js) and by the landing manifest (scripts/landing-manifest.mjs),
// so the hub, the wheel and the Collection always show the same numbers. The build (scripts/pwa/slim.mjs) cuts the
// published data along the same lines, and load.js puts it together again.
import { top100, wheelSongs } from './game.js';

export const DECKS = {
  kpop: { noun: 'idol', pool: (artists) => artists.filter((a) => a.main) },
  pop: { noun: 'artist', pool: (artists) => artists.filter((a) => a.main) },
  anime: { noun: 'title', pool: (artists) => artists.filter((a) => a.main) },
  bollywood: { noun: 'star', pool: (artists) => artists.filter((a) => a.deck === 'stars') },
};

/** What was written into an address with encodeURIComponent. An address somebody typed may be broken: then it is taken as it is. */
export function decoded(text) { try { return decodeURIComponent(text); } catch { return text; } }

/** Whose song it is, of the artists on the wheel: the one it is credited to first, else the first who has it. Songs of nobody on the wheel give undefined. */
export function ownerOf(song, artists) {
  const having = artists.filter((a) => (song.of ? song.of.includes(a) : a.songs.includes(song.id))), by = String(song.by ?? '').toLowerCase();
  const place = (a) => { const at = by.indexOf(a.name.toLowerCase()); return at < 0 ? Infinity : at; };
  return having.reduce((best, a) => (best && place(best) <= place(a) ? best : a), undefined);
}

/**
 * Everything a player can win on a side: the wheel's artists (Roulette) and every song that
 * either Roulette (any song of a wheel artist) or Top 100 (a pull) can award, in rank order.
 */
export function collectible(data, pool) {
  const songsById = new Map(data.songs.map((s) => [s.id, s]));
  const artists = pool(data.artists.filter((a) => a.songs.length));
  const ids = new Set(top100(data.songs).map((s) => s.id));
  for (const a of artists) for (const s of wheelSongs(a, songsById, Infinity)) ids.add(s.id);
  const songs = [...ids].map((id) => songsById.get(id)).sort((a, b) => a.o - b.o);
  return { artists, songs };
}

/**
 * The deck in the form the page works with. It changes the data it gets: an artist has no list of ids any more, only
 * `n`, how many songs they have, and a song has `of`, its artists on the dial (none for a song that only the Top 100 has).
 * That way nothing can depend on a list that is not there yet on the published site.
 */
export function shelve(data, pool) {
  const byId = new Map(data.songs.map((s) => [s.id, s])), artists = pool(data.artists.filter((a) => a.songs.length));
  const winnable = new Set(top100(data.songs));
  for (const s of data.songs) s.of = [];
  for (const a of artists) {
    a.n = 0;
    for (const id of a.songs) {
      const s = byId.get(id);
      if (!s || s.of.at(-1) === a) continue; // no such song, or twice in the list
      s.of.push(a);
      winnable.add(s);
      a.n++;
    }
    delete a.songs;
    delete a.main; // these two say who is on the dial: everybody here
    delete a.deck;
  }
  return { artists, songs: [...winnable].sort((a, b) => a.o - b.o) };
}

/** The songs of each artist, best-known first: the order of `songs`. */
export function shelves(songs) {
  const lists = new Map();
  for (const s of songs) for (const a of s.of) { if (lists.has(a)) lists.get(a).push(s); else lists.set(a, [s]); }
  return lists;
}
