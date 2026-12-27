import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DEVICE_KEYS, FORMAT, KEYS, SIDE_STORAGE, exportAll, importAll } from '../src/progress.js';
import { STORE } from '../src/passport.js';

// What 1.2.0 (commit 87525ca) really wrote: its pages were played in Chrome on all four sides
// (8 rounds, 15 pulls, some settings changed) and localStorage was saved as it was. Do not edit it.
const visitor = JSON.parse(await readFile(new URL('./fixtures/storage-1.2.0.json', import.meta.url), 'utf8'));

function makeStorage(initial = {}, { room = Infinity } = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) { if (map.size >= room && !map.has(k)) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries([...map].sort()),
  };
}
const file = (keys) => JSON.stringify({ app: 'bias-roulette', format: 1, keys });
const plain = (value) => JSON.parse(JSON.stringify(value));
const decode = (dump) => Object.fromEntries(Object.entries(dump).map(([k, v]) => { try { return [k, JSON.parse(v)]; } catch { return [k, v]; } }));

test('a 1.2.0 visitor moves to a clean browser with every card, count and setting', () => {
  const clean = makeStorage();
  const json = exportAll({ storage: makeStorage(visitor), now: new Date('2026-12-25T10:00:00Z') });
  assert.equal(JSON.parse(json).format, FORMAT);
  assert.equal(JSON.parse(json).exported, '2026-12-25T10:00:00.000Z');
  assert.deepEqual(importAll(json, { storage: clean }), { ok: true, added: 31 });
  assert.deepEqual(decode(clean.dump()), decode(visitor));
});

test('importing joins two collections, never lowers a count, and twice is the same as once', () => {
  const here = makeStorage({
    'kpop.collection.v1': '{"a":["IU"],"s":["AAAAAAAAAAA","2wA_b6YHjqQ"]}', 'kpop.range': '10', 'anime.sound': 'off',
    [STORE]: JSON.stringify({ owned: { kpop: 3, pop: 40 }, total: { kpop: 1500 }, ids: { kpop: ['AAAAAAAAAAA', '2wA_b6YHjqQ'] },
      dust: 70, streak: { count: 2, best: 9, last: '2026-11-01' }, completedSets: ['mine'] }),
  });
  const json = exportAll({ storage: makeStorage(visitor) });
  const first = importAll(json, { storage: here });
  assert.equal(first.added, 30, 'one of the 31 cards was here already');
  const once = here.dump();
  const col = JSON.parse(once['kpop.collection.v1']);
  assert.deepEqual(col.a.slice(0, 1), ['IU']); assert.equal(col.a.length, 4);
  assert.equal(col.s.length, 10); assert.equal(new Set(col.s).size, 10);
  const state = JSON.parse(once[STORE]);
  assert.equal(state.owned.kpop, 14); assert.equal(state.owned.pop, 40); assert.equal(state.total.kpop, 1500);
  assert.equal(state.dust, 70); assert.deepEqual(state.streak, { last: '2026-11-01', count: 2, best: 9 });
  assert.deepEqual(state.completedSets, ['mine']);
  assert.equal(once['kpop.range'], '50', 'a setting in the file wins'); assert.equal(once['anime.sound'], 'off', 'one that is not in it stays');
  assert.deepEqual(importAll(json, { storage: here }), { ok: true, added: 0 });
  assert.deepEqual(here.dump(), once);
});

test('passport: the later streak and day win, the same day joins its seals', () => {
  const base = { streak: { count: 5, best: 5, last: '2026-12-01' }, day: { date: '2026-12-01', sealed: { kpop: true } }, tour: '2026-10-01' };
  const run = (given) => {
    const storage = makeStorage({ [STORE]: JSON.stringify(base) });
    importAll(file({ [STORE]: given }), { storage });
    return JSON.parse(storage.getItem(STORE));
  };
  const older = run({ streak: { count: 30, best: 30, last: '2026-05-01' }, day: { date: '2026-05-01', sealed: { pop: true } } });
  assert.deepEqual(older.streak, { last: '2026-12-01', count: 5, best: 30 }); assert.deepEqual(older.day, base.day); assert.equal(older.tour, '2026-10-01');
  const same = run({ streak: { count: 6, last: '2026-12-01' }, day: { date: '2026-12-01', sealed: { pop: true } } });
  assert.equal(same.streak.count, 6); assert.deepEqual(same.day.sealed, { kpop: true, pop: true });
  assert.equal(run({ streak: { count: 1, last: '2026-12-02' }, tour: '2026-12-02' }).streak.count, 1);
});

test('collections without a passport still get a passport count, and the old shared K-pop key is joined', () => {
  const storage = makeStorage({ 'bias-roulette.collection': '{"idol":{"IU":4},"song":{}}' });
  importAll(file({ 'bolly.collection.v1': { a: ['Asin'], s: ['0BOekEZXjmQ'] }, 'bias-roulette.collection': { idol: { IU: 2, V: 1, bad: -1 }, song: {} } }), { storage });
  assert.equal(JSON.parse(storage.getItem(STORE)).owned.bollywood, 2);
  assert.deepEqual(JSON.parse(storage.getItem('bias-roulette.collection')), { idol: { IU: 4, V: 1 }, song: {} });
});

test('the marked artists of both wheels are kept, and a wheel of a later version is not written over', () => {
  const storage = makeStorage({ 'kpop.wheel.v1': '{"v":1,"names":["IU"],"on":"all","left":false}' });
  assert.equal(importAll(file({ 'kpop.wheel.v1': { v: 1, names: ['IU', 'V', 7], on: 'mine', left: true }, 'anime.wheel.v1': { v: 2, names: {} } }), { storage }).ok, true);
  assert.deepEqual(JSON.parse(storage.getItem('kpop.wheel.v1')), { v: 1, names: ['IU', 'V'], on: 'mine', left: true });
  assert.equal(storage.getItem('anime.wheel.v1'), null);
  assert.deepEqual(plain(JSON.parse(exportAll({ storage })).keys['kpop.wheel.v1'].names), ['IU', 'V']);
});

test('damaged and hostile files change nothing they should not', () => {
  const same = (json, pattern) => {
    const storage = makeStorage(visitor);
    const result = importAll(json, { storage });
    assert.equal(result.ok, false); assert.match(result.reason, pattern);
    assert.deepEqual(storage.dump(), makeStorage(visitor).dump());
  };
  for (const json of ['', 'nonsense', '[]', 'null', '{}', null, undefined, 7, '{"app":"other","format":1,"keys":{}}',
    '{"app":"bias-roulette","format":"1","keys":{}}', '{"app":"bias-roulette","format":1,"keys":[]}']) same(json, /not a Bias Roulette backup/);
  same('{"app":"bias-roulette","format":2,"keys":{}}', /newer version/);
  same(' '.repeat(5_000_001), /too large/);

  const storage = makeStorage(visitor);
  const result = importAll('{"app":"bias-roulette","format":1,"keys":{"__proto__":{"x":1},"evil":"1","bias-roulette.lite":"1",'
    + '"kpop.collection.v1":{"a":[1,null,"","IU"],"s":["javascript:x","short","AAAAAAAAAAA"]},"encore.collection.v1":"no","kpop.range":"7","kpop.sound":{"on":1},"anime.autoplay":{"on":"yes","same":true}}}', { storage });
  assert.deepEqual(result, { ok: true, added: 2 });
  assert.equal(storage.getItem('evil'), null); assert.equal(storage.getItem('bias-roulette.lite'), null);
  assert.equal(storage.getItem('kpop.range'), '50'); assert.equal(storage.getItem('kpop.sound'), 'off');
  assert.equal(storage.getItem('encore.collection.v1'), visitor['encore.collection.v1']);
  assert.deepEqual(JSON.parse(storage.getItem('anime.autoplay')), { on: false, same: true });
  assert.equal({}.x, undefined);
});

test('a browser that runs out of space keeps what it had; blocked storage gives a reason, not an exception', () => {
  const start = { 'kpop.collection.v1': '{"a":["IU"],"s":[]}' };
  const full = makeStorage(start, { room: 3 });
  const result = importAll(exportAll({ storage: makeStorage(visitor) }), { storage: full });
  assert.equal(result.ok, false); assert.match(result.reason, /Nothing was changed/);
  assert.deepEqual(full.dump(), start);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(plain(JSON.parse(exportAll({ storage: blocked })).keys), {});
  assert.equal(importAll(file({ 'kpop.range': '10' }), { storage: blocked }).ok, false);
});

test('every storage key the live game uses is known to the backup', async () => {
  const root = new URL('../', import.meta.url);
  const live = JSON.parse(await readFile(new URL('site-files.json', root), 'utf8')).filter((f) => f.endsWith('.js'));
  const pop = (await readdir(new URL('pop/src/', root), { recursive: true })).filter((f) => f.endsWith('.js')).map((f) => 'pop/src/' + f.replaceAll('\\', '/'));
  const known = [...KEYS.keys(), ...DEVICE_KEYS];
  const seen = new Set();
  for (const name of new Set([...live, ...pop])) {
    const source = await readFile(fileURLToPath(new URL(name, root)), 'utf8');
    for (const [, key] of source.matchAll(/['"`](bias-roulette\.[A-Za-z0-9.]+)['"`]/g)) { seen.add(key); assert.ok(known.includes(key), `${name}: ${key} is not in KEYS`); }
    for (const [, suffix] of source.matchAll(/storage \+ '(\.[A-Za-z0-9.]+)'/g)) {
      seen.add(suffix);
      for (const side of Object.values(SIDE_STORAGE)) assert.ok(known.includes(side + suffix), `${name}: ${side + suffix} is not in KEYS`);
    }
  }
  assert.ok(seen.size >= 8, 'the search still finds keys: ' + [...seen]);
});

test('a key of a newer part of the game travels too, and is joined with care', () => {
  const over = (initial) => { const storage = makeStorage(initial); storage.key = (i) => Object.keys(storage.dump())[i]; return Object.defineProperty(storage, 'length', { get: () => Object.keys(storage.dump()).length }); };
  const here = over({ 'kpop.stamps.v1': '{"v":1,"songs":["a","b"],"spins":3,"name":"Mine","sets":[{"id":1}]}', 'elsewhere.v1': '{"x":1}', 'bias-roulette.stamps': '{"x":1}', 'pop.stamps.v1': '{"x":1}', 'anime.stamps.v2': 'damaged' });
  const json = exportAll({ storage: here });
  assert.deepEqual(Object.keys(JSON.parse(json).keys), ['kpop.stamps.v1'], 'ours, with a version, and readable');
  const clean = makeStorage();
  assert.deepEqual(importAll(json, { storage: clean }), { ok: true, added: 0 });
  assert.equal(clean.getItem('kpop.stamps.v1'), here.getItem('kpop.stamps.v1'));
  const other = makeStorage({ 'kpop.stamps.v1': '{"v":1,"songs":["b","c"],"spins":2,"name":"Other","sets":[{"id":2}],"extra":true}' });
  importAll(json, { storage: other });
  const once = other.getItem('kpop.stamps.v1');
  assert.deepEqual(JSON.parse(once), { v: 1, songs: ['b', 'c', 'a'], spins: 3, name: 'Other', sets: [{ id: 2 }, { id: 1 }], extra: true });
  importAll(json, { storage: other });
  assert.equal(other.getItem('kpop.stamps.v1'), once);
  importAll('{"app":"bias-roulette","format":1,"keys":{"kpop.stamps.v1":{"a":{"__proto__":{"x":1}}},"kpop.other.v1":"text","encore.deep.v1":' + '['.repeat(40) + ']'.repeat(40) + '}}', { storage: other });
  assert.equal(other.getItem('kpop.stamps.v1'), once); assert.equal(other.getItem('kpop.other.v1'), null); assert.equal(other.getItem('encore.deep.v1'), null);
});

test('a browser that refuses storage altogether: reading localStorage throws, the backup does not', () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } });
  try {
    assert.deepEqual(JSON.parse(exportAll()).keys, {});
    assert.equal(importAll(JSON.stringify({ app: 'bias-roulette', format: 1, keys: { 'kpop.collection.v1': { a: ['Rosé'], s: [] } } })).ok, false);
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage;
  }
});
