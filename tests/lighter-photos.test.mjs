import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileOf, rank } from '../scripts/lighter-photos.mjs';

test('one file has one name, however a list writes it', () => {
  for (const name of ['File:A B (1).png', 'A_B_(1).png', 'https://commons.wikimedia.org/wiki/File:A_B_(1).png', 'https://commons.wikimedia.org/wiki/File:A_B_%281%29.png']) assert.equal(fileOf(name), 'File:A B (1).png', name);
});

test('the photo that most Wikipedias show comes first, then the newest; a PNG, a logo or a signature never', () => {
  assert.deepEqual(rank(['Old_2015.jpg', 'New 2024.jpg', 'Often.jpg', 'Often.jpg', 'X.png', "X's signature.jpg", 'X logo.jpg', 'Heavy.jpg', '230418_X.jpg'], 'File:Heavy.jpg'),
    ['File:Often.jpg', 'File:New 2024.jpg', 'File:230418 X.jpg', 'File:Old 2015.jpg']);
});

test('no light photo stands for two artists', async () => {
  const chosen = Object.values(JSON.parse(await readFile(new URL('../data/lighter-photos.json', import.meta.url), 'utf8'))).filter(Boolean);
  assert.equal(new Set(chosen).size, chosen.length);
});
