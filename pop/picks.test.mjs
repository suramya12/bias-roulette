import test from 'node:test';
import assert from 'node:assert/strict';
import { bandOf, drawTick, given, LEAST, MOST, namedBy, slicesOf } from './src/picks/votes.js';
import { createWheel, joinWheels, nameOf, normalizeWheel, progressOf } from './src/picks/wheel.js';
import { createSearch } from './src/picks/search.js';

const song = (id, title = id) => ({ kind: 'song', id, title });
/** The same numbers in every run. */
function dice(seed) { let x = seed; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }

// ---------- decide together ----------
test('the same pick by several people is one slice, as many times wider', () => {
  const slices = slicesOf([song('a'), song('b'), song('a'), { kind: 'artist', id: 'a', title: 'a' }, song('a')]);
  assert.deepEqual(slices.map(({ votes, first }) => [votes, first]), [[3, 0], [1, 3], [1, 4]], 'an artist and a song of the same name are two things');
  const { count, slices: drawn } = bandOf(slices, 6);
  assert.equal(count, 30);
  assert.deepEqual(drawn.map(({ at, size }) => [at, size]), [[0, 18], [18, 6], [24, 6]]);
});

test('3 votes to 1 land near 75 % over 10,000 spins, and what the pointer shows is what was drawn', () => {
  for (const each of [4, 6]) for (const seed of [1, 2, 3]) {
    const slices = slicesOf([song('three'), song('one'), song('three'), song('three')]), band = bandOf(slices, each), rand = dice(seed);
    let hits = 0;
    for (let i = 0; i < 10_000; i++) {
      const tick = drawTick(slices, each, rand), won = band.of(tick);
      assert.notEqual(tick % each, 0, 'never on a border');
      const under = band.slices.find(({ at, size }) => tick > at && tick < at + size);
      assert.equal(under.name, won.pick.title, 'the slice under the pointer');
      if (won.pick.id === 'three') hits++;
    }
    assert.ok(Math.abs(hits / 10_000 - 0.75) < 0.015, `${hits} of 10,000`);
  }
});

test('every person counts the same, from 2 to 12', () => {
  assert.deepEqual([LEAST, MOST], [2, 12]);
  for (let people = LEAST; people <= MOST; people++) {
    const slices = slicesOf(Array.from({ length: people }, (_, i) => song(`s${i}`))), hits = new Map(), rand = dice(people), band = bandOf(slices, 6);
    for (let i = 0; i < 6000; i++) { const { id } = band.of(drawTick(slices, 6, rand)).pick; hits.set(id, (hits.get(id) ?? 0) + 1); }
    assert.equal(hits.size, people);
    for (const n of hits.values()) assert.ok(Math.abs(n / 6000 - 1 / people) < 0.03, `${people} people: ${n}`);
  }
});

test('who named it, in words', () => {
  const picks = [{ ...song('a'), name: 'Ana' }, song('a'), song('b'), song('b'), song('b')], [a, b] = slicesOf(picks);
  assert.equal(namedBy(a, picks), 'Ana and person 2');
  assert.equal(namedBy(b, picks), '3 people');
  assert.equal(namedBy(slicesOf([song('x')])[0], [song('x')]), 'Person 1');
});

test('a pick that was taken back leaves the others the number they had', () => {
  const picks = given([{}, song('b'), { name: 'Cleo' }, song('d'), { ...song('b'), name: 'Eve' }]), [b, d] = slicesOf(picks);
  assert.equal(picks.length, 3);
  assert.equal(namedBy(b, picks), 'Person 2 and Eve');
  assert.equal(namedBy(d, picks), 'Person 4');
  assert.deepEqual([b.votes, d.votes], [2, 1]);
});

// ---------- my wheel ----------
const KEY = 'test.wheel.v1';
const makeStorage = (start) => { const map = new Map(start === undefined ? [] : [[KEY, typeof start === 'string' ? start : JSON.stringify(start)]]); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), get saved() { return JSON.parse(map.get(KEY)); }, raw: () => map.get(KEY) }; };
const people = Array.from({ length: 80 }, (_, i) => ({ name: `Artist ${i}`, n: 2 }));
// every song names its artists, and is in memory unless a test says otherwise
const songs = new Map(people.flatMap((artist, i) => [`a${i}`, `b${i}`].map((id) => [id, { id, of: [artist] }])));
const make = (storage, cards = { a: [], s: [] }, artists = people, { known = (id) => songs.get(id), allSongs = async () => {} } = {}) => createWheel({ key: KEY, artists, cards: () => cards, known, allSongs, storage });

test('a new visitor has every artist on the dial, and nothing is stored', () => {
  const storage = makeStorage(), wheel = make(storage);
  assert.equal(wheel.pool().length, people.length);
  assert.deepEqual([wheel.on, wheel.left, wheel.mine().length], ['all', false, 0]);
  assert.equal(storage.getItem(KEY), null);
});

test('the wheel has exactly the marked artists: with 1, 2, 24 and 60 of them, and with none', () => {
  for (const n of [0, 1, 2, 24, 60]) {
    const storage = makeStorage(), wheel = make(storage), names = people.slice(5, 5 + n).map(({ name }) => name);
    for (const name of names.toReversed()) wheel.mark(name);
    wheel.use({ on: 'mine' });
    assert.deepEqual(wheel.pool().map(({ name }) => name), names, 'in the order of the dial');
    if (n) assert.equal(storage.saved.v, 1);
    assert.deepEqual(make(storage).pool(), wheel.pool(), 'the same after a reload');
  }
});

test('an artist who left the catalogue stays stored, is not shown, and comes back', () => {
  const storage = makeStorage({ v: 1, names: ['Gone', 'Artist 1'], on: 'mine', left: false }), wheel = make(storage);
  assert.deepEqual(wheel.pool().map(({ name }) => name), ['Artist 1']);
  wheel.mark('Artist 2');
  wheel.mark('Artist 1', false);
  assert.deepEqual(storage.saved.names, ['Gone', 'Artist 2']);
  assert.deepEqual(make(storage, undefined, [...people, { name: 'Gone', n: 1 }]).mine().map(({ name }) => name), ['Artist 2', 'Gone']);
  wheel.mark('Nobody');
  assert.equal(storage.saved.names.includes('Nobody'), false, 'only artists of the side can be marked');
});

test('only artists of whom something is not won yet', () => {
  const cards = { a: ['Artist 0', 'Artist 1', 'Artist 2'], s: ['a0', 'b0', 'a1', 'b2', 'a3', 'b3'] };
  assert.deepEqual(people.slice(0, 5).filter(progressOf(cards, (id) => songs.get(id)).unfinished).map(({ name }) => name), ['Artist 1', 'Artist 2', 'Artist 3', 'Artist 4']);
  const wheel = make(makeStorage(), cards);
  wheel.mark('Artist 0');
  wheel.use({ on: 'mine', left: true });
  assert.deepEqual(wheel.pool(), []);
  wheel.mark('Artist 1');
  assert.deepEqual(wheel.pool().map(({ name }) => name), ['Artist 1']);
  assert.equal(wheel.pool('all').length, people.length - 1, 'and what the other wheel would have');
  assert.equal(wheel.on, 'mine', 'without turning it on');
});

test('who is finished waits for the songs that say so, and only when one of them could be the last', async () => {
  const cards = { a: ['Artist 0', 'Artist 1'], s: ['a0', 'b0', 'a1'] }, here = new Map([['a0', songs.get('a0')]]);
  let line = false, asked = 0;
  const allSongs = async () => { asked++; if (!line) throw new Error('offline'); for (const [id, song] of songs) here.set(id, song); };
  const wheel = make(makeStorage(), cards, people, { known: (id) => here.get(id), allSongs });
  assert.equal(wheel.doubt, false, 'everybody is on the dial: nobody has to know');
  await wheel.settle();
  assert.equal(asked, 0);
  wheel.use({ left: true });
  assert.equal(wheel.doubt, true, 'b0 is won, and nobody knows whose song it is');
  assert.equal(wheel.pool().length, people.length, 'until then nobody is left out');
  await assert.rejects(wheel.settle());
  line = true;
  await wheel.settle();
  assert.deepEqual([wheel.doubt, wheel.pool().length, asked], [false, people.length - 1, 2]);
  assert.equal(make(makeStorage({ v: 1, names: [], left: true }), { a: [], s: ['b5'] }, people, { known: () => undefined }).doubt, false, 'an artist who is not won is not finished');
});

test('the wheel has one name, on Spin and in the Cup', () => {
  assert.deepEqual([['all', false], ['all', true], ['mine', false], ['mine', true]].map(([on, left]) => nameOf({ on, left }, 'star')), ['All stars', 'All stars, unfinished', 'My wheel', 'My wheel, unfinished']);
});

test('two tabs lose nothing of each other, and tell the page', () => {
  const storage = makeStorage(), one = make(storage), two = make(storage);
  let told = 0;
  one.onChange(() => told++);
  two.mark('Artist 3');
  one.mark('Artist 4');
  assert.deepEqual(storage.saved.names, ['Artist 3', 'Artist 4']);
  two.use({ on: 'mine' });
  one.sync(); one.sync();
  assert.equal(told, 2, 'its own change, and the other tab once');
  assert.equal(one.on, 'mine');
});

test('damaged values give an empty wheel, blocked storage counts for this visit, a later version is left alone', () => {
  for (const bad of ['', 'x', 'null', '[]', '7', '{"names":"IU"}', '{"names":[null,7,"",{}],"on":"__proto__","left":"yes"}']) {
    const wheel = make(makeStorage(bad));
    assert.deepEqual([wheel.on, wheel.left, wheel.mine().length, wheel.pool().length], ['all', false, 0, people.length], bad);
  }
  const blocked = make({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
  blocked.mark('Artist 1');
  blocked.use({ on: 'mine' });
  assert.equal(blocked.pool().length, 1);
  const text = '{"v":2,"names":{"new":"shape"}}', storage = makeStorage(text), wheel = make(storage);
  wheel.mark('Artist 1');
  assert.equal(storage.raw(), text);
  assert.equal(wheel.has('Artist 1'), true);
});

test('a backup joins the names of both wheels', () => {
  const here = normalizeWheel({ v: 1, names: ['A', 'B'], on: 'all' }), file = normalizeWheel({ v: 1, names: ['B', 'C'], on: 'mine', left: true });
  assert.deepEqual(joinWheels(here, file), { v: 1, names: ['A', 'B', 'C'], on: 'mine', left: true });
  assert.deepEqual(joinWheels(undefined, file), file);
});

test('a name that was taken off does not come back with an older backup, unless it was marked again', () => {
  const storage = makeStorage(), wheel = make(storage), read = () => normalizeWheel(JSON.parse(storage.raw()));
  for (const n of [1, 2, 3]) wheel.mark(`Artist ${n}`);
  assert.ok(!('off' in read()), 'nothing was taken off');
  const file = read();
  wheel.mark('Artist 2', false);
  wheel.mark('Artist 3', false);
  wheel.mark('Artist 3');
  assert.deepEqual(read().off, ['Artist 2']);
  const joined = joinWheels(read(), file);
  assert.deepEqual([joined.names, joined.off], [['Artist 1', 'Artist 3'], ['Artist 2']]);
  assert.deepEqual(joinWheels(joined, file), joined, 'also the second time');
  // The other way round: taken off in the file, on the wheel here.
  assert.deepEqual(joinWheels(file, read()).names.toSorted(), ['Artist 1', 'Artist 2', 'Artist 3']);
  assert.deepEqual(joinWheels(undefined, file), file, 'a browser without a wheel gets the one of the file');
  assert.deepEqual(normalizeWheel({ v: 1, names: ['A'], off: ['A', 'B', 7, 'B'] }).off, ['B'], 'a name is on it or off it');
});

// ---------- search ----------
test('the search finds artists and songs without accents, in any order of words, the best first', () => {
  const find = createSearch({
    artists: [{ name: 'Rosé', group: 'BLACKPINK' }, { name: 'Rosalía' }, { name: 'Guns N’ Roses' }],
    songs: [{ t: 'On The Ground', by: 'Rosé' }, { t: 'Rose', by: 'Somebody' }, { t: 'Naatu Naatu', film: 'RRR' }],
  });
  assert.deepEqual(find('ROSE').artists.map((a) => a.name), ['Rosé', 'Guns N’ Roses']);
  assert.deepEqual(find('rose').songs.map((s) => s.t), ['Rose', 'On The Ground']);
  assert.deepEqual(find('ground rose').songs.map((s) => s.t), ['On The Ground']);
  assert.deepEqual(find('rrr').songs.map((s) => s.t), ['Naatu Naatu']);
  for (const mark of ["'", '’', '‘', '`', '´', 'ʼ']) assert.deepEqual(find(`guns n${mark} r`).artists.map((a) => a.name), ['Guns N’ Roses'], mark);
  assert.deepEqual(find('blackpink').artists.length, 1);
  assert.deepEqual(find('  '), { artists: [], songs: [], more: 0 });
  assert.equal(find('ro', 2).more, 3);
});
