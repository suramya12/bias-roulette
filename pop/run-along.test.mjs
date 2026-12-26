import test from 'node:test';
import assert from 'node:assert/strict';
import { placeOf, topFor } from './src/run-along.js';

const lists = [[600, 9200], [812, 1300], [286, 700], [600, 610]]; // window, content: long, barely two windows, a phone on its side, hardly anything to scroll

test('scrolling from one end to the other passes every place, from the first to the last', () => {
  for (const [view, total] of lists) {
    const most = total - view;
    assert.equal(placeOf(0, view, total), 0);
    assert.equal(placeOf(most, view, total), total);
    let last = -1;
    for (let top = 0; top <= most; top += most / 200) { const place = placeOf(top, view, total); assert.ok(place > last && place >= top && place <= top + view + 1e-6, `${view}/${total}: ${top} -> ${place} is in the window`); last = place; }
  }
});

test('in the middle of a long list the pointer means the middle of the window', () => {
  assert.equal(placeOf(4000, 600, 9200), 4300);
  assert.equal(topFor(4300, 600, 9200), 4000);
});

test('the dial and the list never push each other: there and back is the same place', () => {
  for (const [view, total] of lists) for (let place = 0; place <= total; place += 37) {
    assert.ok(Math.abs(placeOf(topFor(place, view, total), view, total) - place) < 1e-6, `${view}/${total}: ${place}`);
  }
});

test('a list that fits the window does not scroll', () => {
  assert.equal(placeOf(0, 800, 500), 0);
  assert.equal(topFor(400, 800, 500), 0);
});
