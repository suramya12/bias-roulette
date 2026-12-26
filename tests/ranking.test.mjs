import test from 'node:test';
import assert from 'node:assert/strict';
import { ENOUGH, rank } from '../src/ranking.js';
import { cupsRule, readCups, withDial, writeCups } from '../pop/src/cup/store.js';
import { codeOf } from '../pop/src/cup/link.js';
import { bracket, choose, createCup, isDone, match } from '../pop/src/cup/rules.js';

/** Songs with a number; the visitor likes the lower one better, `wrong` of the time not. */
function visitor(seed = 1, wrong = 0, count = 100) {
  const random = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 1 >>> 0) / 2 ** 32), names = Array.from({ length: count }, (_, i) => codeOf(`song ${i}`)), of = new Map(names.map((code, i) => [code, i]));
  const play = (codes) => { let cup = createCup(codes); while (!isDone(cup)) { const [a, b] = match(cup).pair.map((slot) => of.get(cup.entrants[slot])); cup = choose(cup, (a < b) !== (random() < wrong) ? 0 : 1); } return { kind: 'song', cup }; };
  const some = (size, from = count) => { const all = names.slice(0, from), out = []; while (out.length < size) out.push(...all.splice(Math.floor(random() * all.length), 1)); return out; };
  return { play, some, of, random };
}
const orderOf = ({ rows }) => rows.map(({ code, place }) => `${place} ${code}`);

test('too little to say: no ranking before twenty choices in two cups', () => {
  const { play, some } = visitor();
  assert.deepEqual(rank([]), { choices: 0, cups: 0, once: 0, rows: [] });
  const one = rank([play(some(32))]);
  assert.deepEqual([one.choices, one.cups, one.rows.length], [31, 1, 0], 'one large cup is a bracket, not a ranking');
  const small = rank([play(some(8)), play(some(8))]);
  assert.ok(small.choices < ENOUGH && !small.rows.length);
  assert.ok(rank([play(some(16)), play(some(16))]).rows.length > 0);
});

test('whoever always decides the same way gets that order back', () => {
  const { play, some, of } = visitor(3), games = Array.from({ length: 40 }, () => play(some(8, 12)));
  const list = rank(games).rows.map(({ code }) => of.get(code));
  assert.deepEqual(list, [...list].sort((a, b) => a - b));
  assert.equal(list.length, 12);
});

test('with choices that contradict each other the order is still close', () => {
  const { play, some, of } = visitor(5, 0.1), { rows } = rank(Array.from({ length: 30 }, () => play(some(16))));
  let right = 0, all = 0;
  rows.forEach((a, i) => rows.slice(i + 1).forEach((b) => { if (a.place < b.place) { all++; right += of.get(a.code) < of.get(b.code); } }));
  assert.ok(right / all > 0.78, `${(right / all).toFixed(2)} of all pairs are right`);
});

test('the same choices give the same list, whatever cup came first, and after a backup', () => {
  const { play, some, random } = visitor(7, 0.2), games = Array.from({ length: 12 }, () => play(some(16)));
  const first = JSON.stringify(rank(games));
  for (let i = 0; i < 20; i++) assert.equal(JSON.stringify(rank([...games].sort(() => random() - 0.5))), first);
  const text = writeCups(games);
  assert.equal(JSON.stringify(rank(readCups(text))), first);
  assert.equal(JSON.stringify(rank(readCups(JSON.stringify(cupsRule.merge(undefined, cupsRule.read(text)))))), first);
});

test('a choice against a strong song counts more than one against a weak song', () => {
  const [top, a, b, ...low] = Array.from({ length: 10 }, (_, i) => codeOf(`t ${i}`)), duel = (won, lost) => ({ won, lost });
  // a and b both won half of theirs: a against the song that beats all others, b against songs that lose to it
  const list = [...low.map((one) => duel(top, one)), duel(top, a), duel(a, top), duel(b, low[0]), duel(low[0], b), duel(b, low[1]), duel(low[1], b)];
  const { rows } = rank(asCups(list, 3)), place = (code) => rows.find((row) => row.code === code).place;
  assert.equal(rows[0].code, top);
  assert.ok(place(a) < place(b), 'one of two against the best is worth more than two of four against the last ones');
});
/** Pairs as they are, as cups whose first match they are. `times`: the same again, so that there is enough to say. */
function asCups(list, times) {
  return Array.from({ length: times }, () => list).flat().map(({ won, lost }, i) => ({ kind: 'song', cup: createCup([won, lost, ...Array.from({ length: 6 }, (_, k) => codeOf(`fill ${i} ${k}`))], [0]) }));
}

test('songs that nobody can tell apart share a number, and the next one counts on', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(codeOf), { rows } = rank(asCups([{ won: a, lost: c }, { won: b, lost: d }, { won: a, lost: b }, { won: b, lost: a }], 6));
  assert.deepEqual(rows.map(({ place }) => place), [1, 1, 3, 3]);
  assert.deepEqual(rows.slice(0, 2).map(({ code }) => code), [a, b].sort(), 'in an order that is always the same');
});

test('only own choices of songs count: what the dial decided, artists and songs that are gone are left out', () => {
  const { play, some } = visitor(9), games = [play(some(16)), play(some(16))], all = rank(games);
  assert.equal(rank([...games, { ...play(some(16)), kind: 'artist' }]).choices, all.choices);
  assert.equal(rank(games.map((game) => ({ ...game, dial: '1'.repeat(15) }))).choices, 0);
  assert.equal(rank([{ ...games[0], dial: '010' }, games[1]]).choices, all.choices - 1);
  const [code] = games[0].cup.entrants, met = bracket(games[0].cup).flat().filter(({ pair }) => pair.includes(0)).length;
  const without = rank(games, (one) => one !== code);
  assert.ok(without.choices <= all.choices - met);
  assert.ok(without.rows.every((row) => row.code !== code));
});

test('a song that was asked about once is not in the list, and is counted', () => {
  const { play, some } = visitor(11), { rows, once } = rank([play(some(16)), play(some(16))]);
  assert.ok(rows.every(({ won, lost }) => won + lost >= 2));
  assert.ok(once > 0);
});

test('the cup keeps which matches the dial decided, also after one is taken back', () => {
  const { play, some } = visitor(2), done = play(some(8));
  let game = { ...done, cup: createCup(done.cup.entrants) };
  for (const byDial of [false, true, false]) game = { ...game, dial: withDial(game, byDial), cup: choose(game.cup, 0) };
  assert.equal(game.dial, '010');
  assert.equal(readCups(writeCups([game]))[0].dial, '010');
  const back = { ...game, cup: createCup(game.cup.entrants, [0]) };
  assert.equal(readCups(writeCups([back]))[0].dial, undefined, 'taken back: that match is open again');
  assert.equal(withDial(back, false), '00');
  assert.equal(readCups('{"v":1,"cups":[{"cup":"' + `1.s.${done.cup.entrants.join('')}` + '","picks":"01","dial":"0x"}]}')[0].dial, undefined);
});

test('the work does not explode: ten times the cups a browser keeps, with a thousand songs, are ranked all the same', () => {
  // Half a second on a laptop, and the forty that are kept a tenth of one. The limit is far above what a slow and busy computer
  // needs, so it says nothing about speed. A method that compares every choice with every other one takes minutes.
  const { play, some } = visitor(4, 0.2, 1000), games = Array.from({ length: 400 }, () => play(some(32)));
  const start = performance.now(), { choices, rows } = rank(games), took = performance.now() - start;
  assert.deepEqual([choices, rows.length], [400 * 31, 1000]);
  assert.ok(took < 20_000, `${Math.round(took)} ms`);
});
