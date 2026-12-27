// One show, one name: two spellings give two show cards and split the songs of the show on the wheel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/** The name without signs, spaces and case. A year stays, because it tells two series of one name apart. */
const bare = (name) => name.normalize('NFKD').toLowerCase().replaceAll('×', 'x').replace(/[^\p{L}\p{N}]+/gu, '');
const undated = (name) => bare(name.replace(/\s*\(\d{4}\)$/, ''));

function doubled(names) {
  const by = new Map();
  for (const name of new Set(names)) by.set(undated(name), [...(by.get(undated(name)) ?? []), name]);
  const dated = (same) => same.every((name) => /\(\d{4}\)$/.test(name)) && new Set(same.map(bare)).size === same.length;
  return [...by.values()].filter((same) => same.length > 1 && !dated(same));
}

test('a show under two spellings is found, two series with their years are not', () => {
  assert.deepEqual(doubled(['Hunter × Hunter', 'Hunter x Hunter (2011)', 'Bleach']), [['Hunter × Hunter', 'Hunter x Hunter (2011)']]);
  assert.deepEqual(doubled(['K-ON!', 'K-On', 'K-On!!']).length, 1);
  assert.deepEqual(doubled(['Hunter x Hunter (1999)', 'Hunter x Hunter (2011)']), []);
});

test('no show of the wheel has two names', async () => {
  const { songs } = JSON.parse(await readFile(new URL('../data/data.json', import.meta.url), 'utf8'));
  assert.deepEqual(doubled(songs.map((song) => song.show).filter(Boolean)), []);
});
