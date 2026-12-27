import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, decoded, ownerOf } from './src/deck.js';

const load = async (side) => JSON.parse(await readFile(new URL(`../${side}/data/data.json`, import.meta.url), 'utf8'));

test('a song belongs to the artist it is credited to first', () => {
  const rose = { name: 'Rosé', songs: ['apt', 'gone'] }, lisa = { name: 'Lisa', songs: ['money', 'pink'] }, jennie = { name: 'Jennie', songs: ['pink'] };
  const wheel = [jennie, lisa, rose];
  assert.equal(ownerOf({ id: 'apt', by: 'ROSÉ & Bruno Mars' }, wheel), rose);
  assert.equal(ownerOf({ id: 'pink', by: 'BLACKPINK' }, wheel), jennie, 'a song of a group: the first who has it');
  assert.equal(ownerOf({ id: 'pink', by: 'Lisa, Jennie' }, wheel), lisa);
  assert.equal(ownerOf({ id: 'other', by: 'Lisa' }, wheel), undefined, 'a name in the credit is not enough');
  assert.equal(ownerOf({ id: 'pink' }, wheel), jennie, 'a song without a credit');
});

test('every song of an artist on the wheel leads to an artist who has it', async () => {
  for (const [side, { pool }] of Object.entries(DECKS)) {
    const { artists, songs } = await load(side), wheel = pool(artists), known = new Set(wheel.flatMap((a) => a.songs));
    for (const song of songs.filter((s) => known.has(s.id))) assert.ok(ownerOf(song, wheel)?.songs.includes(song.id), `${side}: ${song.t}`);
  }
});

test('an address survives its encoding, and a broken one is taken as it is', () => {
  for (const name of ['a.f(x)', 'a.Beyoncé', 'a.Tom & Jerry', 'a.100%', 's.a-b_c']) assert.equal(decoded(encodeURIComponent(name)), name);
  assert.equal(decoded('a.100%'), 'a.100%');
});
