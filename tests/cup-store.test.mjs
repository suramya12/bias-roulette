import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP, createStore, cupsRule, keyOf, readCups, writeCups } from '../pop/src/cup/store.js';
import { codeOf, encodeCup } from '../pop/src/cup/link.js';
import { choose, createCup } from '../pop/src/cup/rules.js';

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => { saved.set(k, String(v)); } };
beforeEach(() => saved.clear());

const cup = (name, picks = [], size = 8) => createCup(Array.from({ length: size }, (_, i) => codeOf(`${name} ${i}`)), picks);
const game = (name, picks, friend = null) => ({ kind: 'song', cup: cup(name, picks), friend });
const FULL = [0, 1, 0, 1, 1, 0, 1];

test('a cup in progress is there again after a reload, at the same match', () => {
  const store = createStore('t.cup');
  store.open(game('a', []));
  store.update({ cup: choose(store.current().cup, 1) });
  store.update({ cup: choose(store.current().cup, 0) });
  const again = createStore('t.cup');
  assert.deepEqual(again.current(), game('a', [1, 0]));
});

test('another cup does not push out the one in progress, only an untouched one', () => {
  const store = createStore('t.cup');
  store.open(game('a', [1, 0]));
  store.open(game('b', []));
  assert.deepEqual(store.waiting(), game('a', [1, 0]));
  store.open(game('c', []));
  assert.deepEqual(store.waiting(), game('a', [1, 0]), 'the untouched b is gone, a still waits');
  store.open(store.waiting());
  assert.equal(keyOf(store.current()), keyOf(game('a', [])));
  assert.equal(store.waiting(), null);
});

test("the friend's choices stay with the cup", () => {
  const store = createStore('t.cup');
  store.open(game('a', [1], cup('a', FULL)));
  assert.deepEqual(createStore('t.cup').current().friend, cup('a', FULL));
  assert.equal(createStore('t.cup').find({ kind: 'artist', cup: cup('a') }), null);
  assert.ok(createStore('t.cup').find({ kind: 'song', cup: cup('a', FULL) }));
});

test('a second tab does not wipe the cups of the first', () => {
  const one = createStore('t.cup'), two = createStore('t.cup');
  one.open(game('a', [1, 1]));
  two.open(game('b', [0]));
  const keys = readCups(saved.get('t.cup')).map(keyOf);
  assert.deepEqual(keys, [keyOf(game('b', [])), keyOf(game('a', []))]);
});

test('damaged storage is read as far as it is good, and never throws', () => {
  const good = JSON.parse(writeCups([game('a', [1])])).cups[0];
  for (const text of [null, '', 'x', '5', 'null', '[]', '{}', '{"v":1}', '{"v":2,"cups":[]}', '{"v":1,"cups":{}}']) assert.deepEqual(readCups(text), []);
  const other = encodeCup('song', cup('z', FULL));
  const bad = [null, 5, {}, { cup: good.cup }, { ...good, picks: '2' }, { ...good, picks: 7 }, { ...good, picks: '0'.repeat(8) }, { cup: 'nonsense', picks: '' }, { cup: other, picks: '' }];
  assert.equal(readCups(JSON.stringify({ v: 1, cups: [...bad, good, good] })).length, 1, 'only the good one, once');
  assert.equal(readCups(JSON.stringify({ v: 1, cups: [{ ...good, friend: other }] }))[0].friend, null, 'choices for another cup are not a friend');
});

test('the list has an end, and blocked storage still lets you play', () => {
  const store = createStore('t.cup');
  for (let i = 0; i < KEEP + 9; i++) store.open(game(`n${i}`, FULL));
  assert.equal(readCups(saved.get('t.cup')).length, KEEP);
  const real = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  try {
    const blocked = createStore('t.cup');
    blocked.open(game('a', [1]));
    blocked.update({ cup: choose(blocked.current().cup, 0) });
    assert.deepEqual(blocked.current().cup.picks, [1, 0]);
  } finally { globalThis.localStorage = real; }
});

test('two lists become one for a backup: the longer game wins, nothing is lost, twice changes nothing', () => {
  const here = cupsRule.read(writeCups([game('a', [1]), game('b', FULL)]));
  const file = cupsRule.read(writeCups([game('a', [1, 0, 1], cup('a', FULL)), game('b', []), game('c', [0])]));
  const joined = cupsRule.merge(here, file);
  assert.deepEqual(readCups(JSON.stringify(joined)), [game('a', [1, 0, 1], cup('a', FULL)), game('b', FULL), game('c', [0])]);
  assert.deepEqual(cupsRule.merge(joined, file), joined);
  assert.deepEqual(cupsRule.merge(undefined, file), file);
  assert.equal(cupsRule.read('{"v":1,"cups":[{"cup":"<b>"}]}'), undefined);
});
