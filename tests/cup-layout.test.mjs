import assert from 'node:assert/strict';
import test from 'node:test';
import { matchLayout, videoLayout } from '../pop/src/cup/layout.js';

// The stage of a phone of 320 x 640, as ../pop/src/stage.js gives it.
const small = { w: 320, h: 384, x: 16, side: false, short: false, tight: true, wide: false };

test('a picture of a match is high enough for a thumb, also over five lines of text', () => {
  const measure = () => 107; // two lines of title, three of film and singers
  const { h, w, gap } = matchLayout(small, { people: false, large: false, measure });
  assert.ok(h >= 44 && Math.abs(w * 9 / 16 - h) < 0.01, `${w} x ${h}`);
  // Everything still fits: round and bar, then twice a picture, its text and the space between them.
  assert.ok(56 + 2 * (h + 8 + measure()) + gap + 4 <= small.h && gap > 0, `the space between the two is ${gap}`);
  // With less text nothing moves.
  assert.equal(matchLayout(small, { people: false, large: false, measure: () => 87 }).gap, 8);
});

test('long titles beside a video take their room from it, and it stays large enough', () => {
  const side = { w: 556, h: 334, x: 24, side: true, short: true, tight: false, wide: false, head: 56, line: 230 };
  const all = videoLayout(side, () => 100), some = videoLayout(side, (w) => 42000 / w), most = videoLayout(side, (w, snug) => (snug ? 50000 : 90000) / w);
  assert.ok(some.w < all.w && !some.snug && !all.snug, `${all.w}, then ${some.w}`);
  assert.ok(most.snug && most.w < all.w, `${most.w}`);
  for (const { w, h } of [all, some, most]) assert.ok(w >= 300 && h >= 200, `${w} x ${h}`);
});
