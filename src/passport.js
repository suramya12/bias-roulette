// The Passport: what is won on all four sides, and the sets. Kept in localStorage; without storage it lasts for the visit.
// Streaks, days and stardust are from an earlier version and are shown nowhere. They stay in what is stored, because a backup holds them.

export const STORE = 'bias-roulette.passport.v1';
export const SIDES = Object.freeze(['kpop', 'pop', 'anime', 'bollywood']);
const SET_BONUS = 150;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDateStr = (v) => typeof v === 'string' && DATE_RE.test(v);
const nonNegInt = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
const isSide = (s) => SIDES.includes(s);

/** What an object holds itself under this name: a stored value is never trusted to be what it says. */
const pick = (obj, key) => (isObj(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined);
const dateOf = (v) => (isDateStr(v) ? v : null);

function cleanIdList(list, maxLen = 64) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((item) => typeof item === 'string' && item && item.length <= maxLen))];
}

/** Normalize raw parsed storage into a safe state object. Never throws. */
export function normalizeState(saved) {
  const get = (key) => pick(saved, key), streak = get('streak'), day = get('day');
  const each = (key, clean) => {
    const out = Object.create(null), from = get(key);
    for (const side of SIDES) out[side] = clean(pick(from, side));
    return out;
  };
  const count = nonNegInt(pick(streak, 'count')), date = dateOf(pick(day, 'date')), sealed = Object.create(null);
  for (const side of SIDES) if (date && pick(pick(day, 'sealed'), side) === true) sealed[side] = true;

  const recent = new Map();
  for (const item of Array.isArray(get('recent')) ? get('recent') : []) {
    const side = pick(item, 'side'), [id] = cleanIdList([pick(item, 'id')]);
    if (isSide(side) && id && recent.size < 6 && !recent.has(`${side}:${id}`)) recent.set(`${side}:${id}`, { side, id });
  }
  return {
    owned: each('owned', nonNegInt), total: each('total', nonNegInt), ids: each('ids', (list) => cleanIdList(list)),
    dust: nonNegInt(get('dust')),
    streak: { count, best: Math.max(count, nonNegInt(pick(streak, 'best'))), last: dateOf(pick(streak, 'last')) },
    day: { date, sealed },
    tour: dateOf(get('tour')),
    completedSets: cleanIdList(get('completedSets'), 80),
    recent: [...recent.values()],
  };
}

/**
 * Join two passports (this browser's and one from a backup). Nothing goes down: counts, stardust and the
 * best streak take the larger value, sets and songs are joined. Taking the larger value instead of adding
 * keeps a second import of the same backup from changing anything.
 */
export function mergeStates(here, file) {
  const a = normalizeState(here), b = normalizeState(file);
  const out = normalizeState(a);
  for (const side of SIDES) {
    out.owned[side] = Math.max(a.owned[side], b.owned[side]);
    // This browser counted its own, newer catalogue.
    out.total[side] = a.total[side] || b.total[side];
    out.ids[side] = cleanIdList([...a.ids[side], ...b.ids[side]]);
  }
  out.dust = Math.max(a.dust, b.dust);
  const newer = (x, y) => (y ?? '') > (x ?? '');
  const run = newer(a.streak.last, b.streak.last) ? b.streak : a.streak;
  out.streak = {
    last: run.last,
    count: a.streak.last === b.streak.last ? Math.max(a.streak.count, b.streak.count) : run.count,
    best: Math.max(a.streak.best, b.streak.best),
  };
  if (a.day.date === b.day.date) Object.assign(out.day.sealed, b.day.sealed);
  else if (newer(a.day.date, b.day.date)) out.day = b.day;
  if (newer(a.tour, b.tour)) out.tour = b.tour;
  out.completedSets = cleanIdList([...a.completedSets, ...b.completedSets], 80);
  out.recent = normalizeState({ recent: [...a.recent, ...b.recent] }).recent;
  return out;
}

let memoryState = null;
let unsaved = false;

function readState() {
  if (!unsaved) {
    try {
      const raw = localStorage.getItem(STORE);
      memoryState = normalizeState(raw ? JSON.parse(raw) : null);
      return memoryState;
    } catch { /* storage blocked or invalid JSON; fall back to in-memory state */ }
  }
  if (!memoryState) memoryState = normalizeState(null);
  return memoryState;
}

function writeState(state) {
  memoryState = state;
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
    unsaved = false;
  } catch {
    unsaved = true;
  }
}

/** What is won on a side now: how many cards of how many, and the video ids of the songs. */
export function report(side, { owned, total, ids } = {}) {
  if (!isSide(side)) return;
  const state = readState();
  if (nonNegInt(owned) === owned) state.owned[side] = owned;
  if (nonNegInt(total) === total) state.total[side] = total;
  if (Array.isArray(ids)) {
    const before = new Set(state.ids[side]), now = cleanIdList(ids), added = now.filter((id) => !before.has(id));
    const recent = [...added.reverse().map((id) => ({ side, id })), ...state.recent.filter((r) => r.side !== side || !added.includes(r.id))];
    state.recent = recent.slice(0, 6);
    state.ids[side] = now;
  }
  writeState(state);
}

/** The sets with what is won of them, nearly finished ones first and finished ones last. `was` holds the videos a song had before. */
export function setProgress(sets) {
  const { ids, completedSets } = readState(), have = new Set(SIDES.flatMap((side) => ids[side].map((id) => `${side}:${id}`)));
  return (Array.isArray(sets) ? sets : []).map((set) => {
    const items = (set.items ?? []).map((item) => ({ ...item, owned: [item.id, ...(item.was ?? [])].some((id) => have.has(`${item.side}:${id}`)) }));
    const ownedCount = items.filter((item) => item.owned).length, totalCount = items.length, all = totalCount > 0 && ownedCount === totalCount;
    return { ...set, items, ownedCount, totalCount, all, complete: all || completedSets.includes(set.id), ratio: ownedCount / (totalCount || 1) };
  }).sort((a, b) => a.complete - b.complete || b.ratio - a.ratio || b.ownedCount - a.ownedCount);
}

/** Keeps the sets that are finished for the first time. A backup of an earlier version counts 150 stardust for each. */
export function checkSets(sets) {
  const state = readState(), completed = setProgress(sets).filter(({ id, all }) => id && all && !state.completedSets.includes(id));
  if (completed.length) {
    state.completedSets.push(...completed.map(({ id }) => id));
    state.dust += SET_BONUS * completed.length;
    writeState(state);
  }
  return { completed, dust: completed.length * SET_BONUS };
}

let setsPromise = null;
/** Fetch and cache data/sets.json. Resolves to [] if unavailable. */
export function loadSets() {
  return (setsPromise ??= fetch(new URL('../data/sets.json', import.meta.url), { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error('sets'); return r.json(); })
    .then((data) => (Array.isArray(data?.sets) ? data.sets : []))
    .catch(() => { setsPromise = null; return []; }));
}

/** What the home page shows of it. */
export function summary() {
  const { owned, total, ids, dust, recent, completedSets } = readState();
  const sum = (counts) => SIDES.reduce((all, side) => all + counts[side], 0);
  return { owned, total, ids, dust, recent, completedSets, totalOwned: sum(owned), totalCards: sum(total) };
}
