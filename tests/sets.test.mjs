import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible, ownerOf } from '../pop/src/deck.js';
import { buildSets, loadCatalogs, matchSong } from '../scripts/sets.mjs';

const read = async (path) => JSON.parse(await readFile(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const catalogs = await loadCatalogs();

test('every song of every published set can be won on its side', async () => {
  const { sets } = await read('sets.json');
  const winnable = Object.fromEntries(Object.entries(catalogs).map(([side, songs]) => [side, new Set(songs.map((s) => s.id))]));
  const impossible = sets.flatMap((set) => set.items.filter((item) => !winnable[item.side]?.has(item.id)).map((item) => `${set.id} ${item.side}:${item.id}`));
  assert.deepEqual(impossible, []);
  assert.ok(sets.length >= 31, 'no set was lost');
});

test('every song of a set has a name to show and a way to go for it', async () => {
  const { sets } = await read('sets.json'), sides = {};
  for (const side of Object.keys(DECKS)) sides[side] = collectible(await read(`../${side}/data/data.json`), DECKS[side].pool);
  const lost = [];
  for (const set of sets) for (const { side, id } of set.items) {
    const song = sides[side].songs.find((one) => one.id === id), owner = song && ownerOf(song, sides[side].artists);
    if (!song?.t || !song.by && !song.film && !song.show) lost.push(`${set.id}: ${side} ${id} has no name`);
    // pop/src/collection.js: to the dial with its artist, or to the Top 100 of this side. A link to another side knows only the dial.
    else if (!owner && !(song.o <= 100 && set.side === side)) lost.push(`${set.id}: nothing leads to ${song.t}`);
  }
  assert.deepEqual(lost, []);
});

test('data/sets.json is what the generator makes from the source', async () => {
  const { sets, problems } = buildSets(await read('sets-source.json'), catalogs);
  assert.deepEqual(problems, []);
  assert.deepEqual({ sets }, await read('sets.json'));
});

test('the names in the source find the same songs without the pinned id', async () => {
  const source = await read('sets-source.json');
  for (const entry of source.sets.flatMap((set) => set.songs)) {
    const { id, ...names } = entry;
    assert.equal(matchSong(catalogs[entry.side], names)?.id, id, `${entry.artist} - ${entry.song}`);
  }
});

test('a set names the old ids of a song whose video was replaced', () => {
  const songs = Array.from({ length: 5 }, (_, i) => ({ id: `new${i}`, title: `Song ${i}`, artists: ['A'], ...(i === 0 && { was: ['old0'] }) }));
  const source = { sets: [{ id: 'x', side: 'anime', name: 'X', blurb: '', songs: songs.map((s) => ({ side: 'anime', artist: 'A', song: s.title, id: s.id })) }] };
  const { sets, problems } = buildSets(source, { anime: songs });
  assert.deepEqual(problems, []);
  assert.deepEqual(sets[0].items.slice(0, 2), [{ side: 'anime', id: 'new0', was: ['old0'] }, { side: 'anime', id: 'new1' }]);
});

test('every replaced anime song in a published set carries its old ids', async () => {
  const { songs } = JSON.parse(await readFile(new URL('../anime/data/data.json', import.meta.url), 'utf8'));
  const was = new Map(songs.filter((s) => s.was).map((s) => [s.id, s.was]));
  const items = (await read('sets.json')).sets.flatMap((set) => set.items).filter((item) => item.side === 'anime');
  assert.ok(items.some((item) => was.has(item.id)), 'the sets hold replaced songs');
  for (const item of items) assert.deepEqual(item.was, was.get(item.id), item.id);
});

test('a song that cannot be won, a double and a small set are reported', () => {
  const songs = catalogs.pop.slice(0, 5).map((s) => ({ side: 'pop', artist: s.artists[0], song: s.title, id: s.id }));
  const build = (list, side = 'pop') => buildSets({ sets: [{ id: 'x', side, name: 'X', blurb: '', songs: list }] }, catalogs).problems;
  assert.deepEqual(build(songs), []);
  assert.match(build([...songs, { side: 'pop', artist: 'Nobody', song: 'Not in any catalogue', id: 'aaaaaaaaaaa' }]).join(), /Nobody - Not in any catalogue \(pop\) cannot be won/);
  assert.match(build([...songs, songs[0]]).join(), /twice/);
  assert.match(build(songs.slice(1)).join(), /at least 5/);
  assert.match(build(songs, 'bridge').join(), /at least 3 sides/);
});

test('what is said of a set is a short fact', async () => {
  const { sets } = await read('sets.json');
  for (const { name, blurb } of sets) {
    assert.ok(!blurb || blurb.split(/\s+/).length <= 8, `${name}: ${blurb}`);
    assert.doesNotMatch(blurb ?? '', /iconic|ultimate|legendary|peak|best|anthem|vibes?|!|\.$/i, `${name}: ${blurb}`);
  }
});

test('a set of several sides brings the title and the credit of each song, because a side only knows its own', async () => {
  const { sets } = await read('sets.json');
  for (const set of sets.filter((one) => one.side === 'bridge')) for (const item of set.items) assert.ok(item.t && item.by, `${set.name}: ${item.id}`);
  assert.ok(sets.filter((one) => one.side !== 'bridge').every((set) => set.items.every((item) => !item.t)), 'no title is sent twice');
});
