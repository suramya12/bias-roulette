import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZES, bracket, choose, compare, createCup, drawEntrants, isDone, match, matchCount, ranking, result, roundName, undo } from '../pop/src/cup/rules.js';

const names = (n) => Array.from({ length: n }, (_, i) => `e${i}`);
const play = (cup, side) => { while (!isDone(cup)) cup = choose(cup, typeof side === 'function' ? side(match(cup)) : side); return cup; };
const seeded = (seed) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

for (const size of SIZES) {
  test(`a cup of ${size} runs through every round and ends with one champion`, () => {
    let cup = createCup(names(size));
    const seen = [];
    while (!isDone(cup)) { const m = match(cup); seen.push(`${m.size}:${m.index}`); cup = choose(cup, m.pair[0] > m.pair[1] ? 0 : 1); } // the higher slot always wins
    assert.equal(seen.length, size - 1);
    assert.equal(matchCount(cup), size - 1);
    const want = [];
    for (let n = size; n > 1; n /= 2) for (let i = 0; i < n / 2; i++) want.push(`${n}:${i}`);
    assert.deepEqual(seen, want);
    const end = result(cup);
    assert.equal(end.champion, size - 1);
    assert.equal(end.runnerUp, size / 2 - 1);
    assert.deepEqual(end.semis, [size / 4 - 1, (size * 3) / 4 - 1]);
    assert.deepEqual(end.path.map((step) => step.size), Array.from({ length: Math.log2(size) }, (_, i) => size / 2 ** i));
    assert.equal(end.path[0].beat, size - 2);
    assert.equal(end.path.at(-1).beat, end.runnerUp);
    assert.equal(match(cup), null);
    assert.throws(() => choose(cup, 0));
    const order = ranking(cup);
    assert.deepEqual([...order].sort((a, b) => a - b), names(size).map((_, i) => i), 'everybody is ranked once');
    assert.deepEqual(order.slice(0, 2), [end.champion, end.runnerUp]);
    assert.deepEqual(new Set(order.slice(2, 4)), new Set(end.semis));
  });
}

test('undo goes back one choice at a time to the start, and no further', () => {
  const start = createCup(names(8));
  let cup = play(start, 1);
  for (let left = 6; left >= 0; left--) { cup = undo(cup); assert.equal(cup.picks.length, left); }
  assert.deepEqual(cup, start);
  assert.equal(undo(cup), cup);
  const one = choose(start, 0);
  assert.equal(start.picks.length, 0, 'a cup never changes');
  assert.deepEqual(choose(undo(one), 1).picks, [1]);
});

test('a cup is refused when it does not fit', () => {
  for (const bad of [names(7), names(12), names(64), [], null, [...names(7), 'e0']]) assert.throws(() => createCup(bad));
  for (const picks of [[2], ['1'], [null], Array(8).fill(0), 'x']) assert.throws(() => createCup(names(8), picks));
  for (const side of [2, -1, '0', null, undefined, true]) assert.throws(() => choose(createCup(names(8)), side));
});

test('what is not decided yet is null in the bracket', () => {
  const rounds = bracket(createCup(names(8), [1, 0]));
  assert.deepEqual(rounds.map((r) => r.length), [4, 2, 1]);
  assert.deepEqual(rounds[1][0], { pair: [1, 2], pick: null });
  assert.deepEqual(rounds[2][0].pair, [null, null]);
});

test('the comparison counts the first round, the champion and the final four, checked by hand', () => {
  const base = createCup(names(8));
  // Mine: 0 2 4 6 -> 0 4 -> 0. Theirs: 0 3 4 7 -> 0 7 -> 7.
  const mine = createCup(base.entrants, [0, 0, 0, 0, 0, 0, 0]), theirs = createCup(base.entrants, [0, 1, 0, 1, 0, 1, 1]);
  const c = compare(mine, theirs);
  assert.equal(result(theirs).champion, 7);
  assert.equal(c.of, 4);
  assert.equal(c.same, 2);
  assert.equal(c.champion, false);
  assert.equal(c.four, 2); // {0,4,2,6} and {7,0,3,4} share 0 and 4
  assert.equal(compare(mine, mine).champion, true);
  assert.equal(compare(mine, mine).four, 4);
  const without = compare(mine, theirs, (slot) => slot !== 1);
  assert.equal(without.of, 3);
  assert.equal(without.same, 1);
  assert.equal(compare(base, theirs), null);
});

test('rounds have names', () => {
  assert.deepEqual([32, 16, 8, 4, 2].map(roundName), ['Round of 32', 'Round of 16', 'Quarter-final', 'Semi-final', 'Final']);
});

test('a draw has everybody once, one per artist while others are left, and close first matches', () => {
  const pool = Array.from({ length: 60 }, (_, i) => ({ i, by: `a${i % 30}` }));
  for (let seed = 1; seed < 60; seed++) {
    const drawn = drawEntrants(pool, 16, (x) => x.by, seeded(seed));
    assert.equal(drawn.length, 16);
    assert.equal(new Set(drawn).size, 16);
    assert.equal(new Set(drawn.map((x) => x.by)).size, 16);
    const ranks = drawn.map((x) => x.i).sort((a, b) => a - b);
    for (let k = 0; k < 16; k += 2) assert.equal(Math.abs(ranks.indexOf(drawn[k].i) - ranks.indexOf(drawn[k + 1].i)), 1);
  }
  const few = drawEntrants(pool.slice(0, 40), 32, (x) => x.by, seeded(5));
  assert.equal(new Set(few).size, 32, 'more places than artists: some come twice, songs never');
});
