// The K-pop roster the game data is made from (scripts/kpop-engine-data.mjs). The rules of the game: pop/test/game.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { idolSongs, allSongs } from '../src/catalog.js';

const unique = (arr) => new Set(arr).size === arr.length;

test('an idol gets the songs of the group, shared sets and solo acts, each once', () => {
  const roster = {
    groups: [{ id: 'g', act: 'G', label: 'G', color: '#000', songs: ['A', 'B'] }, { id: 'h', act: 'H', label: 'Solo', color: '#111', songs: ['Z'] }],
    sets: { duo: { artist: 'Duo', songs: ['D'] } },
    idols: [
      { name: 'One', group: 'g', also: ['duo'], solo: [{ artist: 'ONE', songs: ['S', 'S'] }, { artist: 'G', songs: ['A'] }] },
      { name: 'Two', group: 'h' },
    ],
  };
  assert.deepEqual(idolSongs(roster, roster.idols[0]).map((s) => s.key), ['G | A', 'G | B', 'Duo | D', 'ONE | S']);
  assert.deepEqual([...allSongs(roster).keys()], ['G | A', 'G | B', 'Duo | D', 'ONE | S', 'H | Z']);
});

test('the real roster is well formed', async () => {
  const roster = JSON.parse(await readFile(new URL('../data/roster.json', import.meta.url), 'utf8'));
  assert.ok(unique(roster.idols.map((i) => i.name)), 'idol names are unique');
  assert.ok(unique(roster.groups.map((g) => g.id)), 'group ids are unique');
  for (const idol of roster.idols) assert.ok(idolSongs(roster, idol).length > 0, `${idol.name} has songs`);
  for (const g of roster.groups) assert.ok(unique(g.songs), `${g.act} has no duplicate titles`);
  assert.ok(allSongs(roster).size > 500);
});
