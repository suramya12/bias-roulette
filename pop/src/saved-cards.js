// The collected cards of one side, in localStorage: { a: [artist names], s: [song ids] }.
// Other tabs and a restored backup write the same key while this page is open, so what is stored is read
// again before every write and joined with what this page knows. No card is ever dropped: the card of an
// artist who has a new name in the data is read as a card with that name.
import { collect } from './game.js';
import { nameToday } from '../../src/validation.js';

const strings = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
const join = (a, b) => [...new Set([...a, ...b])];

/** key -> { old song id: the id that song has now }. A song keeps its card when its video is replaced. */
const renewed = new Map();
export const renew = (key, ids) => { renewed.set(key, new Map(Object.entries(ids))); };

export function createSavedCards(key) {
  let cards = { a: [], s: [] };
  /** Take in what is stored now. A damaged value or blocked storage changes nothing. */
  function sync() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(key)); } catch { /* keep what this page knows */ }
    const s = join(strings(stored?.s), cards.s), now = renewed.get(key);
    cards = { a: join(strings(stored?.a).map(nameToday), cards.a), s: now ? join(s, s.flatMap((id) => now.get(id) ?? [])) : s };
    return cards;
  }
  sync();
  return {
    cards: () => cards,
    sync,
    /** kind: 'artist' (id is the name) or 'song'. True when the card is new. */
    add(kind, id) {
      const { col, isNew } = collect(sync(), kind, id);
      cards = col;
      try { localStorage.setItem(key, JSON.stringify(cards)); } catch { /* it still counts for this visit */ }
      return isNew;
    },
  };
}
