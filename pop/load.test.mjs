// The catalogue of a side, as its parts on the published site and as the plain files of the repository.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cutDeck } from '../scripts/pwa/parts.mjs';
import { ownerOf, shelve } from './src/deck.js';
import { openCatalogue } from './src/load.js';

const pool = (artists) => artists.filter((a) => a.main);
/** Three artists on the dial, one who is not; a song of nobody in the Top 100, one that cannot be won, one that two artists have. */
const data = () => ({
  updated: '2026-01-02',
  artists: [
    { name: 'Ann', main: true, color: '#fff', songs: ['deep', 'best'], power: 3 }, { name: 'Ben', main: true, songs: ['best', 'mid', 'mid'], power: 2 },
    { name: 'Cleo', main: true, songs: ['deep'], power: 1 }, { name: 'Off', main: false, songs: ['off'], power: 9 },
  ],
  songs: [
    { id: 'off', t: 'Off', by: 'Off', o: 300, s: 1, v: 1 }, { id: 'deep', t: 'Deep', by: 'Cleo, Ann', o: 250, s: 5, v: 5 }, { id: 'nobody', t: 'Nobody', by: 'X', o: 2, s: 7, v: 7 },
    { id: 'best', t: 'Best', by: 'Ben', o: 1, s: 9, v: 9 }, { id: 'mid', t: 'Mid', by: 'Ben', o: 101, s: 6, v: 6 },
  ],
});
const portraits = { Ann: { img: 'ann.jpg' }, Cleo: { img: 'cleo.jpg' } };
const START = 'https://example.org/pop/data/start.0.json';
function published(from = data(), at = START) {
  const { start, artists, songs, photos } = cutDeck(from, pool, portraits), folder = at.replace(/[^/]*$/, '');
  return { [at]: { ...start, files: { artist: 'artists/*.0.json', songs: 'songs.0.json', photos: 'photos.0.json' } },
    ...Object.fromEntries(artists.map((part, i) => [`${folder}artists/${i}.0.json`, part])), [`${folder}songs.0.json`]: songs, [`${folder}photos.0.json`]: photos };
}
const plain = { 'data/data.json': data(), 'data/portraits.json': portraits };
/** A network with these files. down: addresses that do not answer. asked: every request. */
function network(t, files, { down = [] } = {}) {
  const asked = [], net = { files, down, asked, names: () => asked.map((name) => name.split('/data/').at(-1).replace('data/', '')) };
  const before = globalThis.fetch;
  globalThis.fetch = async (address) => {
    asked.push(address);
    if (net.down.some((part) => address.includes(part))) throw new TypeError('Failed to fetch');
    return net.files[address] ? new Response(JSON.stringify(net.files[address])) : new Response('', { status: 404 });
  };
  t.after(() => { globalThis.fetch = before; });
  return net;
}
const ids = (songs) => songs.map((s) => s.id);
const forms = { 'in parts': [published, START], plain: [() => structuredClone(plain), null] };

for (const [form, [files, start]] of Object.entries(forms)) {
  test(`${form}: artists, Top 100 and counts are ready, songs and photos come when asked`, async (t) => {
    network(t, files());
    const prepared = [], side = await openCatalogue({ pool, start, prepare: (song) => { prepared.push(song.id); song.by = song.by.toUpperCase(); } });
    assert.deepEqual(side.artists.map(({ name, n, power }) => [name, n, power]), [['Ann', 2, 3], ['Ben', 2, 2], ['Cleo', 1, 1]]);
    assert.ok(side.artists.every((a) => !('songs' in a)), 'nobody can lean on a list that the other form does not have');
    assert.deepEqual([ids(side.top), side.counts, side.updated], [['best', 'nobody'], { artists: 3, songs: 4 }, '2026-01-02']);
    assert.deepEqual([side.top[0].s, side.top[0].v], [9, 9]);
    const [ann, ben, cleo] = side.artists, own = await side.songsOf(ann);
    assert.deepEqual(ids(own), ['best', 'deep'], 'best-known first, whatever the order in the file');
    assert.equal(own[0], side.top[0], 'one object for one song');
    assert.equal(side.portraits.Ann.img, 'ann.jpg', 'the photo comes with the songs');
    const all = await side.allSongs();
    assert.deepEqual(ids(all), ['best', 'nobody', 'mid', 'deep']);
    assert.equal(all[3], own[1]);
    assert.deepEqual(all.map((s) => s.of.map((a) => a.name)), [['Ann', 'Ben'], [], ['Ben'], ['Ann', 'Cleo']]);
    assert.equal(ownerOf(all[3], side.artists), cleo, 'the one it is credited to first');
    assert.deepEqual(ids(await side.songsOf(ben)), ['best', 'mid'], 'never the same song twice');
    assert.equal(await side.songById('deep'), all[3]);
    assert.equal(await side.songById('off'), undefined, 'what cannot be won is not in the deck');
    await side.photos();
    assert.deepEqual(side.portraits.Cleo, portraits.Cleo);
    assert.deepEqual([...prepared].sort(), ['best', 'deep', 'mid', 'nobody'].sort(), 'each song is prepared once');
    assert.equal(all[0].by, 'BEN');
  });
}

test('a page asks only for what it needs, and for nothing twice', async (t) => {
  const net = network(t, published());
  let whole = 0;
  const side = await openCatalogue({ pool, start: START, onWhole: () => { whole++; } });
  assert.deepEqual(net.names(), ['start.0.json']);
  assert.equal((await side.songById('best')).id, 'best');
  assert.deepEqual([side.has('best'), side.has('deep')], [true, null], 'nobody knows yet');
  await Promise.all([side.songsOf(side.artists[2]), side.songsOf(side.artists[2])]);
  assert.deepEqual(net.names(), ['start.0.json', 'artists/2.0.json']);
  assert.equal(whole, 0);
  await Promise.all([side.allSongs(), side.allSongs(), side.songById('gone')]);
  assert.deepEqual([whole, side.has('deep'), side.has('gone')], [1, true, false]);
  assert.deepEqual(net.names(), ['start.0.json', 'artists/2.0.json', 'songs.0.json']);
});

test('when an artist does not come, the whole of the offline copy is used; without that it fails, and can be asked again', async (t) => {
  const net = network(t, published(), { down: ['artists/'] }), side = await openCatalogue({ pool, start: START }), [ann] = side.artists;
  assert.deepEqual(ids(await side.songsOf(ann)), ['best', 'deep']);
  assert.equal(side.portraits.Ann.img, 'ann.jpg');

  net.down = ['artists/', 'songs.'];
  const other = await openCatalogue({ pool, start: START });
  await assert.rejects(other.songsOf(other.artists[0]));
  await assert.rejects(other.allSongs());
  net.down = [];
  assert.deepEqual(ids(await other.songsOf(other.artists[0])), ['best', 'deep']);
  assert.equal((await other.allSongs()).length, 4);
});

test('a first part that does not come, or is something else, stops the start', async (t) => {
  const net = network(t, published(), { down: ['start.'] });
  await assert.rejects(openCatalogue({ pool, start: START }));
  net.files = { 'data/data.json': { hello: 1 }, [START]: { hello: 1 } };
  net.down = [];
  for (const start of [null, START]) await assert.rejects(openCatalogue({ pool, start }), /Invalid game data/);
  // A page from before the last release: its first part is gone, and the plain file has everything.
  net.files = structuredClone(plain);
  assert.equal((await (await openCatalogue({ pool, start: START })).allSongs()).length, 4);
});

test('a page that is older than the last release goes on with the plain file', async (t) => {
  const net = network(t, published()), side = await openCatalogue({ pool, start: START });
  // The next release: Cleo is gone, there is a new artist, and the parts have other names.
  const next = data();
  next.artists = [next.artists[1], { name: 'Dora', main: true, songs: ['new'] }, next.artists[0]];
  next.songs = [...next.songs, { id: 'new', t: 'New', by: 'Dora', o: 120, s: 1, v: 1 }];
  net.files = { ...published(structuredClone(next), 'https://example.org/pop/data/start.1.json'), 'https://example.org/pop/data/data.json': next };
  for (const name of Object.keys(net.files)) if (/\.0\.json$/.test(name)) delete net.files[name];
  assert.deepEqual(ids(await side.songsOf(side.artists[1])), ['best', 'mid']);
  assert.deepEqual(ids(await side.allSongs()), ['best', 'nobody', 'mid', 'new', 'deep']);
  assert.deepEqual((await side.songById('deep')).of, [side.artists[0]], 'only artists this page has on its dial');
});

test('an artist who is gone since the page was opened has no songs, however often one asks, and only a reload helps', async (t) => {
  const next = data(), cleo = next.artists.findIndex((a) => a.name === 'Cleo');
  next.artists.splice(cleo, 1);
  /** The page is open, then the next release comes: every part has another name. first: what the page had asked for before. */
  async function outdated(first = async () => {}) {
    const net = network(t, published()), side = await openCatalogue({ pool, start: START });
    await first(side);
    net.files = { 'https://example.org/pop/data/data.json': structuredClone(next) };
    return side;
  }
  const gone = (problem) => /No songs of Cleo/.test(problem.message) && problem.old === true;
  for (const [when, first] of Object.entries({ 'nothing before': undefined, 'every photo before': (side) => side.photos() })) {
    const side = await outdated(first);
    for (const attempt of [1, 2, 3]) await assert.rejects(side.songsOf(side.artists[2]), gone, `${when}, attempt ${attempt}`);
    assert.deepEqual(ids(await side.songsOf(side.artists[1])), ['best', 'mid'], 'the others are there');
  }
  // Every song came from the plain file already, for a list.
  const side = await outdated();
  await side.allSongs();
  await assert.rejects(side.songsOf(side.artists[2]), gone);

  // Without a connection asking again does help.
  const net = network(t, published(), { down: ['artists/', 'songs.'] }), offline = await openCatalogue({ pool, start: START });
  await assert.rejects(offline.songsOf(offline.artists[2]), (problem) => !problem.old);
  net.down = [];
  assert.deepEqual(ids(await offline.songsOf(offline.artists[2])), ['deep']);
});

test('what a slow part costs: the one who asked hears of it after ten seconds, not never', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  network(t, published());
  const side = await openCatalogue({ pool, start: START });
  globalThis.fetch = () => new Promise(() => {});
  const songs = assert.rejects(side.songsOf(side.artists[0]), /Nothing came/);
  t.mock.timers.tick(10_000);
  await songs;
});

test('what is here already is not asked for again, and nobody waits for it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  /** Until this is settled, with the clock at a stand but for the steps the page makes between two pieces of work. */
  const soon = async (work) => { let done = false; work.finally(() => { done = true; }).catch(() => {}); for (let i = 0; i < 500 && !done; i++) { await new Promise(setImmediate); t.mock.timers.tick(1); } assert.ok(done, 'within half a second'); return work; };
  const held = (net, part) => { const get = globalThis.fetch; globalThis.fetch = (address) => (address.includes(part) ? (net.asked.push(address), new Promise(() => {})) : get(address)); return () => { globalThis.fetch = get; }; };

  // Every song and every photo came after the first video. From then on the connection may be as bad as it likes.
  let net = network(t, published()), side = await openCatalogue({ pool, start: START });
  await soon(Promise.all([side.allSongs(), side.photos()]));
  let free = held(net, 'artists/');
  for (const [artist, own] of [[side.artists[0], ['best', 'deep']], [side.artists[1], ['best', 'mid']], [side.artists[2], ['deep']]]) assert.deepEqual(ids(await soon(side.songsOf(artist))), own);
  assert.equal(side.portraits.Ann.img, 'ann.jpg');
  assert.deepEqual(net.names(), ['start.0.json', 'songs.0.json', 'photos.0.json'], 'not one request for an artist');
  free();

  // They come while somebody waits for an artist whose own part is held up.
  net = network(t, published());
  side = await openCatalogue({ pool, start: START });
  free = held(net, 'artists/');
  const waiting = side.songsOf(side.artists[0]);
  await soon(Promise.all([side.allSongs(), side.photos()]));
  assert.deepEqual(ids(await soon(waiting)), ['best', 'deep']);
  assert.equal(side.portraits.Ann.img, 'ann.jpg', 'with the photo');
  free();

  // The songs are here, the photos are not: a photo is worth two seconds, not ten.
  net = network(t, published());
  side = await openCatalogue({ pool, start: START });
  await soon(side.allSongs());
  free = held(net, 'artists/');
  const without = side.songsOf(side.artists[0]);
  await new Promise(setImmediate);
  t.mock.timers.tick(2000);
  assert.deepEqual(ids(await soon(without)), ['best', 'deep']);
  assert.equal(side.portraits.Ann, undefined);
});

test('the deck that the page works with has the songs of the rules, and is made of the data it gets', () => {
  const { artists, songs } = shelve(data(), pool);
  assert.deepEqual([artists.map((a) => a.n), ids(songs)], [[2, 2, 1], ['best', 'nobody', 'mid', 'deep']]);
});
