import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { STORE, cupOf, dailyRule, dayBefore, dayOf, daysInRow, draw, nameOf, note, numberOf, readDaily, rowText, sideOf, today } from '../src/daily.js';
import { createToday } from '../pop/src/cup/today.js';
import { codeOf, decodeCup, encodeCup } from '../pop/src/cup/link.js';
import { choose, createCup, isDone, result, undo } from '../pop/src/cup/rules.js';
import { exportAll, importAll } from '../src/progress.js';

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => { saved.set(k, String(v)); }, removeItem: (k) => saved.delete(k) };
beforeEach(() => saved.clear());

const SIDES = ['kpop', 'pop', 'anime', 'bollywood'];
// The Top 100 of each side as it is today, whatever it holds.
const top = Object.fromEntries(await Promise.all(SIDES.map(async (side) => [side, JSON.parse(await readFile(new URL(`../${side}/data/data.json`, import.meta.url), 'utf8')).songs.filter((song) => song.o <= 100)])));
const ids = (side) => top[side].map((song) => song.id);
const dayAfter = (day, n = 1) => new Date((numberOf(day) + n) * 864e5).toISOString().slice(0, 10);
const at = (text) => new Date(text); // without a zone this is the visitor's own time

test('400 days: no cup comes twice, and the four sides have the same number of days', () => {
  const seen = new Map(), sides = {};
  for (let i = 0, day = '2026-12-26'; i < 400; i++, day = dayAfter(day)) {
    const side = sideOf(day), cup = draw(day, ids(side));
    assert.equal(new Set(cup).size, 8, day);
    assert.ok(cup.every((id) => ids(side).includes(id)));
    const songs = [...cup].sort().join();
    assert.ok(!seen.has(songs), `${day} has the cup of ${seen.get(songs)}`);
    seen.set(songs, day);
    sides[side] = (sides[side] ?? 0) + 1;
    assert.notEqual(side, sideOf(dayAfter(day)), 'another side each day');
  }
  assert.equal(seen.size, 400);
  assert.deepEqual(Object.values(sides), [100, 100, 100, 100]);
});

test('the draw is the same for everybody, in whatever order the songs come, and must never change', () => {
  const list = Array.from({ length: 100 }, (_, i) => `song ${i + 200}`);
  // These eight are fixed. If this fails, two visitors with two versions of the page play two cups on one day.
  const FIXED = ['song 258', 'song 284', 'song 232', 'song 203', 'song 236', 'song 230', 'song 250', 'song 274'];
  assert.deepEqual(draw('2026-12-26', list), FIXED);
  assert.deepEqual(draw('2026-12-26', [...list].reverse()), FIXED);
  assert.deepEqual(draw('2026-12-26', [...list, ...list]), FIXED);
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'].map(sideOf), ['bollywood', 'kpop', 'pop', 'anime', 'bollywood']);
  assert.deepEqual(draw('2026-12-26', list.slice(0, 7)), [], 'too few songs are no cup');
});

test('a data update changes few cups: a new song in the Top 100 only when its own number is low', () => {
  const list = Array.from({ length: 100 }, (_, i) => `song ${i}`), next = [...list.slice(0, 95), ...Array.from({ length: 5 }, (_, i) => `new ${i}`)];
  let same = 0, kept = 0;
  for (let i = 0, day = '2026-12-26'; i < 400; i++, day = dayAfter(day)) {
    const a = draw(day, list), b = draw(day, next);
    same += a.join() === b.join();
    kept += a.filter((id) => b.includes(id)).length;
    assert.deepEqual(b.filter((id) => a.includes(id)), a.filter((id) => b.includes(id)), 'those that stay keep their order');
  }
  // 5 of 100 left and 5 came. Each of the two changes 0.4 songs of a cup on average, and leaves it alone with a chance of 0.66.
  assert.ok(same > 400 * 0.35, `${same} of 400 are untouched`);
  assert.ok(kept / 400 > 7, `${(kept / 400).toFixed(2)} of 8 songs stay`);
});

test('the day is the one of the visitor, also when the clocks change and at the turn of a year', () => {
  assert.equal(dayOf(at('2026-12-26T00:00:00')), '2026-12-26');
  assert.equal(dayOf(at('2026-12-26T23:59:59')), '2026-12-26');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
  assert.equal(dayBefore('2028-03-01'), '2028-02-29');
  for (let day = '2026-01-01', i = 0; i < 800; i++, day = dayAfter(day)) assert.equal(dayBefore(dayAfter(day)), day);
  for (const bad of ['2026-02-30', '2026-13-01', '', 'today', '2026-1-1', undefined]) assert.equal(numberOf(bad), null, String(bad));
  assert.equal(nameOf('2026-12-26'), '26 December');
});

test('days in a row: midnight, a day that was missed, a clock that was set back', () => {
  const done = ['2026-12-24', '2026-12-25', '2026-12-26'];
  assert.equal(daysInRow(done, '2026-12-26'), 3);
  assert.equal(daysInRow(done, '2026-12-27'), 3, 'after midnight the new cup is still to be played');
  assert.equal(daysInRow(done, '2026-12-28'), 0, 'a day was missed');
  assert.equal(daysInRow([...done, '2026-12-28'], '2026-12-28'), 1, 'and it begins again');
  assert.equal(daysInRow(done, '2026-12-25'), 3, 'the clock was set back, or the visitor flew west: nothing is lost');
  assert.equal(daysInRow([...done, '2031-01-01'], '2026-12-26'), 3, 'a day far ahead, from a wrong clock, spoils nothing');
  assert.equal(daysInRow(['2026-10-24', '2026-10-25', '2026-10-26'], '2026-10-26'), 3, 'a day of 25 hours');
  assert.equal(daysInRow([], '2026-12-26'), 0);
  assert.deepEqual([0, 1, 2, 3].map(rowText), ['', '', '2 days in a row', '3 days in a row']);
});

test('days in a row never go down with more days, whatever they are', () => {
  let seed = 7;
  const random = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 1 >>> 0) / 2 ** 32), some = () => Array.from({ length: 12 }, () => dayAfter('2026-12-10', Math.floor(random() * 20)));
  for (let i = 0; i < 500; i++) {
    const a = some(), b = some(), now = dayAfter('2026-12-10', Math.floor(random() * 22));
    assert.ok(daysInRow([...a, ...b], now) >= Math.max(daysInRow(a, now), daysInRow(b, now)));
  }
});

// ---------- played in the Cup of a side ----------
const clock = (t, text) => { t.mock.timers.enable({ apis: ['Date'], now: at(text) }); };
const nameIn = (side) => (code) => top[side].find((song) => codeOf(song.id) === code)?.t ?? null;
const gameOf = (text) => { const { kind, cup } = decodeCup(text); return { kind, cup }; };
/** The first song always wins. */
const playOut = (cup) => { while (!isDone(cup)) cup = choose(cup, 0); return cup; };

test('the cup of the day opens on its side, and another side sends the visitor there', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const cups = Object.fromEntries(SIDES.map((side) => [side, createToday({ side, top: top[side] })]));
  assert.deepEqual(gameOf(cups.pop.open().cup).cup.entrants, draw('2026-12-26', ids('pop')).map(codeOf));
  for (const side of ['kpop', 'anime', 'bollywood']) assert.deepEqual(cups[side].open(), { side: 'pop' });
  assert.deepEqual(createToday({ side: 'pop', top: top.pop.slice(0, 5) }).open(), { cup: null }, 'too few songs');
});

test('a cup that was begun stays as it was, when the data changes during the day', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const before = createToday({ side: 'pop', top: top.pop }), first = before.open().cup, game = gameOf(first);
  const [gone] = draw('2026-12-26', ids('pop')), after = createToday({ side: 'pop', top: top.pop.filter((song) => song.id !== gone) });
  before.follow(game, nameIn('pop'));
  assert.notEqual(after.open().cup, first, 'only looked at: the new cup');
  game.cup = choose(game.cup, 1);
  before.follow(game, nameIn('pop'));
  assert.equal(after.open().cup, first, 'one choice was made: it stays');
  assert.equal(today().done, false);
  game.cup = playOut(game.cup);
  after.follow(game, nameIn('pop'));
  assert.equal(today().done, true);
  assert.equal(today().champion, nameIn('pop')(game.cup.entrants[result(game.cup).champion]));
});

test('the last choice taken back and made differently: another champion, the same day', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const cup = createToday({ side: 'pop', top: top.pop }), game = gameOf(cup.open().cup);
  game.cup = playOut(game.cup);
  cup.follow(game, nameIn('pop'));
  const first = today().champion;
  game.cup = undo(game.cup);
  cup.follow(game, nameIn('pop'));
  assert.equal(today().row, 1, 'the day was played, whatever is taken back');
  game.cup = choose(game.cup, 1);
  cup.follow(game, nameIn('pop'));
  assert.notEqual(today().champion, first);
  assert.deepEqual(readDaily(saved.get(STORE)).done, ['2026-12-26']);
});

test('begun before midnight and finished after it: it counts for the day it was begun', (t) => {
  clock(t, '2026-12-26T23:58:00');
  note('2026-12-25', { side: 'kpop', cup: encodeCup('song', createCup(draw('2026-12-25', ids('kpop')).map(codeOf))), done: true });
  const pop = createToday({ side: 'pop', top: top.pop }), game = gameOf(pop.open().cup);
  game.cup = choose(game.cup, 0);
  pop.follow(game, nameIn('pop'));
  assert.deepEqual([pop.about(game).day, pop.about(game).now], ['26 December', true]);
  t.mock.timers.setTime(at('2026-12-27T00:03:00').getTime());
  game.cup = playOut(game.cup);
  pop.follow(game, nameIn('pop'));
  assert.deepEqual(readDaily(saved.get(STORE)).done, ['2026-12-25', '2026-12-26']);
  assert.deepEqual([today().done, today().row, today().side], [false, 2, 'anime'], 'and the cup of the new day waits');
  assert.deepEqual([pop.about(game).day, pop.about(game).now], ['26 December', false], 'still the cup of its day, which is not today');
});

test('only that cup counts: not one of artists, nor another draw, nor one of the day before that was never begun', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const pop = createToday({ side: 'pop', top: top.pop }), codes = draw('2026-12-26', ids('pop')).map(codeOf);
  for (const game of [{ kind: 'artist', cup: createCup(codes) }, { kind: 'song', cup: createCup([...codes].reverse()) }, { kind: 'song', cup: createCup(draw('2026-12-25', ids('pop')).map(codeOf)) }]) {
    game.cup = playOut(game.cup);
    pop.follow(game, () => 'x');
    assert.equal(pop.about(game), null);
  }
  assert.equal(today().done, false);
  assert.equal(saved.has(STORE), false);
});

test('weeks later it still is the cup of its day, and what is chosen in it then counts for no day', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const pop = createToday({ side: 'pop', top: top.pop }), game = gameOf(pop.open().cup), begun = { ...game, cup: choose(game.cup, 0) };
  pop.follow(begun, nameIn('pop'));
  for (let i = 1; i <= 40; i++) { const day = dayAfter('2026-12-26', i); note(day, { side: sideOf(day), cup: encodeCup('song', createCup(draw(day, ids(sideOf(day))).map(codeOf))), done: false }); }
  for (const later of ['2026-12-28', '2026-12-30', '2027-02-04']) {
    t.mock.timers.setTime(at(`${later}T09:00:00`).getTime());
    assert.deepEqual([pop.about(begun).day, pop.about(begun).now], ['26 December', false], later);
    pop.follow({ ...begun, cup: playOut(begun.cup) }, nameIn('pop'));
    assert.deepEqual([readDaily(saved.get(STORE)).done, cupOf('2026-12-26').champion], [[], null], `${later}: it was not finished on its day`);
  }
  const days = Object.keys(readDaily(saved.get(STORE)).cups);
  assert.equal(days.length, 41);
  assert.equal(pop.about({ kind: 'artist', cup: begun.cup }), null);
});

// ---------- kept, damaged, restored ----------
test('a second browser: the days are joined, the row grows and never shrinks, twice is the same as once', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const cup = (day) => encodeCup('song', createCup(draw(day, ids(sideOf(day))).map(codeOf))), play = (day, champion) => note(day, { side: sideOf(day), cup: cup(day), done: !!champion, champion });
  play('2026-12-23', 'A'); play('2026-12-25', 'B');
  const file = exportAll();
  saved.clear();
  play('2026-12-24', 'C'); play('2026-12-26', 'D'); play('2026-12-25', null);
  assert.equal(today().row, 1);
  assert.equal(importAll(file).ok, true);
  assert.deepEqual([today().row, today().champion, cupOf('2026-12-25').champion], [4, 'D', 'B']);
  const once = saved.get(STORE);
  importAll(file);
  assert.equal(saved.get(STORE), once);
});

test('what is damaged is left out, and the rest is used', () => {
  for (const text of [null, '', 'x', '[]', '7', '{"v":2,"done":["2026-12-26"]}', '{"v":1}', '{"v":1,"done":7,"cups":[]}']) assert.deepEqual(readDaily(text), { done: [], cups: {} }, String(text));
  const good = `1.s.${'A'.repeat(40)}`;
  const kept = readDaily(`{"v":1,"done":["2026-12-26","2026-02-31",7,null,"2026-12-26"],"cups":{"__proto__":{"side":"pop"},"2026-12-26":{"side":"pop","cup":"${good}","champion":5},"2026-12-25":{"side":"rock","cup":"${good}"},"2026-12-24":{"side":"bollywood","cup":"<b>"}}}`);
  assert.deepEqual(kept, { done: ['2026-12-26'], cups: { '2026-12-26': { side: 'pop', cup: good, champion: null } } });
  assert.equal(dailyRule.read('{"v":1,"done":["nonsense"]}'), undefined);
});

test('storage that is full or blocked: the day counts for this visit', (t) => {
  clock(t, '2026-12-26T09:00:00');
  const set = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try {
    note('2026-12-26', { side: 'pop', cup: `1.s.${'A'.repeat(40)}`, done: true, champion: 'X' });
    assert.deepEqual([today().done, today().champion], [true, 'X']);
  } finally { localStorage.setItem = set; }
  note('2026-12-26', { side: 'pop', cup: `1.s.${'A'.repeat(40)}`, done: true, champion: 'X' });
  assert.ok(saved.has(STORE), 'and is written as soon as there is room');
});
