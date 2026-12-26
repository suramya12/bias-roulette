// The browser check's own tools, where a mistake would show only on a busy computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import vm from 'node:vm';
import { doubleClick, shares } from './browser/harness.mjs';
import { atMost, slack } from './slack.mjs';

test('a double click is one call to the page: a slow answer cannot come between its two clicks', async () => {
  const calls = [], clicks = [], asked = [];
  await doubleClick(async (expression) => { calls.push(expression); }, { x: 5, y: 7.5 });
  assert.equal(calls.length, 1);
  class PointerEvent { constructor(type, init) { Object.assign(this, init, { type }); } }
  const node = { dispatchEvent: (event) => clicks.push(event) };
  vm.runInNewContext(calls[0], { PointerEvent, document: { elementFromPoint: (...point) => { asked.push(point); return node; } } });
  assert.deepEqual(asked, [[5, 7.5]], 'whatever is on top there gets it, as with a real mouse');
  assert.deepEqual(clicks.map(({ type, detail, bubbles, pointerType }) => [type, detail, bubbles, pointerType]), [['click', 1, true, 'mouse'], ['click', 2, true, 'mouse']]);
});

test('two machines share the parts of the browser check: each part is in one share, and the shares are about as long', async () => {
  const folder = new URL('./browser/parts/', import.meta.url), parts = [];
  for (const file of await readdir(folder)) parts.push(...(await import(new URL(file, folder))).default);
  for (const count of [1, 2, 3]) {
    const all = shares(parts, count), names = all.flat().map((part) => part.name);
    assert.equal(all.length, count);
    assert.deepEqual(names.sort(), parts.map((part) => part.name).sort(), 'none is lost and none runs twice');
    const seconds = all.map((share) => share.reduce((sum, part) => sum + (part.seconds ?? 10) * (part.alone ? 4 : 1), 0));
    assert.ok(Math.max(...seconds) < 1.2 * Math.min(...seconds), `${seconds} s`);
  }
  assert.deepEqual(shares(parts, 2), shares(parts, 2), 'the same shares on both machines');
});

test('limits of time are the measured ones here, and three times as long on a machine of GitHub', () => {
  assert.equal(slack({}), 1);
  assert.equal(slack({ CI: 'true' }), 3);
  assert.equal(slack({ CI: 'false' }), 1);
  assert.equal(slack({ CI: 'true', TIME_FACTOR: '2' }), 2);
  for (const TIME_FACTOR of ['0', '-1', 'much', '100']) assert.throws(() => slack({ TIME_FACTOR }), /a number from 1 to 20/);
  assert.equal(atMost(200), 200 * slack());
});
