// Everything a player keeps in this browser, as one file: exportAll() and importAll().
//
// FROZEN INTERFACE (tests/progress.test.mjs). Other parts of the game build on it.
//
//   exportAll() -> string
//     JSON: { app: 'bias-roulette', format: 1, exported: '2026-12-25T10:00:00.000Z', keys: { <storage key>: value } }
//     Only keys listed in KEYS are written, and only when they hold a usable value; and the keys described at `later`.
//
//   importAll(json) -> { ok: true, added: 7 }  |  { ok: false, reason: 'A sentence for the player.' }
//     With `left: 12` beside `added` when that many cups found no room: a side keeps a limited number (cup/store.js).
//     json is that string, or the object it parses to. It never throws, and it writes all or nothing.
//     - Cards are joined: what is here stays, what is missing is added. A count never goes down,
//       and importing the same file twice changes nothing. `added` is the number of new cards.
//     - Settings in the file replace the settings here. Settings the file does not have stay.
//     - Other keys in the file are ignored, but for those described at `later`; a damaged value is skipped, the rest is used.
//     The pages read storage when they load, so reload the page after a successful import.
//
//   KEYS -> Map(storage key -> { read, merge, left? })
//     A new storage key gets one line in KEYS. A test fails when the game uses a key that is not here.
//     A new shape for an old key keeps the name, and gets a migration with a test.
//
// Left out on purpose: `bias-roulette.lite` (measured on this device, wrong on another one).
import { STORE as PASSPORT, mergeStates, normalizeState } from './passport.js';
import { ownStorage } from './storage.js';
import { isVideoId, nameToday } from './validation.js';
import { cupsRule } from '../pop/src/cup/store.js';
import { STORE as DAILY, dailyRule } from './daily.js';
import { joinWheels, normalizeWheel } from '../pop/src/picks/wheel.js';

export const APP = 'bias-roulette';
export const FORMAT = 1;
export const DEVICE_KEYS = Object.freeze(['bias-roulette.lite']);
/** The name each side's keys start with. Pop's is from before the four games were joined. */
export const SIDE_STORAGE = Object.freeze({ kpop: 'kpop', pop: 'encore', anime: 'anime', bollywood: 'bolly' });

const MAX_CHARS = 5_000_000;
const MAX_CARDS = 20_000;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const union = (a, b) => [...new Set([...a, ...b])];

// read(text) turns a stored string into a value, or undefined when it is unusable.
// merge(here, file) gives the value to keep. Both sides went through read; `here` may be undefined.
const parse = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
const names = (list) => [...new Set(Array.isArray(list) ? list : [])]
  .filter((n) => typeof n === 'string' && n && n.length <= 200).slice(0, MAX_CARDS);

const cards = {
  read(text) {
    const saved = parse(text);
    if (!isObj(saved)) return undefined;
    return { a: [...new Set(names(own(saved, 'a')).map(nameToday))], s: names(own(saved, 's')).filter(isVideoId) };
  },
  merge: (here, file) => (here ? { a: union(here.a, file.a), s: union(here.s, file.s) } : file),
  count: (value) => (value ? value.a.length + value.s.length : 0),
};

// The K-pop page before 1.0 kept { idol: { name: copies }, song: { 'artist | title': copies } }.
const copies = (value) => Object.fromEntries(Object.entries(isObj(value) ? value : {})
  .filter(([name, n]) => name && name !== '__proto__' && name.length <= 300 && Number.isInteger(n) && n > 0).slice(0, MAX_CARDS));
const most = (a, b) => {
  const out = { ...a };
  for (const [name, n] of Object.entries(b)) out[name] = Math.max(Object.hasOwn(out, name) ? out[name] : 0, n);
  return out;
};
const oldCards = {
  read(text) {
    const saved = parse(text);
    return isObj(saved) ? { idol: copies(own(saved, 'idol')), song: copies(own(saved, 'song')) } : undefined;
  },
  merge: (here, file) => (here ? { idol: most(here.idol, file.idol), song: most(here.song, file.song) } : file),
};

const passport = {
  read(text) {
    const saved = parse(text);
    return isObj(saved) ? normalizeState(saved) : undefined;
  },
  merge: (here, file) => (here ? mergeStates(here, file) : file),
};

const setting = (accept, raw = true) => ({ read: accept, merge: (here, file) => file, raw });
const oneOf = (...values) => setting((text) => (values.includes(text) ? text : undefined));
/** The last song that was spun, for the home page. */
const last = setting((text) => {
  const saved = parse(text), [song, artist] = [own(saved, 'song'), own(saved, 'artist')];
  return [song, artist].every((name) => typeof name === 'string' && name && name.length <= 200) ? { song, artist } : undefined;
}, false);
const autoplay = setting((text) => {
  const saved = parse(text);
  return isObj(saved) ? { on: own(saved, 'on') === true, same: own(saved, 'same') === true } : undefined;
}, false);

/** The artists a visitor marked as theirs. */
const wheelRule = { read(text) { const saved = parse(text); return isObj(saved) ? normalizeWheel(saved) : undefined; }, merge: joinWheels };

export const KEYS = new Map([
  [PASSPORT, passport],
  [DAILY, dailyRule],
  ['bias-roulette.lastSide', oneOf(...Object.keys(SIDE_STORAGE))],
  ['bias-roulette.round', oneOf('quick', 'full')], // from before 2.0. Nothing reads it any more; it stays
  ['bias-roulette.spin', oneOf('one', 'quick', 'full')],
  ['bias-roulette.collection', oldCards],
  ...Object.values(SIDE_STORAGE).flatMap((side) => [
    [`${side}.collection.v1`, cards],
    [`${side}.autoplay`, autoplay],
    [`${side}.sound`, oneOf('on', 'off')],
    [`${side}.chartAuto`, oneOf('on', 'off')],
    [`${side}.range`, oneOf('10', '50', '100')],
    [`${side}.cup`, cupsRule],
    [`${side}.wheel.v1`, wheelRule],
    [`${side}.last`, last],
  ]),
]);

// A part of the game that is newer than this file, or whose line in KEYS was forgotten, must not get lost in a backup. Its key
// is known by its name: one of ours, with a version at the end. Its value is JSON, and two of them are joined with care:
// lists get longer, the larger number counts, and where two values cannot both be true the one here stays.
const later = (key) => /^(bias-roulette|kpop|encore|anime|bolly)\.[a-z][a-zA-Z0-9.]{0,40}\.v\d{1,3}$/.test(key) && !KEYS.has(key) && !DEVICE_KEYS.includes(key);
const LATER = 40, LATER_CHARS = 500_000, DEEP = 12;
const JOINED = {
  read(text) {
    if (typeof text !== 'string' || text.length > LATER_CHARS) return undefined;
    const sound = (value, depth) => depth < DEEP && (value === null || typeof value !== 'object' || (Array.isArray(value) ? value.every((one) => sound(one, depth + 1))
      : Object.entries(value).every(([key, one]) => key !== '__proto__' && sound(one, depth + 1))));
    const saved = parse(text);
    return saved !== null && typeof saved === 'object' && sound(saved, 0) ? saved : undefined;
  },
  merge(here, file) {
    if (here === undefined || here === null) return file;
    if (Array.isArray(here) && Array.isArray(file)) {
      const known = new Set(here.map((one) => JSON.stringify(one)));
      return [...here, ...file.filter((one) => !known.has(JSON.stringify(one)))];
    }
    if (isObj(here) && isObj(file)) return Object.fromEntries([...new Set([...Object.keys(here), ...Object.keys(file)])].map((key) => [key, Object.hasOwn(file, key) ? JOINED.merge(own(here, key), file[key]) : here[key]]));
    return typeof here === 'number' && typeof file === 'number' ? Math.max(here, file) : here;
  },
};
const ruleOf = (key) => KEYS.get(key) ?? JOINED;
/** The names of everything in this storage. One that cannot say so (blocked, or a stand-in in a test) has none to add. */
function keysIn(storage) {
  try { return Array.from({ length: storage.length ?? 0 }, (_, i) => storage.key(i)); } catch { return []; }
}

const toText = (rule, value) => (rule.raw ? value : JSON.stringify(value));

export function exportAll({ storage = ownStorage(), now = new Date() } = {}) {
  const keys = {};
  for (const key of [...KEYS.keys(), ...keysIn(storage).filter(later).sort().slice(0, LATER)]) {
    const rule = ruleOf(key);
    let text = null;
    try { text = storage.getItem(key); } catch { /* storage is blocked: an empty file */ }
    const value = text === null ? undefined : rule.read(text);
    if (value !== undefined) keys[key] = value;
  }
  return JSON.stringify({ app: APP, format: FORMAT, exported: now.toISOString(), keys });
}

const refuse = (reason) => ({ ok: false, reason });

export function importAll(json, { storage = ownStorage() } = {}) {
  if (typeof json === 'string' && json.length > MAX_CHARS) return refuse('This file is too large to be a Bias Roulette backup.');
  const file = typeof json === 'string' ? parse(json.replace(/^\uFEFF/, '')) : json;
  if (own(file, 'app') !== APP || !Number.isInteger(own(file, 'format')) || !isObj(own(file, 'keys'))) {
    return refuse('This is not a Bias Roulette backup.');
  }
  if (file.format > FORMAT) return refuse('This backup comes from a newer version of the game. Update this one first.');

  const before = new Map(), after = new Map();
  let added = 0, left = 0;
  try {
    for (const key of [...KEYS.keys(), ...Object.keys(file.keys).filter(later).slice(0, LATER)]) {
      const rule = ruleOf(key);
      const given = own(file.keys, key);
      if (given === undefined) continue;
      // The file's values pass the same reader as stored ones, so nothing unchecked reaches storage.
      const incoming = rule.read(rule.raw ? given : JSON.stringify(given));
      if (incoming === undefined) continue;
      const text = storage.getItem(key);
      const here = text === null ? undefined : rule.read(text);
      const merged = rule.merge(here, incoming);
      if (rule.count) added += rule.count(merged) - rule.count(here);
      if (rule.left) left += rule.left(here, incoming);
      before.set(key, text);
      after.set(key, merged);
    }
    recount(before, after, storage);
  } catch { return refuse('This browser does not let the game save anything.'); }

  try {
    for (const [key, value] of after) storage.setItem(key, toText(ruleOf(key), value));
  } catch {
    for (const [key, text] of before) {
      try { if (text === null) storage.removeItem(key); else storage.setItem(key, text); } catch { /* it was full before too */ }
    }
    return refuse('There is not enough space in this browser to import the backup. Nothing was changed.');
  }
  return { ok: true, added, ...(left ? { left } : {}) };
}

/** The Passport keeps a count for each side. After joining two collections, the larger of the two is too low. */
function recount(before, after, storage) {
  const sides = Object.entries(SIDE_STORAGE).filter(([, prefix]) => after.has(`${prefix}.collection.v1`));
  if (!sides.length) return;
  if (!after.has(PASSPORT)) {
    before.set(PASSPORT, storage.getItem(PASSPORT));
    after.set(PASSPORT, passport.read(before.get(PASSPORT) ?? '{}') ?? normalizeState(null));
  }
  const state = after.get(PASSPORT);
  for (const [side, prefix] of sides) {
    const joined = after.get(`${prefix}.collection.v1`);
    state.owned[side] = Math.max(state.owned[side], cards.count(joined));
    state.ids[side] = union(state.ids[side], joined.s);
  }
}
