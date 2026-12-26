// My wheel: the artists a visitor marked as theirs, and which of all artists Spin and the Cup draw from.
//
// Stored under "<side>.wheel.v1": { v: 1, names: [...], on: 'all' | 'mine', left: true | false }
//   on     every artist, or only the marked ones
//   left   of those, only the ones of whom something is not won yet: the artist or one of their songs
// A name that is not in the catalogue now stays stored and is not shown: it comes back with the artist.
// Other tabs write the same key, so what is stored is read again before every change.

export const VERSION = 1;
// characters in a name, and names: more is not from this page
const LONGEST = 200, MOST = 5000;

/** What is stored, checked. A damaged value gives an empty wheel, and undefined when it is from a later version. */
export function normalizeWheel(value) {
  const own = (key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined);
  if (Number.isInteger(own('v')) && own('v') > VERSION) return undefined;
  const names = own('names');
  return {
    v: VERSION, names: [...new Set(Array.isArray(names) ? names.filter((x) => typeof x === 'string' && x && x.length <= LONGEST) : [])].slice(0, MOST),
    on: own('on') === 'mine' ? 'mine' : 'all', left: own('left') === true,
  };
}
/** Two wheels as one, for a backup: every name of both. Which wheel is on comes from the file, like the other settings. */
export const joinWheels = (here, file) => (here ? { ...file, names: normalizeWheel({ names: [...here.names, ...file.names] }).names } : file);

/** Artists of whom something is not won yet. cards: { a: [names], s: [song ids] } */
export function unfinished(artists, cards) {
  const have = { a: new Set(cards.a), s: new Set(cards.s) };
  return artists.filter((artist) => !have.a.has(artist.name) || artist.songs.some((id) => !have.s.has(id)));
}

/** Which wheel is on, in a few words, on Spin and in the Cup. */
export const nameOf = ({ on, left }, noun) => (on === 'mine' ? 'My wheel' : `All ${noun}s`) + (left ? ', unfinished' : '');

/**
 * key: where it is stored. artists: everybody on the side, in the order of the dial (wheel.all). cards(): what is won.
 * onChange(fn): after a change here or in another tab.
 */
export function createWheel({ key, artists, cards, storage = globalThis.localStorage }) {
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
    state = { ...state, ...next(state) };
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
      if (known.has(name)) change(({ names }) => ({ names: on ? [...new Set([...names, name])] : names.filter((one) => one !== name) }));
    },
    /** use({ on, left }): which artists the dial has. */
    use(what) { change(() => what); },
    /** Who is on the dial, or would be with the other wheel. May be nobody: nothing is marked, or everything of them is won. */
    pool(on = state.on) { const all = on === 'mine' ? wheel.mine() : artists; return state.left ? unfinished(all, cards()) : all; },
    onChange(fn) { listeners.push(fn); },
    /** Another tab changed it, or the page came back. */
    sync() { const before = JSON.stringify(state); read(); if (JSON.stringify(state) !== before) tell(); },
  };
  return wheel;
}
