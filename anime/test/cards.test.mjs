// A card is saved under the video id of its song. These tests hold what keeps a card when a song gets another video.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineData, main, newVideos } from '../scripts/engine-data.mjs';
import { createSavedCards, renew } from '../../pop/src/saved-cards.js';

const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const id = (n) => String(n).padStart(11, '0');
const song = (artist, title, n, extra = {}) => ({
  artist, title, show: 'Your Name', use: 'IN', year: 2016, aliases: [], video: { id: id(n), views: n }, videos: [{ id: id(n), views: n }], ...extra,
});
const build = (songs, rest = {}) => engineData({ catalog: { generated: '2026-12-27', songs }, ...rest });

test('a song with another video says which ids it had, also after more changes', () => {
  const first = build([song('RADWIMPS', 'Sparkle', 1), song('RADWIMPS', 'Date', 2)]);
  assert.deepEqual([first.retired, first.lost], [{}, []]);
  const second = build([song('RADWIMPS', 'Sparkle', 3), song('RADWIMPS', 'Date', 2)], { before: first.data.songs, retired: first.retired });
  const third = build([song('RADWIMPS', 'Sparkle', 4), song('RADWIMPS', 'Date', 2)], { before: second.data.songs, retired: second.retired });
  const find = (result, title) => result.data.songs.find((s) => s.t === title);
  assert.deepEqual(find(second, 'Sparkle').was, [id(1)]);
  assert.deepEqual(find(third, 'Sparkle').was.sort(), [id(1), id(3)]);
  assert.equal('was' in find(third, 'Date'), false);
  assert.deepEqual(third.lost, []);
});

test('an old video that comes back is the card itself again', () => {
  const before = build([song('RADWIMPS', 'Sparkle', 3)]).data.songs;
  const back = build([song('RADWIMPS', 'Sparkle', 1)], { before, retired: { [id(1)]: 'radwimps|sparkle' } });
  assert.deepEqual(back.data.songs[0].was, [id(3)]);
});

test('a card without a song is named, never dropped in silence', () => {
  const before = build([song('RADWIMPS', 'Sparkle', 1), song('RADWIMPS', 'Date', 2)]).data.songs;
  const gone = build([song('RADWIMPS', 'Date', 2)], { before });
  assert.deepEqual(gone.lost.map((s) => s.id), [id(1)]);
  const renamed = build([song('RADWIMPS', 'Date', 2)], { retired: { [id(9)]: 'radwimps|sparkle' } });
  assert.deepEqual(renamed.lost.map((s) => s.id), [id(9)]);
  assert.ok(id(9) in renamed.retired, 'the note itself stays');
});

test('the other names of a song go into the data, without its own title', () => {
  const [one, two] = build([song('Yoko Takahashi', 'Zankoku na Tenshi no Tēze', 2, { aliases: ["A Cruel Angel's Thesis", 'zankoku na tenshi no tēze'] }), song('A', 'B', 1)]).data.songs;
  assert.equal(one.aka, "A Cruel Angel's Thesis");
  assert.equal('aka' in two, false);
});

test('the data step writes retired.json by itself', async () => {
  const root = await mkdtemp(join(tmpdir(), 'anime-cards-'));
  await mkdir(join(root, 'data'));
  const put = (name, value) => writeFile(join(root, 'data', name), JSON.stringify(value));
  const get = async (name) => JSON.parse(await readFile(join(root, 'data', name), 'utf8'));
  const log = console.log; console.log = () => {};
  try {
    await put('catalog.json', { songs: [song('RADWIMPS', 'Sparkle', 1)] }); await main(root);
    await put('catalog.json', { songs: [song('RADWIMPS', 'Sparkle', 2)] }); await main(root); await main(root);
  } finally { console.log = log; }
  assert.deepEqual(Object.keys(await get('retired.json')), [id(1)]);
  assert.deepEqual((await get('data.json')).songs[0].was, [id(1)]);
});

test('a saved card of an old video counts for the new one and keeps its old id', () => {
  const store = { text: JSON.stringify({ a: ['Your Name'], s: ['old', 'other'] }), getItem: () => store.text, setItem: (_key, text) => { store.text = text; } };
  globalThis.localStorage = store;
  const songs = [{ id: 'new', was: ['older', 'old'] }, { id: 'other' }, { id: 'not won', was: ['x'] }];
  assert.match(newVideos(songs), /'old': 'new',\n {2}'older': 'new',\n {2}'x': 'not won',\n\}/);
  renew('test.collection.v1', { older: 'new', old: 'new', x: 'not won' });
  const saved = createSavedCards('test.collection.v1');
  assert.deepEqual(saved.cards(), { a: ['Your Name'], s: ['old', 'other', 'new'] });
  assert.equal(saved.add('song', 'new'), false, 'it is no new card');
  assert.deepEqual(JSON.parse(store.text).s, ['old', 'other', 'new']);
  store.text = JSON.stringify({ a: [], s: ['x'] });
  assert.ok(saved.sync().s.includes('not won'), 'also for a backup restored later');
  delete globalThis.localStorage;
});

test('every card of 1.2.0 still has its song, and every show of 1.2.0 is still on the wheel', async () => {
  const [old, data] = await Promise.all([read('fixtures/cards-1.2.0.json'), read('../data/data.json')]);
  const known = new Set(data.songs.flatMap((s) => [s.id, ...(s.was ?? [])])), shows = new Set(data.artists.map((a) => a.name));
  assert.deepEqual(Object.entries(old.songs).filter(([card]) => !known.has(card)), []);
  assert.deepEqual(old.shows.filter((name) => !shows.has(name)), []);
});

test('the page knows every old id', async () => {
  const { songs } = await read('../data/data.json');
  assert.equal(await readFile(new URL('../new-videos.js', import.meta.url), 'utf8'), newVideos(songs), 'run npm run data:anime-engine');
});

test('no old id belongs to two songs or to a song that is on the wheel', async () => {
  const { songs } = await read('../data/data.json');
  const ids = songs.flatMap((s) => [s.id, ...(s.was ?? [])]);
  assert.equal(new Set(ids).size, ids.length);
});
