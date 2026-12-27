// Today's cup: eight songs, the same for everybody on the same date, from another side each day.
//
// There is no server, so the date alone decides. A song of that side's Top 100 gets a number from the date and its id, and
// the eight lowest are in, in that order. A song that enters or leaves the Top 100 changes the cup only when its own number
// is among the eight lowest. NEVER CHANGE the three rules below (SIDES, the number, the count): two visitors with two
// versions of the page would play two cups on one day. tests/daily.test.mjs holds one draw fixed.
//
// The day is the visitor's own calendar day. What is kept, under STORE:
//   { v: 1, done: ['2026-12-26', ...], cups: { '2026-12-26': { side, cup, champion } } }
//   done      The days whose cup was finished. The days in a row are counted from it and are never stored: so two
//             browsers can be joined, and a clock that was wrong for a while spoils nothing.
//   cups      The cup of each day as it was begun (as in a link, link.js), so that a data update in the middle of the day
//             does not exchange it and an older one is still known as the cup of its day, and the name of the champion
//             for the home page. As many days as the lists of cups of the four sides can hold (cup/store.js).
import { hash } from '../pop/src/game.js';

export const STORE = 'bias-roulette.daily.v1';
const SIDES = Object.freeze(['kpop', 'pop', 'anime', 'bollywood']);
export const SIZE = 8;
const KEEP_CUPS = 160, KEEP_DAYS = 4000;

const two = (n) => String(n).padStart(2, '0');
/** The day it is here: '2026-12-26'. */
export const dayOf = (now = new Date()) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
/** Days since 1970, or null when this is not a day. Counted in UTC, where every day has 24 hours. */
export function numberOf(day) {
  const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day) ?? [];
  const time = Date.UTC(y, m - 1, d);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(day) ? time / 864e5 : null;
}
const dayAt = (number) => new Date(number * 864e5).toISOString().slice(0, 10);
export const dayBefore = (day) => dayAt(numberOf(day) - 1);
/** Whose turn it is: the four sides one after the other. */
export const sideOf = (day) => SIDES[numberOf(day) % SIDES.length];

/** The numbers of two texts that differ in one letter must be far apart, which hash() alone does not promise. */
function mixed(text) {
  let h = hash(text);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
/** The songs of the day, from the ids of a Top 100 in any order. Empty when there are not enough. */
export function draw(day, ids) {
  const all = [...new Set(ids)].map((id) => [mixed(`${day} ${id}`), id]);
  if (all.length < SIZE) return [];
  return all.sort(([a, x], [b, y]) => a - b || (x < y ? -1 : 1)).slice(0, SIZE).map(([, id]) => id);
}

/**
 * How many days in a row, up to today. Today may be still to play, so a row that ends yesterday counts; and a traveller who
 * flew west has played tomorrow already. More days in the list never make it smaller.
 */
export function daysInRow(done, today) {
  const days = new Set(done.map(numberOf)), now = numberOf(today);
  const upTo = (end) => { let n = 0; while (days.has(end - n)) n++; return n; };
  return Math.max(upTo(now - 1), upTo(now), upTo(now + 1));
}

// ---------- what is kept ----------
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, key) => (isObj(o) && Object.hasOwn(o, key) ? o[key] : undefined);
const newest = (days, most) => [...new Set(days)].filter((day) => typeof day === 'string' && numberOf(day) !== null).sort().slice(-most);

/** Text -> { done, cups }. Whatever is damaged is left out. */
export function readDaily(text) {
  let saved;
  try { saved = JSON.parse(text); } catch { /* nothing, then */ }
  const list = own(saved, 'v') === 1 ? saved : null, cups = {};
  const given = own(list, 'cups');
  for (const day of newest(isObj(given) ? Object.keys(given) : [], KEEP_CUPS)) {
    const side = own(given[day], 'side'), cup = own(given[day], 'cup'), champion = own(given[day], 'champion');
    if (!SIDES.includes(side) || typeof cup !== 'string' || !/^1\.s\.[\w-]{40}$/.test(cup)) continue;
    cups[day] = { side, cup, champion: typeof champion === 'string' && champion && champion.length <= 200 ? champion : null };
  }
  const done = own(list, 'done');
  return { done: newest(Array.isArray(done) ? done : [], KEEP_DAYS), cups };
}
const write = ({ done, cups }) => ({ v: 1, done, cups });

/** For the backup (progress.js): days are joined, and a cup that was finished counts more than one that was only begun. */
export const dailyRule = {
  read(text) {
    const saved = readDaily(text);
    return saved.done.length || Object.keys(saved.cups).length ? write(saved) : undefined;
  },
  merge(here, file) {
    const mine = readDaily(JSON.stringify(here ?? null)), theirs = readDaily(JSON.stringify(file)), cups = { ...theirs.cups };
    for (const [day, cup] of Object.entries(mine.cups)) if (!cups[day] || mine.done.includes(day) || !theirs.done.includes(day)) cups[day] = cup;
    return write(readDaily(JSON.stringify(write({ done: [...mine.done, ...theirs.done], cups }))));
  },
};

// Storage is full or blocked: it counts for this visit.
let memory = null;
function load() {
  if (memory) return memory;
  try { return readDaily(localStorage.getItem(STORE)); } catch { return readDaily(null); }
}

/** The cup that was begun on this day, or null. -> { side, cup, champion } */
export const cupOf = (day) => load().cups[day] ?? null;

/** The day that this cup was the cup of, as far as this browser remembers, or null. */
export const dayWith = (cup) => Object.entries(load().cups).findLast(([, one]) => one.cup === cup)?.[0] ?? null;

/** The cup of this day was begun, or finished: then with the name of its champion (which may be null). */
export function note(day, { side, cup, done, champion = null }) {
  const saved = load();
  saved.cups[day] = { side, cup, champion };
  if (done) saved.done.push(day);
  const next = readDaily(JSON.stringify(write(saved)));
  try { localStorage.setItem(STORE, JSON.stringify(write(next))); memory = null; } catch { memory = next; }
}

/** What there is to say of today. -> { day, side, done, champion, row } */
export function today(now = new Date()) {
  const day = dayOf(now), { done, cups } = load(), played = done.includes(day);
  return { day, side: cups[day]?.side ?? sideOf(day), done: played, champion: played ? cups[day]?.champion ?? null : null, row: daysInRow(done, day) };
}
/** '3 days in a row', or nothing: one day is no row. */
export const rowText = (row) => (row > 1 ? `${row} days in a row` : '');
/** '26 December', for a text or a picture that is read on another day. */
export const nameOf = (day) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(numberOf(day) * 864e5);
