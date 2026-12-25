// The cups of one side in localStorage, newest first: { v: 1, cups: [{ cup, picks, friend? }] }.
//   cup     The entrants, as in a link without choices (link.js).
//   picks   What was chosen so far: '0110…'. Shorter than the cup while it is being played.
//   friend  The link that brought this cup here, with the friend's choices. For the comparison.
// Finished cups stay in the list: a friend who sends the same cup back is compared at once.
// Whatever is stored goes through the same reader as a link, so a damaged value is dropped, never used.
import { decodeCup, encodeCup } from './link.js';
import { createCup, isDone } from './rules.js';

export const KEEP = 40;

function read(entry) {
  const blank = decodeCup(entry?.cup);
  if (!blank.ok || blank.cup.picks.length || !/^[01]*$/.test(entry.picks ?? 'x')) return null;
  if (entry.picks.length >= blank.cup.entrants.length) return null;
  const theirs = decodeCup(entry.friend);
  const friend = theirs.ok && isDone(theirs.cup) && entry.friend.startsWith(entry.cup + '.') ? theirs.cup : null;
  return { kind: blank.kind, cup: createCup(blank.cup.entrants, [...entry.picks].map(Number)), friend };
}

/** Text -> [{ kind, cup, friend }], newest first. Anything unusable is left out. */
export function readCups(text) {
  let saved;
  try { saved = JSON.parse(text); } catch { return []; }
  if (saved?.v !== 1 || !Array.isArray(saved.cups)) return [];
  const seen = new Set();
  return saved.cups.slice(0, KEEP).map(read).filter((game) => game && !seen.has(keyOf(game)) && seen.add(keyOf(game)));
}

/** Which cup this is, whoever plays it: the same for you and your friend. */
export const keyOf = ({ kind, cup }) => encodeCup(kind, createCup(cup.entrants));

export function writeCups(cups) {
  return JSON.stringify({ v: 1, cups: cups.slice(0, KEEP).map((game) => ({
    cup: keyOf(game), picks: game.cup.picks.join(''), ...(game.friend ? { friend: encodeCup(game.kind, game.friend) } : {}),
  })) });
}

export function createStore(key) {
  let cups = [];
  try { cups = readCups(localStorage.getItem(key)); } catch { /* storage is blocked: this visit only */ }
  /** Cups that another tab saved in the meantime are kept. */
  const save = () => {
    try {
      const mine = new Set(cups.map(keyOf));
      const others = readCups(localStorage.getItem(key)).filter((game) => !mine.has(keyOf(game)) && (game.cup.picks.length || game.friend));
      cups = [...cups, ...others].slice(0, KEEP);
      localStorage.setItem(key, writeCups(cups));
    } catch { /* this visit only */ }
  };
  return {
    current: () => cups[0] ?? null,
    /** The cup that was interrupted by the current one, if it can still be played on. */
    waiting: () => (cups[1] && cups[1].cup.picks.length && !isDone(cups[1].cup) ? cups[1] : null),
    find: (wanted) => cups.find((game) => keyOf(game) === keyOf(wanted)) ?? null,
    /** Make this the current cup. The one it replaces stays, unless nothing happened in it. */
    open(game) {
      const same = keyOf(game);
      cups = [game, ...cups.filter((old, i) => keyOf(old) !== same && (i > 0 || old.cup.picks.length || old.friend))].slice(0, KEEP);
      save();
    },
    /** The current cup moved on. */
    update(change) { cups[0] = { ...cups[0], ...change }; save(); },
  };
}

/**
 * How two such lists become one, in the shape that src/progress.js uses for a backup: { read, merge }.
 * A cup that is in both keeps the longer game; nothing that is here is lost.
 */
export const cupsRule = {
  read(text) {
    const cups = readCups(text);
    return cups.length ? JSON.parse(writeCups(cups)) : undefined;
  },
  merge(here, file) {
    const mine = readCups(JSON.stringify(here ?? null)), theirs = readCups(JSON.stringify(file));
    const other = new Map(theirs.map((game) => [keyOf(game), game]));
    const joined = mine.map((game) => {
      const twin = other.get(keyOf(game));
      other.delete(keyOf(game));
      return { ...(twin && twin.cup.picks.length > game.cup.picks.length ? twin : game), friend: game.friend ?? twin?.friend ?? null };
    });
    return JSON.parse(writeCups([...joined, ...other.values()]));
  },
};
