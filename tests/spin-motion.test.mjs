import test from 'node:test';
import assert from 'node:assert/strict';
import { BLUR, STEP, Turning, mod, run, runTo } from '../pop/src/spin-motion.js';

const speeds = (path) => path.slice(1).map((x, i) => (x - path[i]) / STEP);
/** Play a motion with a frame every `ms`, and note every position. */
async function play(turning, start, ms = 1000 / 60, { brakeAt = Infinity } = {}) {
  const seen = [];
  let now = 0, rest;
  start(now).then((index) => { rest = index; });
  while (turning.moving && now < 20000) {
    now += ms;
    if (now >= brakeAt) { turning.brake(now); brakeAt = Infinity; }
    turning.frame(now);
    seen.push([now, turning.p, turning.speed, turning.blur]);
  }
  await null;
  return { rest, seen, took: now };
}

test('a run starts from rest, is pulled back a little, and ends at rest on a tick', () => {
  for (const [ticks, seconds] of [[60, 3.9], [92, 3.4], [230, 3.9], [345, 3.9], [16, 2.4], [22, 2.4]]) {
    const path = runTo(ticks, seconds), v = speeds(path);
    assert.equal(path[0], 0);
    assert.equal(path.at(-1), ticks);
    assert.ok(Math.min(...path) < -0.5 && Math.min(...path) > -1, 'the pull back');
    assert.ok(Math.abs(path.length * STEP - seconds) < 0.7, `${ticks} ticks took ${(path.length * STEP).toFixed(2)} s`);
    const peak = Math.max(...v), top = v.indexOf(peak);
    assert.ok(top * STEP < 0.45, 'at full speed early');
    assert.ok(Math.abs(v.at(-2)) < 1, 'nearly still before it rests');
    // Never a jump: from one step to the next the speed changes by a small part of the top speed.
    for (let i = 1; i < v.length; i++) assert.ok(Math.abs(v[i] - v[i - 1]) < Math.max(3, peak * 0.05), `${ticks}: step ${i}`);
  }
});

test('a tick holds the dial: slower than the hold it falls back', () => {
  assert.equal(run(2, 1).at(-1), 0);
  assert.ok(run(12, 1).at(-1) >= 3);
});

test('the dial rests on the drawn result at any frame rate, also after a long pause', async () => {
  for (const count of [2, 3, 5, 12, 100, 170, 285]) for (const ms of [1000 / 144, 1000 / 60, 100, 1500, 30000]) {
    const target = Math.floor(count * 0.6), dial = new Turning();
    dial.set(count, 1);
    const { rest } = await play(dial, (now) => dial.spinTo(target, { least: 16, seconds: 2.4, now }), ms);
    assert.deepEqual([rest, dial.index, Number.isInteger(dial.p)], [target, target, true], `${count} names, a frame every ${ms} ms`);
  }
});

test('a flick goes the way of the hand and still rests on the drawn result', async () => {
  for (const v of [-190, -60, -12, 12, 60, 190]) for (const target of [0, 41, 169]) {
    const dial = new Turning();
    dial.set(170, 20.3);
    const { rest, seen } = await play(dial, (now) => dial.flick(v, target, { now }));
    assert.equal(rest, target);
    // It only ever moves in its own direction, apart from the one unseen step of the names and the last tick's sway.
    const wrong = seen.filter(([, , speed]) => speed * Math.sign(v) < -1.5);
    assert.deepEqual(wrong.length < 12, true);
    // The names are moved on when nobody can read them.
    const jumps = seen.filter(([, p, speed], i) => i && Math.abs(p - seen[i - 1][1]) > Math.abs(speed) / 60 + 4);
    assert.ok(jumps.length <= 1, `${jumps.length} jumps`);
    for (const jump of jumps) assert.ok(seen[seen.indexOf(jump) - 1][3] > 0.9, 'blurred at the jump');
  }
});

test('a second press stops the dial within about a second, on the same result', async () => {
  for (const at of [460, 900, 1500, 2200, 2900]) for (const target of [3, 80, 160]) {
    const dial = new Turning();
    dial.set(170, 0);
    const { rest, took, seen } = await play(dial, (now) => dial.spinTo(target, { least: 60, seconds: 3.9, now }), 1000 / 60, { brakeAt: at });
    assert.equal(rest, target);
    assert.ok(took - at < 1150, `${took - at} ms after a press at ${at}`);
    const jumps = seen.filter(([, p, speed], i) => i && Math.abs(p - seen[i - 1][1]) > Math.max(Math.abs(speed), Math.abs(seen[i - 1][2])) / 60 + 1.5);
    assert.ok(jumps.every((jump) => Math.abs(seen[seen.indexOf(jump) - 1][2]) > BLUR), 'names jump only while they are a blur');
  }
});

test('land() shows the result at once, cancel() gives none, and a tick is told only once', async () => {
  const told = [], dial = new Turning({ onTick: (i) => told.push(i) });
  dial.set(9, 0);
  const landed = dial.spinTo(4, { now: 0 });
  dial.frame(200);
  dial.land();
  assert.equal(await landed, 4);
  assert.equal(told.at(-1), 4);
  const off = dial.spinTo(7, { now: 0 });
  dial.frame(900);
  dial.cancel();
  assert.equal(await off, null);
  assert.ok(Number.isInteger(dial.p) && !dial.moving);
  const step = dial.glide(-2, { now: 0 }), was = dial.index;
  dial.frame(1000);
  assert.equal(await step, mod(was - 2, 9));
});
