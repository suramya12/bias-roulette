import assert from 'node:assert/strict';
import test from 'node:test';

// The same file draws, and asks for these two as soon as it is loaded. Nothing is drawn here.
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
const { createDeck } = await import('../pop/src/cup/parts.js');

// What a cup is drawn from, when not every song is in memory: only the best known ones are there at the start.
const artists = Array.from({ length: 40 }, (_, i) => ({ name: `Artist ${i}`, power: 40 - i, kind: 'group' }));
const songs = artists.flatMap(({ name }, i) => Array.from({ length: 6 }, (_, n) => ({ id: `v${String(i).padStart(4, '0')}_${String(n).padStart(5, '0')}`, t: `Song ${i}.${n}`, by: name, o: n * 40 + i })));
const top = songs.filter(({ o }) => o < 100).sort((a, b) => a.o - b.o);

function setup(names, { on = 'mine', fail = false } = {}) {
  const asked = { artists: [], all: 0 }, line = { fail };
  const answer = async (value) => { if (line.fail) throw new Error('offline'); return value; };
  const own = artists.filter(({ name }) => names.includes(name));
  const deck = createDeck({
    config: { noun: 'artist' }, deck: { artists }, top, portraits: {},
    songsOf: (artist) => { asked.artists.push(artist.name); return answer(songs.filter(({ by }) => by === artist.name)); },
    allSongs: () => { asked.all++; return answer(songs); },
    wheel: { on, pool: () => (on === 'mine' ? own : artists), mine: () => own },
  });
  return { deck, asked, line };
}

test('a cup of the best known songs asks for nothing', () => {
  const { deck, asked } = setup([]), codes = deck.draw('song', 16);
  assert.equal(deck.need('song', codes), null);
  assert.ok(codes.every((code) => !deck.entrant('song', code).gone));
  assert.deepEqual(asked, { artists: [], all: 0 });
});

test('a cup from my wheel holds only songs of the artists on it', async () => {
  const names = ['Artist 31', 'Artist 35', 'Artist 38'], { deck, asked } = setup(names);
  assert.equal(deck.fits('song', 16, 'mine'), null, 'nothing is there before it was asked for');
  await deck.gather();
  await deck.gather();
  assert.deepEqual(asked.artists, names, 'what is known is not asked for twice');
  assert.deepEqual([deck.count('song', 'mine'), deck.fits('song', 32, 'mine'), deck.fits('artist', 8, 'mine')], [18, 16, null]);
  const codes = deck.draw('song', 16, 'mine');
  assert.equal(new Set(codes).size, 16);
  assert.ok(codes.every((code) => names.includes(deck.entrant('song', code).song.by)));
  assert.equal(deck.need('song', codes), null);
});

test('the wheel can be marked while Spin has all of them, and a cup can still be drawn from it', async () => {
  const { deck } = setup(artists.slice(20, 30).map(({ name }) => name), { on: 'all' });
  assert.deepEqual(deck.mine, { any: true, on: false });
  await deck.gather();
  assert.equal(deck.fits('artist', 32, 'mine'), 8);
  const drawn = deck.draw('artist', 8, 'mine').map((code) => deck.entrant('artist', code).name);
  assert.ok(drawn.every((name) => Number(name.slice(7)) >= 20 && Number(name.slice(7)) < 30), String(drawn));
  assert.equal(setup([]).deck.mine.any, false);
});

test('a song of a saved cup that is not in memory is fetched, and only what the deck does not have is gone', async () => {
  const { deck, asked } = setup([]), far = songs.at(-1), other = setup([far.by]).deck;
  await other.gather();
  const [code] = other.draw('song', 6, 'mine').filter((one) => !deck.has('song', one));
  const wait = deck.need('song', [code, 'zzzzzzz']);
  assert.ok(wait instanceof Promise);
  await wait;
  assert.equal(deck.entrant('song', code).song.by, far.by);
  assert.equal(deck.entrant('song', 'zzzzzzz').gone, true);
  assert.equal(deck.need('song', ['zzzzzzz']), null, 'a song that left is not asked for again and again');
  assert.equal(asked.all, 1);
});

test('without a connection it fails, and works when it is asked again', async () => {
  const { deck, line } = setup(['Artist 38'], { fail: true }), codes = deck.draw('artist', 8);
  await assert.rejects(deck.gather());
  await assert.rejects(deck.need('artist', codes));
  line.fail = false;
  await deck.need('artist', codes);
  await deck.gather();
  assert.equal(deck.count('song', 'mine'), 6);
  assert.ok(deck.entrant('artist', codes[0]).song);
});
