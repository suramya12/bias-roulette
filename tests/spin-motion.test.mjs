import test from 'node:test';
import assert from 'node:assert/strict';
import { spinPath, brakePath } from '../pop/src/spin-motion.js';
import { segmentAt, spinAngle } from '../pop/src/game.js';

for (const n of [2, 5, 10, 24]) {
  test('full and shortened spins land on the selected wedge of ' + n, () => {
    for (const fast of [true, false]) {
      let start = 317;
      for (let i = 0; i < n; i++) {
        const end = spinAngle(start, i, n, fast ? 2 : 5, i % 2 ? -.99 : .99);
        const path = spinPath(start, end, n, fast);
        assert.equal(path.angleAt(0), start);
        assert.equal(path.angleAt(1), end);
        assert.equal(segmentAt(end, n), i);
        assert.ok(path.angles.every((a, j) => !j || a >= path.angles[j - 1]));
        assert.ok(path.angleAt(.99) - path.angleAt(.98) < path.angleAt(.8) - path.angleAt(.79));
        for (const t of [.01, .25, .53, .72]) {
          const current = path.angleAt(t);
          const brake = brakePath(current, end, (path.angleAt(t + .01) - current) / 54, 1050);
          assert.equal(brake.angleAt(0), current);
          assert.ok(brake.angles.every((a, j) => !j || a >= brake.angles[j - 1]));
          assert.equal(segmentAt(brake.angleAt(1), n), i);
        }
        start = end;
      }
    }
  });
}
