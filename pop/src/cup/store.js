// The cups of one side in localStorage, newest first: { v: 1, cups: [{ cup, picks, by, dial?, from?, friend? }] }.
//   cup     The entrants, as in a link without choices (link.js).
//   picks   What was chosen so far: '0110…'. Shorter than the cup while it is being played.
//   dial    '0010…': a 1 for each match that the dial decided. Your ranking (src/ranking.js) counts your own choices only.
//   by      Who plays it: the mark in the links this browser makes of this cup (link.js).
//   from    Which wheel it was drawn from, for the next new cup: 'mine', the marked artists, or 'spin', whoever is on the dial
//           of Spin. 'all': the visitor chose the best known ones although a wheel was on. Not there: nobody chose, and the next
//           cup is like Spin.
//   friend  The link that brought this cup here, with the friend's choices. For the comparison.
// Finished cups stay in the list: a friend who sends the same cup back is compared at once.
// Whatever is stored goes through the same reader as a link, so a damaged value is dropped, never used.
import { decodeCup, encodeCup, isBy, newBy } from './link.js';
import { createCup, isDone } from './rules.js';

export const KEEP = 40;

function read(entry) {
  const blank = decodeCup(entry?.cup);
  if (!blank.ok || blank.cup.picks.length) return null;
  // a pattern alone lets the number 1 through
  if (typeof entry.picks !== 'string' || !/^[01]*$/.test(entry.picks)) return null;
  if (entry.picks.length >= blank.cup.entrants.length) return null;
  const theirs = decodeCup(entry.friend);
  const friend = theirs.ok && isDone(theirs.cup) && entry.friend.startsWith(entry.cup + '.') ? theirs.cup : null;
  const dial = typeof entry.dial === 'string' && /^[01]*$/.test(entry.dial) ? entry.dial : '', from = ['mine', 'spin', 'all'].includes(entry.from) ? { from: entry.from } : {};
  return { kind: blank.kind, cup: createCup(blank.cup.entrants, [...entry.picks].map(Number)), by: isBy(entry.by) ? entry.by : null, ...(dial.includes('1') ? { dial } : {}), ...from, friend };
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

/** One digit for each pick. After "Undo" there may be one too many. */
const dialOf = ({ cup, dial = '' }) => dial.padEnd(cup.picks.length, '0').slice(0, cup.picks.length);
/** The same with one more match. byDial: the dial decided it. */
export const withDial = (game, byDial) => dialOf(game) + (byDial ? 1 : 0);

export function writeCups(cups) {
  return JSON.stringify({ v: 1, cups: cups.slice(0, KEEP).map((game) => ({
    cup: keyOf(game), picks: game.cup.picks.join(''), ...(game.by ? { by: game.by } : {}), ...(dialOf(game).includes('1') ? { dial: dialOf(game) } : {}), ...(game.from ? { from: game.from } : {}), ...(game.friend ? { friend: encodeCup(game.kind, game.friend) } : {}),
  })) });
}

const same = (a) => (b) => keyOf(a) === keyOf(b);

/** The same cup from two places: the longer game, and whatever only one of them knows. */
function longer(here, there) {
  if (!there) return here;
  const [game, other] = there.cup.picks.length > here.cup.picks.length ? [there, here] : [here, there];
  return { ...game, by: game.by ?? other.by, friend: here.friend ?? there.friend };
}

/**
 * The cups in this tab. The first one is on screen here; other tabs may be at another one, or further in the
 * same one. So storage is read again before every change, and a change is made to what is there now.
 */
export function createStore(key) {
  let cups = [];
  // storage is full or blocked: what is in memory is ahead of it
  let unsaved = false;
  const stored = () => { try { return readCups(localStorage.getItem(key)); } catch { return []; } };
  const refresh = () => {
    const all = stored(), [mine] = cups;
    if (unsaved) {
      cups = [...cups.map((game) => longer(game, all.find(same(game)))), ...all.filter((game) => !cups.some(same(game)))];
    } else cups = mine ? [all.find(same(mine)) ?? mine, ...all.filter((game) => !same(mine)(game))] : all;
  };
  /** Only the cup on screen is kept when nothing happened in it. */
  const save = () => {
    cups = cups.filter((game, i) => i === 0 || game.cup.picks.length || game.friend).slice(0, KEEP);
    try { localStorage.setItem(key, writeCups(cups)); unsaved = false; } catch { unsaved = true; }
  };
  const picksOf = (game) => game?.cup.picks.join('');
  refresh();
  return {
    key,
    current: () => cups[0] ?? null,
    /** The newest cup that was begun and not finished, other than the one on screen. */
    waiting: () => cups.slice(1).find(({ cup }) => cup.picks.length && !isDone(cup)) ?? null,
    find(wanted) { refresh(); return cups.find(same(wanted)) ?? null; },
    /** Take over what other tabs did. -> true when the cup on screen moved on, or back, in one of them. */
    refresh() { const was = picksOf(cups[0]); refresh(); return picksOf(cups[0]) !== was; },
    /** Make this the current cup. The one it replaces stays, unless nothing happened in it. */
    open(game) {
      refresh();
      cups = [{ ...game, by: game.by ?? newBy() }, ...cups.filter((old) => !same(game)(old))];
      save();
    },
    /**
     * The current cup moved on. -> false, and nothing is written, when another tab played it in the meantime:
     * the change belongs to a match that is no longer the current one.
     */
    update(change) {
      if (this.refresh()) return false;
      cups[0] = { ...cups[0], ...change, by: cups[0].by ?? newBy() };
      save();
      return true;
    },
  };
}

/** Every cup of the two lists once, as it is kept: Map(key -> game). Those that are here come first. */
function joined(here, file) {
  const all = new Map(readCups(JSON.stringify(here ?? null)).map((game) => [keyOf(game), game]));
  for (const game of readCups(JSON.stringify(file))) all.set(keyOf(game), all.has(keyOf(game)) ? longer(all.get(keyOf(game)), game) : game);
  return all;
}

/**
 * How two such lists become one, in the shape that src/progress.js uses for a backup: { read, merge, left }.
 * A cup that is in both keeps the longer game. Nothing is lost as long as KEEP of them are enough. Else the newest of here and
 * the newest of the file stay, in turn: nobody knows which list is the newer one. Twice the same file changes nothing.
 */
export const cupsRule = {
  read(text) {
    const cups = readCups(text);
    return cups.length ? JSON.parse(writeCups(cups)) : undefined;
  },
  merge(here, file) {
    const all = joined(here, file);
    if (all.size <= KEEP) return JSON.parse(writeCups([...all.values()]));
    const lists = [here, file].map((list) => readCups(JSON.stringify(list)).map(keyOf)), kept = new Set();
    for (let turn = 0; kept.size < KEEP; turn = 1 - turn) {
      const next = lists[turn].find((key) => !kept.has(key));
      if (next) kept.add(next);
    }
    return JSON.parse(writeCups([...kept].map((key) => all.get(key))));
  },
  /** How many cups there was no room for. */
  left: (here, file) => Math.max(0, joined(here, file).size - KEEP),
};
