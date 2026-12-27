import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORE,
  report,
  summary,
  checkSets,
  setProgress,
  normalizeState,
} from '../src/passport.js';

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _map: map,
  };
}

test('tampered localStorage never throws and normalizes cleanly', () => {
  // Invalid JSON
  globalThis.localStorage = makeStorage({ [STORE]: '{not valid json' });
  const s1 = summary();
  assert.equal(s1.dust, 0);
  assert.equal(s1.totalOwned, 0);

  // Malicious / malformed structure with __proto__, negative numbers, floats, bad dates
  const tampered = '{"owned":{"kpop":-5,"pop":3.5,"anime":12,"__proto__":99},"total":{"anime":100,"bollywood":"50"},"dust":1e309,"streak":{"count":-2,"best":4,"last":"not-a-date"},"day":{"date":"2026-08-01","sealed":{"kpop":true,"evil":true,"pop":"yes"}},"tour":123,"ids":{"anime":["abc",123,"abc",""]},"completedSets":["set-1",42,"set-1"]}';
  globalThis.localStorage = makeStorage({ [STORE]: tampered });

  const s2 = summary(), whole = normalizeState(JSON.parse(tampered));
  assert.equal(s2.owned.kpop, 0);
  assert.equal(s2.owned.pop, 0);
  assert.equal(s2.owned.anime, 12);
  assert.equal(s2.total.anime, 100);
  assert.equal(s2.total.bollywood, 0);
  assert.equal(s2.dust, 0);
  assert.equal(whole.streak.count, 0);
  assert.equal(whole.streak.best, 4);
  assert.equal(whole.streak.last, null);
  assert.deepEqual({ ...whole.day.sealed }, { kpop: true });
  assert.equal(whole.tour, null);
  assert.deepEqual(s2.ids.anime, ['abc']);
  assert.deepEqual(s2.completedSets, ['set-1']);

  const norm = normalizeState(null);
  assert.equal(Object.getPrototypeOf(norm.owned), null);
  assert.equal(Object.getPrototypeOf(norm.day.sealed), null);
});

test('works in-memory when localStorage is completely blocked', async () => {
  const mod = await import('../src/passport.js?blocked-storage');
  globalThis.localStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };

  mod.report('kpop', { owned: 10, total: 100, ids: ['vid12345678'] });
  mod.checkSets([{ id: 'one', items: [{ side: 'kpop', id: 'vid12345678' }] }]);
  const s = mod.summary();
  assert.equal(s.owned.kpop, 10);
  assert.equal(s.totalCards, 100);
  assert.deepEqual(s.completedSets, ['one']);
});

test('sets ownership, +150 dust on first completion, and nearly-complete-first sorting', () => {
  globalThis.localStorage = makeStorage();

  const sets = [
    { id: 'set-zero', side: 'kpop', name: 'Zero', blurb: 'b', items: [{ side: 'kpop', id: 'k1' }, { side: 'kpop', id: 'k2' }] },
    { id: 'set-near', side: 'kpop', name: 'Near', blurb: 'b', items: [{ side: 'kpop', id: 'k3' }, { side: 'kpop', id: 'k4' }] },
    { id: 'set-done', side: 'bridge', name: 'Bridge', blurb: 'b', items: [{ side: 'kpop', id: 'k3' }, { side: 'pop', id: 'p1' }] },
  ];

  report('kpop', { owned: 1, total: 10, ids: ['k3'] });
  report('pop', { owned: 1, total: 10, ids: ['p1'] });

  const first = checkSets(sets);
  assert.equal(first.completed.length, 1);
  assert.equal(first.completed[0].id, 'set-done');
  assert.equal(first.dust, 150);
  assert.equal(summary().dust, 150);

  // Calling checkSets again does not re-award dust.
  const second = checkSets(sets);
  assert.equal(second.completed.length, 0);
  assert.equal(second.dust, 0);
  assert.equal(summary().dust, 150);

  // Progress order: nearly-complete (1/2) -> empty (0/2) -> complete (2/2).
  const prog = setProgress(sets);
  assert.deepEqual(prog.map((s) => s.id), ['set-near', 'set-zero', 'set-done']);
  assert.equal(prog[0].ownedCount, 1);
  assert.equal(prog[2].complete, true);
});

test('what an earlier version kept is still there after a new card and a set', () => {
  const old = { owned: { kpop: 1 }, total: { kpop: 10 }, ids: { kpop: ['k1'] }, dust: 75, streak: { count: 3, best: 5, last: '2026-05-01' }, day: { date: '2026-05-01', sealed: { kpop: true } }, tour: '2026-04-30', completedSets: ['x'] };
  globalThis.localStorage = makeStorage({ [STORE]: JSON.stringify(old) });
  report('kpop', { owned: 2, total: 10, ids: ['k1', 'k2'] });
  checkSets([{ id: 'y', items: [{ side: 'kpop', id: 'k2' }] }]);
  const now = JSON.parse(localStorage.getItem(STORE));
  assert.deepEqual([now.streak, now.day, now.tour, now.completedSets, now.dust], [old.streak, old.day, old.tour, ['x', 'y'], 75 + 150]);
});

test('a set song counts when the player owns the id it had before its video was replaced', () => {
  globalThis.localStorage = makeStorage();
  const sets = [
    { id: 'moved', side: 'anime', name: 'Moved', blurb: 'b', items: [{ side: 'anime', id: 'new1', was: ['old1', 'older1'] }, { side: 'anime', id: 'a2' }] },
    { id: 'other', side: 'anime', name: 'Other', blurb: 'b', items: [{ side: 'anime', id: 'new3', was: ['old3'] }, { side: 'anime', id: 'a2' }] },
  ];

  report('anime', { owned: 2, total: 10, ids: ['older1', 'a2'] });
  const before = Object.fromEntries(setProgress(sets).map((s) => [s.id, s]));
  assert.deepEqual([before.moved.ownedCount, before.moved.complete], [2, true]);
  assert.deepEqual([before.other.ownedCount, before.other.complete], [1, false]);
  assert.deepEqual(checkSets(sets).completed.map((s) => s.id), ['moved']);

  // An old id belongs to one side only.
  report('pop', { owned: 1, total: 10, ids: ['old3'] });
  assert.deepEqual(checkSets(sets).completed, []);
});

test('recent covers track newly reported video ids in reverse chronological order and cap at 6', () => {
  globalThis.localStorage = makeStorage();

  report('kpop', { owned: 1, total: 10, ids: ['kpop0000001'] });
  report('pop', { owned: 1, total: 10, ids: ['pop00000001'] });
  report('anime', { owned: 1, total: 10, ids: ['anime000001'] });
  // Re-reporting existing ids should not reorder recent.
  report('kpop', { owned: 1, total: 10, ids: ['kpop0000001'] });

  assert.deepEqual(summary().recent, [
    { side: 'anime', id: 'anime000001' },
    { side: 'pop', id: 'pop00000001' },
    { side: 'kpop', id: 'kpop0000001' },
  ]);

  // Malformed recent entries are stripped on read.
  const norm = normalizeState({ recent: [{ side: 'evil', id: 'x' }, { side: 'kpop', id: 'ok123456789' }, null] });
  assert.deepEqual(norm.recent, [{ side: 'kpop', id: 'ok123456789' }]);
});
