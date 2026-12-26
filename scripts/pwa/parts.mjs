// Cuts the data of a side into the parts that a page of the public site loads one after the other. pop/src/load.js puts
// them together again, and says there what each of them is for.
import { shelve, shelves } from '../../pop/src/deck.js';
import { songOnPage, without } from './slim.mjs';

/** Only collectible() reads these, to find out who is on the dial. In the parts everybody is. */
const CHOSEN = ['main', 'deck'];

/**
 * data: a side's data.json as the build publishes it (slimData). It is used up.
 * -> { start, artists: [one part each, in the order of start.artists], songs, photos }. The names of the files are still to come.
 */
export function cutDeck(data, pool, portraits) {
  const { artists, songs } = shelve(data, pool), lists = shelves(songs), at = new Map(artists.map((a, i) => [a, i]));
  const top = new Set(songs.filter((s) => s.o <= 100));
  const write = (s) => ({ ...songOnPage(s, top.has(s)), of: s.of.map((a) => at.get(a)) });
  return {
    start: { updated: data.updated, count: songs.length, artists: artists.map((a) => without(a, CHOSEN)), top: [...top].map(write) },
    artists: artists.map((a) => ({ songs: lists.get(a).map((s) => (top.has(s) ? s.id : write(s))), ...(portraits[a.name] ? { photo: portraits[a.name] } : {}) })),
    songs: songs.filter((s) => !top.has(s)).map(write),
    photos: portraits,
  };
}
