import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/game.js';

test('rarity tiers follow overall rank', () => {
  assert.equal(G.songRarity(1).id, 'legendary');
  assert.equal(G.songRarity(10).id, 'legendary');
  assert.equal(G.songRarity(11).id, 'epic');
  assert.equal(G.songRarity(30).id, 'epic');
  assert.equal(G.songRarity(31).id, 'rare');
  assert.equal(G.songRarity(100).id, 'rare');
  assert.equal(G.songRarity(101).id, 'common');
});

test('number formatting', () => {
  assert.equal(G.fmt(9_169_793_729), '9.17B');
  assert.equal(G.fmt(12_400_000_000), '12.4B');
  assert.equal(G.fmt(845_000_000), '845M');
  assert.equal(G.fmt(45_300_000), '45.3M');
});

test('top100 is ordered and unique', () => {
  const songs = [{ id: 'b', o: 2 }, { id: 'a', o: 1 }, { id: 'a', o: 1 }, { id: 'c', o: 101 }];
  assert.deepEqual(G.top100(songs).map((s) => s.id), ['a', 'b']);
});

test('collect marks new cards once', () => {
  let { col, isNew } = G.collect({}, 'song', 'x');
  assert.ok(isNew);
  ({ col, isNew } = G.collect(col, 'song', 'x'));
  assert.ok(!isNew);
  assert.deepEqual(col.s, ['x']);
});

test('wheelSongs dedupes and caps', () => {
  const byId = new Map([['a', { id: 'a' }], ['b', { id: 'b' }]]);
  assert.deepEqual(G.wheelSongs({ songs: ['a', 'a', 'b', 'zz'] }, byId).map((s) => s.id), ['a', 'b']);
});

test('no song is dealt twice before all had their turn, and then they come back', () => {
  const pool = Array.from({ length: 20 }, (_, i) => ({ id: 's' + i })), rand = G.rng(7), shown = new Set();
  let last = null;
  for (let round = 0; round < 3; round++) {
    const seen = new Set();
    for (let k = 0; k < pool.length; k++) {
      const [song] = G.deal(pool, 1, shown, rand);
      shown.add(song.id); seen.add(song.id);
      last = song;
    }
    assert.equal(seen.size, 20);
  }
  assert.ok(last);
  assert.equal(new Set(G.deal(pool, 12, new Set(), rand)).size, 12);
});

test('Duel: draw 5 distinct finalists, then first to 3 wins', () => {
  const d = new G.Duel(100, { rand: G.rng(7) });
  for (let k = 0; k < 5; k++) assert.equal(d.spin().kind, 'draw');
  assert.equal(new Set(d.fin).size, 5);
  assert.equal(d.phase, 'duel');
  assert.equal(d.wheel().length, 10);
  let ev;
  do { ev = d.spin(); assert.equal(ev.kind, 'hit'); assert.equal(d.wheel()[ev.segment].index, ev.index); } while (!ev.won);
  assert.equal(Math.max(...d.hits), 3);
  assert.ok(d.fin.includes(d.winner));
});

test('Duel: a Quick round draws 3 finalists, then first to 2 wins', () => {
  const d = new G.Duel(100, { finalists: 3, target: 2, rand: G.rng(7) });
  assert.equal(d.needed, 3);
  for (let i = 0; i < 3; i++) assert.equal(d.spin().kind, 'draw');
  assert.equal(d.phase, 'duel');
  let last;
  while (d.phase !== 'done') last = d.spin();
  assert.equal(last.hits, 2);
  assert.equal(new G.Duel(2, { finalists: 3, target: 2 }).needed, 2);
});

test('Duel: small pools draw everything, one item wins at once', () => {
  const d = new G.Duel(3, { rand: G.rng(1) });
  for (let k = 0; k < 3; k++) d.spin();
  assert.equal(d.phase, 'duel');
  assert.equal(new G.Duel(1).winner, 0);
});

test('score averages the stats that exist and never returns NaN', () => {
  assert.equal(G.score({ s: 4, v: 2 }), 3);
  assert.equal(G.score({ v: 2 }), 2);
  assert.equal(G.score({ s: 6, v: 0 }), 6);
  assert.equal(G.score({}), 0);
});

test('Duel: every name has the same chance in a draw, and every finalist in the showdown', () => {
  const N = 30000, first = new Array(10).fill(0), hits = new Array(3).fill(0), rand = G.rng(3);
  for (let i = 0; i < N; i++) {
    const d = new G.Duel(10, { finalists: 3, target: 2, rand });
    first[d.spin().index]++;
    d.spin(); d.spin();
    hits[d.spin().finalist]++;
  }
  for (const n of first) assert.ok(Math.abs(n - N / 10) < N / 10 * 0.08, `drawn ${n} times`);
  for (const n of hits) assert.ok(Math.abs(n - N / 3) < N / 3 * 0.08, `hit ${n} times`);
});
