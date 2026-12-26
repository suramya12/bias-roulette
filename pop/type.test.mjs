import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { linesOf } from './src/type.js';

const letters = (text) => text.length;

test('text breaks between words, as late as it can', () => {
  assert.deepEqual(linesOf('one two three', 7, letters), ['one two', 'three']);
  assert.deepEqual(linesOf('one', 7, letters), ['one']);
  assert.deepEqual(linesOf('one two', 3, letters), ['one', 'two']);
});

test('a word that is too wide has a line of its own, or there is no answer', () => {
  assert.deepEqual(linesOf('a wonderful b', 5, letters), ['a', 'wonderful', 'b']);
  assert.equal(linesOf('a wonderful b', 5, letters, { whole: true }), null);
  assert.deepEqual(linesOf('a wide b', 5, letters, { whole: true }), ['a', 'wide', 'b']);
});

test('only one function breaks text into lines', async () => {
  const files = ['src/dial.js', 'src/cup/parts.js', '../src/share-picture.js'];
  for (const file of files) assert.match(await readFile(new URL(file, import.meta.url), 'utf8'), /import \{[^}]*\blinesOf\b[^}]*\} from \S*\btype\b/, file);
});

test('the paler songs of a poster can be read in small type, on a light and on a dark page', async () => {
  const css = await readFile(new URL('../src/look.css', import.meta.url), 'utf8');
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
  const pairs = [...css.matchAll(/--sleeve: (#\w{6});.*?--dim: (#\w{6})/g)];
  assert.equal(pairs.length, 2);
  for (const [, sleeve, dim] of pairs) {
    const ratio = (light(dim) + 0.05) / (light(sleeve) + 0.05);
    assert.ok(ratio >= 4.5, `${dim} on ${sleeve} is ${ratio.toFixed(2)} to 1`);
  }
});
