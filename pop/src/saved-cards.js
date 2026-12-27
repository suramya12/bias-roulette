// The collected cards of one side, in localStorage: { a: [artist names], s: [song ids] }.
// Other tabs and a restored backup write the same key while this page is open, so what is stored is read
// again before every write and joined with what this page knows. No card is ever dropped.
import { collect } from './game.js';

const strings = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
const join = (a, b) => [...new Set([...a, ...b])];

export function createSavedCards(key) {
  let cards = { a: [], s: [] };
  let now = new Map(); // the id a card was saved under -> the id its song has today
  /** Take in what is stored now. A damaged value or blocked storage changes nothing. */
  function sync() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(key)); } catch { /* keep what this page knows */ }
    const songs = join(strings(stored?.s), cards.s);
    cards = { a: join(strings(stored?.a), cards.a), s: join(songs, songs.map((id) => now.get(id)).filter(Boolean)) };
    return cards;
  }
  sync();
  return {
    cards: () => cards,
    sync,
    /** songs: of data.json. One that got another video says in `was` which ids it had: whoever has a card of those has the song. */
    follow(songs) {
      now = new Map(songs.flatMap((song) => (song.was ?? []).map((id) => [id, song.id])));
      return sync();
    },
    /** kind: 'artist' (id is the name) or 'song'. True when the card is new. */
    add(kind, id) {
      const { col, isNew } = collect(sync(), kind, id);
      cards = col;
      try { localStorage.setItem(key, JSON.stringify(cards)); } catch { /* it still counts for this visit */ }
      return isNew;
    },
  };
}
