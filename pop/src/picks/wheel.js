// My wheel: the artists a visitor marked as theirs, and which of all artists Spin and the Cup draw from.
//
// Stored under "<side>.wheel.v1": { v: 1, names: [...], on: 'all' | 'mine', left: true | false, off: [...] }
//   on     every artist, or only the marked ones
//   left   of those, only the ones of whom something is not won yet: the artist or one of their songs
//   off    names the visitor took off again, so that an older backup does not bring them back. Left out while there are none
// A name that is not in the catalogue now stays stored and is not shown: it comes back with the artist.
// Other tabs write the same key, so what is stored is read again before every change.

import { ownStorage } from '../../../src/storage.js';

export const VERSION = 1;
// characters in a name, and names: more is not from this page
const LONGEST = 200, MOST = 5000;

/** What is stored, checked. A damaged value gives an empty wheel, and undefined when it is from a later version. */
export function normalizeWheel(value) {
  const own = (key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined);
  if (Number.isInteger(own('v')) && own('v') > VERSION) return undefined;
  const list = (key) => [...new Set(Array.isArray(own(key)) ? own(key).filter((x) => typeof x === 'string' && x && x.length <= LONGEST) : [])].slice(0, MOST);
  const names = list('names'), marked = new Set(names), off = list('off').filter((name) => !marked.has(name));
  return { v: VERSION, names, on: own('on') === 'mine' ? 'mine' : 'all', left: own('left') === true, ...(off.length ? { off } : {}) };
}
/**
 * Two wheels as one, for a backup: every name of both, but for those that were taken off here. What was taken off in the file
 * and is on the wheel here stays. Which wheel is on comes from the file, like the other settings.
 */
export function joinWheels(here, file) {
  if (!here) return file;
  const gone = new Set(here.off);
  return normalizeWheel({ ...file, names: [...here.names, ...file.names.filter((name) => !gone.has(name))], off: [...gone, ...(file.off ?? [])] });
}

/**
 * How much of each artist is won. cards: { a: [names], s: [song ids] }. known(id): the song, when it is here already (load.js).
 * unfinished: something of them is not won yet, as far as anybody can say. doubt: a won song that is not here may be the last
 * one that an artist lacks, so the answer has to wait for it.
 */
export function progressOf(cards, known) {
  const artists = new Set(cards.a), songs = new Map();
  let unknown = 0;
  for (const id of cards.s) { const song = known(id); if (song) for (const artist of song.of) songs.set(artist, (songs.get(artist) ?? 0) + 1); else unknown++; }
  const lacks = (artist) => (artists.has(artist.name) ? artist.n - (songs.get(artist) ?? 0) : Infinity);
  return { unfinished: (artist) => lacks(artist) > 0, doubt: (artist) => lacks(artist) > 0 && lacks(artist) <= unknown };
}

/** Which wheel is on, in a few words, on Spin and in the Cup. */
export const nameOf = ({ on, left }, noun) => (on === 'mine' ? 'My wheel' : `All ${noun}s`) + (left ? ', unfinished' : '');

/**
 * key: where it is stored. artists: everybody on the side, in the order of the dial (wheel.all). cards(): what is won.
 * known(id): a song that is here already. allSongs(): fetches the others.
 * onChange(fn): after a change here or in another tab.
 */
export function createWheel({ key, artists, cards, known: songOf, allSongs, storage = ownStorage() }) {
  const known = new Map(artists.map((artist) => [artist.name, artist])), listeners = [];
  // later: what is stored is from a later version of the game and is left alone
  let state = normalizeWheel(null), later = false;
  function read() {
    let text = null;
    // blocked: what this page knows counts
    try { text = storage.getItem(key); } catch { return; }
    if (text === null) return;
    let value = null;
    try { value = JSON.parse(text); } catch { /* damaged */ }
    const next = normalizeWheel(value);
    later = !next;
    if (next) state = next;
  }
  read();
  function change(next) {
    read();
    state = normalizeWheel({ ...state, ...next(state) });
    if (!later) { try { storage.setItem(key, JSON.stringify(state)); } catch { /* it still counts for this visit */ } }
    tell();
  }
  const tell = () => { for (const fn of listeners) fn(); };
  const wheel = {
    all: artists,
    get on() { return state.on; },
    get left() { return state.left; },
    /** The marked artists that are in the catalogue, in the order of the dial. */
    mine: () => { const names = new Set(state.names); return artists.filter((artist) => names.has(artist.name)); },
    has: (name) => state.names.includes(name),
    mark(name, on = true) {
      if (known.has(name)) change(({ names, off = [] }) => (on ? { names: [...names, name], off: off.filter((one) => one !== name) } : { names: names.filter((one) => one !== name), off: [...off, name] }));
    },
    /** use({ on, left }): which artists the dial has. */
    use(what) { change(() => what); },
    /** Who is on the dial, or would be with the other wheel. May be nobody: nothing is marked, or everything of them is won. */
    pool(on = state.on) { const all = on === 'mine' ? wheel.mine() : artists; return state.left ? all.filter(progressOf(cards(), songOf).unfinished) : all; },
    /** Only the unfinished ones are wanted, and who is finished depends on songs that are not here yet. */
    get doubt() { return state.left && artists.some(progressOf(cards(), songOf).doubt); },
    /** Wait for them. It fails when they do not come, and can be asked again. */
    async settle() { if (wheel.doubt) await allSongs(); return true; },
    onChange(fn) { listeners.push(fn); },
    /** Another tab changed it, or the page came back. */
    sync() { const before = JSON.stringify(state); read(); if (JSON.stringify(state) !== before) tell(); },
  };
  return wheel;
}
