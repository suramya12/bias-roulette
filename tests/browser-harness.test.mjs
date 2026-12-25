// The browser check's own tools, where a mistake would show only on a busy computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { doubleClick } from './browser/harness.mjs';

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
