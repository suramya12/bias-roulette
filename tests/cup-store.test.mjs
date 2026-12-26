import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP, createStore, cupsRule, keyOf, readCups, writeCups } from '../pop/src/cup/store.js';
import { codeOf, encodeCup } from '../pop/src/cup/link.js';
import { choose, createCup, undo } from '../pop/src/cup/rules.js';
import { exportAll, importAll } from '../src/progress.js';

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => { saved.set(k, String(v)); } };
beforeEach(() => saved.clear());

const cup = (name, picks = [], size = 8) => createCup(Array.from({ length: size }, (_, i) => codeOf(`${name} ${i}`)), picks);
const game = (name, picks, friend = null, by = 'me_') => ({ kind: 'song', cup: cup(name, picks), by, friend });
// Not text, though some of it looks like text to a pattern: String([1]) is '1'.
const ODD = [0, 1, 10, true, [], [1], ['01'], [''], [null], {}, { length: 1 }, { toString: 1, valueOf: 1 }];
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

test('the newest cup that was begun is offered, wherever it stands in the list', () => {
  const store = createStore('t.cup');
  store.open(game('old', [1]));
  store.open(game('mine', [1, 0]));
  store.open(game('done', FULL));
  store.open(game('friend', [], cup('friend', FULL)));
  assert.deepEqual(store.waiting(), game('mine', [1, 0]), 'on the page of a friend');
  store.open(game('draw', []));
  assert.deepEqual(store.waiting(), game('mine', [1, 0]), 'after a new draw');
  store.open(store.waiting());
  assert.deepEqual(store.waiting(), game('old', [1]));
  assert.deepEqual(createStore('t.cup').waiting(), game('old', [1]), 'also after a reload');
});

test('a cup from the wheel is still one after a reload, and only that is stored', () => {
  const store = createStore('t.cup');
  store.open({ ...game('a', [1]), from: 'mine' });
  assert.equal(createStore('t.cup').current().from, 'mine');
  store.open(game('b', [1]));
  assert.equal('from' in createStore('t.cup').current(), false);
  assert.equal(createStore('t.cup').waiting().from, 'mine', 'it belongs to the cup, not to the visit');
  const damaged = JSON.parse(saved.get('t.cup'));
  damaged.cups.forEach((entry) => { entry.from = 'elsewhere'; });
  assert.ok(readCups(JSON.stringify(damaged)).every((one) => !('from' in one)));
  store.open({ ...game('c', [1]), from: 'spin' });
  assert.equal(createStore('t.cup').current().from, 'spin', 'which of the two wheels it was');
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

test('a tab that missed the moves of another one changes nothing, and then goes on from there', () => {
  const one = createStore('t.cup');
  one.open(game('a', [0]));
  const two = createStore('t.cup');
  const play = (store, side) => store.update({ cup: choose(store.current().cup, side) });
  for (const side of [1, 1, 1]) assert.equal(play(two, side), true);
  assert.equal(play(one, 0), false, 'a choice for an old match');
  assert.deepEqual(readCups(saved.get('t.cup')), [game('a', [0, 1, 1, 1])]);
  assert.deepEqual(one.current(), game('a', [0, 1, 1, 1]), 'the tab knows now');
  assert.equal(play(one, 0), true);
  assert.equal(two.refresh(), true);
  assert.equal(two.refresh(), false, 'told once');
  assert.deepEqual(two.current().cup.picks, [0, 1, 1, 1, 0]);
  two.update({ cup: undo(two.current().cup) });
  assert.equal(one.refresh(), true);
  assert.deepEqual(one.current().cup.picks, [0, 1, 1, 1], 'a choice taken back is not brought back');
});

test('two tabs at two cups: each stays at its own, and both are saved', () => {
  const one = createStore('t.cup');
  one.open(game('a', [0]));
  const two = createStore('t.cup');
  two.open(game('b', []));
  two.update({ cup: choose(two.current().cup, 1) });
  assert.equal(one.refresh(), false);
  assert.equal(one.update({ cup: choose(one.current().cup, 1) }), true);
  assert.deepEqual(readCups(saved.get('t.cup')), [game('a', [0, 1]), game('b', [1])]);
  assert.equal(keyOf(two.current()), keyOf(game('b', [])));
  two.open(game('c', []));
  one.update({ cup: undo(one.current().cup) });
  assert.deepEqual(readCups(saved.get('t.cup')).map(keyOf), ['a', 'b'].map((n) => keyOf(game(n, []))), 'an untouched cup of another tab is not collected');
  one.update({ cup: choose(one.current().cup, 1) });
  // A friend's answer that arrived in one tab is still there after a move in the other.
  const three = createStore('t.cup');
  three.open({ ...three.current(), friend: cup('a', FULL) });
  one.update({ cup: choose(one.current().cup, 0) });
  assert.deepEqual(readCups(saved.get('t.cup'))[0], game('a', [0, 1, 0], cup('a', FULL)));
});

test('each cup gets a mark of its own, which stays with it', () => {
  const store = createStore('t.cup');
  store.open(game('a', [], null, undefined));
  const { by } = store.current();
  assert.match(by, /^[\w-]{3}$/);
  store.update({ cup: choose(store.current().cup, 1) });
  assert.equal(createStore('t.cup').current().by, by);
  saved.set('t.cup', saved.get('t.cup').replace(`"by":"${by}"`, '"by":"<b>"'));
  assert.equal(createStore('t.cup').current().by, null, 'a damaged mark is dropped, the cup is not');
});

test('storage that is full: this tab goes on, and nothing longer is lost when there is room again', () => {
  const one = createStore('t.cup');
  one.open(game('a', [0]));
  const two = createStore('t.cup'), real = globalThis.localStorage;
  globalThis.localStorage = { getItem: real.getItem, setItem() { throw new Error('full'); } };
  try { assert.equal(one.update({ cup: choose(one.current().cup, 1) }), true); } finally { globalThis.localStorage = real; }
  assert.deepEqual(one.current().cup.picks, [0, 1]);
  assert.equal(one.refresh(), false, 'the older game in storage does not take this one back');
  for (const side of [0, 0, 0]) two.update({ cup: choose(two.current().cup, side) });
  assert.equal(one.update({ cup: choose(one.current().cup, 1) }), false);
  assert.deepEqual(readCups(saved.get('t.cup'))[0].cup.picks, [0, 0, 0, 0]);
});

test('damaged storage is read as far as it is good, and never throws', () => {
  const good = JSON.parse(writeCups([game('a', [1])])).cups[0];
  for (const text of [null, '', 'x', '5', 'null', '[]', '{}', '{"v":1}', '{"v":2,"cups":[]}', '{"v":1,"cups":{}}']) assert.deepEqual(readCups(text), []);
  const other = encodeCup('song', cup('z', FULL));
  const bad = [null, 5, {}, { cup: good.cup }, { ...good, picks: '2' }, { ...good, picks: '0'.repeat(8) }, { cup: 'nonsense', picks: '' }, { cup: other, picks: '' }, ...ODD.map((picks) => ({ ...good, picks }))];
  for (const entry of bad) assert.deepEqual(readCups(JSON.stringify({ v: 1, cups: [entry] })), [], JSON.stringify(entry));
  assert.equal(readCups(JSON.stringify({ v: 1, cups: [...bad, good, good] })).length, 1, 'only the good one, once');
  assert.equal(readCups(JSON.stringify({ v: 1, cups: [{ ...good, friend: other }] }))[0].friend, null, 'choices for another cup are not a friend');
  for (const odd of [...ODD, null]) {
    const text = JSON.stringify({ v: 1, cups: [{ ...good, cup: odd }, { ...good, by: odd, friend: odd }] });
    assert.deepEqual(readCups(text), [game('a', [1], null, null)], `mark and friend are dropped, the cup is not: ${text}`);
  }
});

test('one damaged cup costs neither the other cups, nor the backup, nor an import', () => {
  const good = JSON.parse(writeCups([game('a', [1])])).cups[0], cards = { a: ['Somebody'], s: [] };
  for (const picks of ODD) {
    const cups = { v: 1, cups: [{ ...good, picks }, good] };
    saved.clear();
    saved.set('encore.cup', JSON.stringify(cups)).set('encore.collection.v1', JSON.stringify(cards));
    assert.deepEqual(createStore('encore.cup').current(), game('a', [1]));
    const { keys } = JSON.parse(exportAll());
    assert.deepEqual([keys['encore.cup'].cups, keys['encore.collection.v1']], [[good], cards], JSON.stringify(picks));
    saved.clear();
    assert.deepEqual(importAll({ app: 'bias-roulette', format: 1, keys: { 'encore.cup': cups, 'encore.collection.v1': cards } }), { ok: true, added: 1 });
    assert.deepEqual(readCups(saved.get('encore.cup')), [game('a', [1])]);
  }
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

test('two full lists: the newest of both stay, twice changes nothing, and it says how many were left out', () => {
  const list = (name, n) => Array.from({ length: n }, (_, i) => game(`${name}${i}`, FULL)), read = (cups) => cupsRule.read(writeCups(cups));
  const newest = (joined, all) => { const kept = new Set(readCups(JSON.stringify(joined)).map(keyOf)), n = all.filter((one) => kept.has(keyOf(one))).length; assert.ok(all.slice(0, n).every((one) => kept.has(keyOf(one))), 'the newest ones, without a gap'); return n; };
  for (const [mine, theirs, shares] of [[40, 40, [20, 20]], [40, 6, [34, 6]], [5, 40, [5, 35]], [30, 25, [20, 20]], [20, 20, [20, 20]]]) {
    const here = list('here', mine), there = list('there', theirs), joined = cupsRule.merge(read(here), read(there)), what = `${mine} and ${theirs}`;
    assert.deepEqual([newest(joined, here), newest(joined, there)], shares, what);
    assert.equal(keyOf(readCups(JSON.stringify(joined))[0]), keyOf(here[0]), `${what}: the cup on screen stays there`);
    assert.deepEqual(cupsRule.merge(joined, read(there)), joined, `${what}: twice`);
    assert.equal(cupsRule.left(read(here), read(there)), mine + theirs - shares[0] - shares[1], what);
  }
  // Half of them are in both lists, further on in the file: that is one cup, with the longer game.
  const both = [...list('here', 20), ...list('both', 20)], file = [...list('there', 20), ...list('both', 20)].map((one, i) => (i === 20 ? { ...one, cup: cup('both0', [0]), friend: cup('both0', FULL) } : one));
  const joined = cupsRule.merge(read(both), read(file));
  assert.equal(joined.cups.length, KEEP);
  assert.equal(cupsRule.left(read(both), read(file)), 20);
  assert.deepEqual(cupsRule.merge(joined, read(file)), joined);
});

test('a backup says when cups found no room, and nothing about it when all of them are here', () => {
  const list = (name, n) => writeCups(Array.from({ length: n }, (_, i) => game(`${name}${i}`, FULL)));
  saved.set('encore.cup', list('file', 40));
  saved.set('kpop.cup', list('file', 9));
  const json = exportAll();
  saved.clear();
  saved.set('encore.cup', list('here', 40));
  assert.deepEqual(importAll(json), { ok: true, added: 0, left: 40 });
  assert.equal(readCups(saved.get('kpop.cup')).length, 9);
  saved.clear();
  assert.deepEqual(importAll(json), { ok: true, added: 0 });
});
