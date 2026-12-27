import assert from 'node:assert/strict';
import test from 'node:test';

// The same file draws, and asks for these two as soon as it is loaded. Nothing is drawn here.
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
const { createDeck, short } = await import('../pop/src/cup/parts.js');

// What a cup is drawn from, when not every song is in memory: only the best known ones are there at the start.
const artists = Array.from({ length: 40 }, (_, i) => ({ name: `Artist ${i}`, power: 40 - i, kind: 'group' }));
const songs = artists.flatMap(({ name }, i) => Array.from({ length: 6 }, (_, n) => ({ id: `v${String(i).padStart(4, '0')}_${String(n).padStart(5, '0')}`, t: `Song ${i}.${n}`, by: name, of: [artists[i]], o: n * 40 + i })));
const top = songs.filter(({ o }) => o < 100).sort((a, b) => a.o - b.o);

function setup(names, { on = 'mine', fail = false } = {}) {
  const asked = { artists: [], all: 0 }, line = { fail };
  const answer = async (value) => { if (line.fail) throw new Error('offline'); return value; };
  const own = artists.filter(({ name }) => names.includes(name));
  const deck = createDeck({
    config: { noun: 'artist' }, deck: { artists }, top, portraits: {}, early: () => false,
    songsOf: (artist) => { asked.artists.push(artist.name); return answer(songs.filter(({ by }) => by === artist.name)); },
    allSongs: () => { asked.all++; return answer(songs); },
    wheel: { on, settle: async () => true, pool: (which = on) => (which === 'mine' ? own : artists), mine: () => own },
  });
  return { deck, asked, line };
}

test('a cup of the best known songs asks for nothing', () => {
  const { deck, asked } = setup([]), codes = deck.draw('song', 16);
  assert.equal(deck.knows('song', codes), true);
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
  assert.equal(deck.knows('song', codes), true);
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

test('a cup is drawn from exactly the artists on the dial, and from the dial as it is when it is asked for', async () => {
  const named = (from, to) => artists.slice(from, to), wheel = { on: 'all', left: true, settle: async () => true, dial: named(25, 35), pool: (which = wheel.on) => (which === 'mine' ? wheel.mine() : wheel.dial), mine: () => named(0, 20) };
  const deck = createDeck({ config: { noun: 'artist' }, deck: { artists }, top, portraits: {}, early: () => false, wheel, songsOf: async (artist) => songs.filter(({ by }) => by === artist.name), allSongs: async () => songs });
  const drawn = (kind) => deck.draw(kind, 8, 'mine').map((code) => deck.entrant(kind, code)).map((who) => (kind === 'song' ? who.song.by : who.name)), on = (list) => (name) => list.some((artist) => artist.name === name);
  assert.deepEqual([deck.mine, deck.wheelName], [{ any: true, on: true }, 'All artists, unfinished'], 'unfinished only is a wheel of its own, also with nobody marked');
  await deck.gather();
  assert.deepEqual([deck.count('artist', 'mine'), deck.count('song', 'mine')], [10, 60], 'the marked ones who are finished are not in it');
  for (const kind of ['song', 'artist']) assert.ok(drawn(kind).every(on(named(25, 35))), kind);
  wheel.dial = named(5, 13);
  await deck.gather();
  for (const kind of ['song', 'artist']) assert.ok(drawn(kind).every(on(named(5, 13))), `${kind}, after the wheel has changed`);
  wheel.dial = [];
  assert.equal(deck.mine.any, false);
  Object.assign(wheel, { on: 'all', left: false });
  assert.deepEqual([deck.mine, deck.wheelName], [{ any: true, on: false }, 'My wheel'], 'everybody is on the dial: the marked ones can still be chosen');
});

test('the next cup is gathered from the wheel that the last one came from', async () => {
  const named = (from, to) => artists.slice(from, to), wheel = { on: 'all', left: true, settle: async () => true, dial: named(25, 35), pool: (which = wheel.on) => (which === 'mine' ? wheel.mine() : wheel.dial), mine: () => named(0, 9) };
  const deck = createDeck({ config: { noun: 'artist' }, deck: { artists }, top, portraits: {}, early: () => false, wheel, songsOf: async (artist) => songs.filter(({ by }) => by === artist.name), allSongs: async () => songs });
  const after = async (from) => { await deck.gather(from); return [deck.count('artist', 'mine'), deck.source]; };
  assert.deepEqual(await after(), [10, 'spin'], 'all of them, unfinished only: not a wheel of marked ones');
  assert.deepEqual(await after('mine'), [9, 'mine'], 'the marked ones, whatever Spin has');
  Object.assign(wheel, { left: false, dial: artists });
  assert.deepEqual(await after('spin'), [40, 'spin'], 'the filter is off: everybody, not the marked ones');
  assert.deepEqual(await after(), [9, 'mine'], 'the choice in the sheet is still the marked ones');
  wheel.on = 'mine';
  wheel.dial = named(0, 9);
  assert.deepEqual(await after('spin'), [9, 'mine'], 'Spin has my wheel, and from here on so has the cup');
  assert.equal(deck.marked, true);
});

test('a song of a saved cup that is not in memory is fetched, and only what the deck does not have is gone', async () => {
  const { deck, asked } = setup([]), far = songs.at(-1), other = setup([far.by]).deck;
  await other.gather();
  const [code] = other.draw('song', 6, 'mine').filter((one) => !deck.has('song', one));
  assert.equal(deck.knows('song', [code]), false);
  await deck.know('song', [code, 'zzzzzzz']);
  assert.equal(deck.entrant('song', code).song.by, far.by);
  assert.equal(deck.entrant('song', 'zzzzzzz').gone, true);
  assert.equal(deck.knows('song', ['zzzzzzz']), true, 'a song that left is not asked for again and again');
  await deck.know('song', ['zzzzzzz']);
  assert.equal(asked.all, 1);
});

test('without a connection it fails, and works when it is asked again', async () => {
  const { deck, line } = setup(['Artist 38'], { fail: true }), codes = deck.draw('artist', 8);
  await assert.rejects(deck.gather());
  await assert.rejects(deck.know('artist', codes));
  line.fail = false;
  await deck.know('artist', codes);
  await deck.gather();
  assert.equal(deck.count('song', 'mine'), 6);
  assert.ok(deck.entrant('artist', codes[0]).song);
});

test('a wheel of very many artists asks for every song at once, not for a file for each of them', async () => {
  const { deck, asked, line } = setup(artists.slice(5).map(({ name }) => name), { fail: true });
  await assert.rejects(deck.gather());
  assert.equal(deck.count('artist', 'mine'), 0);
  line.fail = false;
  await deck.gather();
  assert.deepEqual(asked, { artists: [], all: 2 }, 'once in vain');
  assert.deepEqual([deck.count('artist', 'mine'), deck.count('song', 'mine')], [35, 210]);
  // a picture of somebody needs their photo, and that comes with their own songs
  const codes = deck.draw('artist', 8, 'mine');
  assert.equal(deck.knows('artist', codes), false);
  await deck.know('artist', codes);
  assert.ok(codes.every((code) => deck.entrant('artist', code).song));
  assert.equal(asked.artists.length, 8);
});

test('an artist who left since the page was opened is not on the wheel, and has no picture', async () => {
  const names = artists.slice(10, 20).map(({ name }) => name), left = names[3], own = artists.slice(10, 20);
  const songsOf = async (artist) => { if (artist.name === left) throw Object.assign(new Error('none'), { old: true }); return songs.filter(({ by }) => by === artist.name); };
  const deck = createDeck({ config: { noun: 'artist' }, deck: { artists }, top, portraits: {}, early: () => false, songsOf, allSongs: async () => songs, wheel: { on: 'mine', settle: async () => true, pool: () => own, mine: () => own } });
  await deck.gather();
  assert.deepEqual([deck.count('artist', 'mine'), deck.count('song', 'mine')], [9, 54]);
  assert.ok(deck.draw('artist', 8, 'mine').every((code) => !deck.entrant('artist', code).gone));
});

test('a whole cast is its first name and a number, a band with commas stays whole', () => {
  assert.equal(short('Crosby, Stills, Nash & Young'), 'Crosby, Stills, Nash & Young');
  assert.equal(short('Sakurajima Mai, Koga Tomoe, Futaba Rio, Toyohama Nodoka, Azusagawa Kaede & Makinohara Shouko'), 'Sakurajima Mai and 5 more');
  assert.equal(short('Mahiru Shiina & Chitose Shirakawa (Manaka Iwami, Haruka Shiraishi)'), 'Mahiru Shiina & Chitose Shirakawa');
  assert.equal(short('Cure Miracle, Cure Magical & Cure Felice (Rie Takahashi, Yui Horie, Saori Hayami)'), 'Cure Miracle, Cure Magical & Cure Felice');
  assert.equal(short(undefined), undefined);
});
