// A saved K-pop card is a video id. Every id a release has given out must still be readable by the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SONG_IDS } from '../kpop/earlier.js';
import { createSavedCards, renew } from '../pop/src/saved-cards.js';

const read = async (f) => JSON.parse(await readFile(new URL(`../${f}`, import.meta.url), 'utf8'));
// kpop/data/data.json is the only song list the page loads: an id in data/charts.json alone is a lost card.
const [data, released] = await Promise.all([read('kpop/data/data.json'), read('tests/fixtures/kpop-released-ids.json')]);
const playable = new Set(data.songs.map((s) => s.id));
const onWheel = new Set(data.artists.flatMap((a) => a.songs));

test('every song of release 1.2.0 is still in the data the page loads', () => {
  assert.equal(released['1.2.0'].length, 1234);
  assert.deepEqual(released['1.2.0'].filter((id) => !playable.has(id)), []);
});

test('a card of releases 1.1.0 and 1.1.1 with another video stands for the video of that song now', () => {
  const older = [...released['1.1.0'], ...released['1.1.1']].filter((id) => !playable.has(id));
  assert.deepEqual([...new Set(older)].sort(), Object.keys(SONG_IDS).sort());
  for (const [old, now] of Object.entries(SONG_IDS)) assert.ok(onWheel.has(now), `${old} -> ${now}`);
  globalThis.localStorage = { getItem: () => JSON.stringify({ a: [], s: ['Cf3daiQ4lBU'] }), setItem() {} };
  renew('kpop.collection.v1', SONG_IDS);
  assert.deepEqual(createSavedCards('kpop.collection.v1').cards().s, ['Cf3daiQ4lBU', 'M9G4guYg-i8'], 'the old id stays saved');
});
