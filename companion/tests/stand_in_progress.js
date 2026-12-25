// Stands in for the game's src/progress.js, with the agreed interface: exportAll() gives one versioned
// JSON of all known storage keys, importAll(json) validates, merges, and never lowers a count.
const PASSPORT = 'bias-roulette.passport.v1';
const COLLECTIONS = ['kpop', 'encore', 'anime', 'bolly'].map((name) => `${name}.collection.v1`);
const read = (key) => JSON.parse(localStorage.getItem(key) || '{}');
const join = (mine = [], theirs = []) => [...new Set([...mine, ...theirs])];

export const exportAll = () => ({ app: 'bias-roulette', version: 1, data: Object.fromEntries([PASSPORT, ...COLLECTIONS].map((key) => [key, read(key)])) });
export function importAll(json) {
  if (json?.app !== 'bias-roulette' || json.version !== 1) throw new Error('Not a progress file');
  const passport = read(PASSPORT);
  passport.ids ??= {};
  for (const [side, ids] of Object.entries(json.data[PASSPORT]?.ids ?? {})) passport.ids[side] = join(passport.ids[side], ids);
  localStorage.setItem(PASSPORT, JSON.stringify(passport));
  for (const key of COLLECTIONS) {
    const mine = read(key), theirs = json.data[key] ?? {};
    localStorage.setItem(key, JSON.stringify({ a: join(mine.a, theirs.a), s: join(mine.s, theirs.s) }));
  }
}
