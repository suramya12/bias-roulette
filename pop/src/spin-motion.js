// How the dial moves. No drawing and no page here, so all of it can be tested.
//
// A position counts ticks: 2 is the third name, 2.5 stands between two. A path is a list of positions,
// one for every 1/240 of a second, so the dial is where it should be at any frame rate.
// The result of a spin is drawn before the dial moves. A path always ends on that result.
export const STEP = 1 / 240;
const TAU = Math.PI * 2;
const DETENT = 30;                            // how hard a tick holds the dial
const HOLD = 11;                              // friction once a tick has caught it
export const BLUR = 44;                       // faster than this (ticks a second) nobody can read a name
const STOP = 0.9;                             // seconds from a second press to rest

const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const smooth = (x, from, to) => { const t = clamp((x - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };
export const mod = (i, n) => ((i % n) + n) % n;

/** Runs from `at` with speed v and friction c until a tick holds it. launch: a short pull back, then the push. */
export function run(v, c, { at = 0, launch = false } = {}) {
  const path = [at];
  let x = at, held = false;
  if (launch) {
    const back = 0.7, wind = 0.13, push = 0.22;
    for (let t = STEP; t < wind; t += STEP) path.push(at - back * Math.sin(Math.PI / 2 * t / wind));
    for (let t = STEP; t < push; t += STEP) path.push(at - back + v * t * t / (2 * push));
    x = path.at(-1);
  }
  for (let i = 0; i < 12 / STEP; i++) {
    // Too slow to climb over the next tick: this one keeps it.
    if (!held && v * v / 2 + DETENT / TAU * (1 - Math.cos(TAU * x)) < DETENT / Math.PI) held = true;
    v += (-(held ? HOLD : c) * v - DETENT * Math.sin(TAU * x)) * STEP;
    x += v * STEP;
    path.push(x);
    if (held && Math.abs(v) < 0.25 && Math.abs(x - Math.round(x)) < 0.01) break;
  }
  path.push(Math.round(x) + 0); // + 0: never -0
  return path;
}

/** The run from rest that ends exactly `ticks` further on, in about `seconds`. The push is searched, the rest is physics. */
export function runTo(ticks, seconds) {
  let c = Math.max(1, 5 / seconds), best = null;
  for (let round = 0; round < 5; round++) {
    const path = push(ticks, c), took = path.length * STEP;
    if (!best || Math.abs(took - seconds) < Math.abs(best.length * STEP - seconds)) best = path;
    if (Math.abs(took - seconds) < 0.12) break;
    c = clamp(c * (took / seconds) ** 1.5, 0.35, 9);
  }
  return best;
}
function push(ticks, c) {
  let low = 0, high = ticks * c * 2 + 80, path;
  for (let i = 0; i < 40; i++) {
    const v = (low + high) / 2, end = (path = run(v, c, { launch: true })).at(-1);
    if (end === ticks) return path;
    if (end < ticks) low = v; else high = v;
  }
  const off = ticks - path.at(-1); // no push ends there: lean the whole run a little
  return path.map((x, i) => x + off * i / (path.length - 1));
}

/** From `at` with speed v to rest at `end`, slowing down all the way. */
function ease(at, v, end, seconds) {
  const n = Math.round(seconds / STEP), way = end - at;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return at + v * seconds * t * (1 - t) ** 2 + way * t * t * (3 - 2 * t);
  });
}

/** The position of a dial with `count` names, and whatever moves it. frame(now) moves it on; the caller draws. */
export class Turning {
  constructor({ onTick } = {}) {
    Object.assign(this, { onTick, count: 1, p: 0, speed: 0, blur: 0, motion: null, last: 0, seen: null });
  }
  get index() { return mod(Math.round(this.p), this.count); }
  get moving() { return !!this.motion; }

  set(count, at = 0) {
    this.cancel();
    Object.assign(this, { count, p: at, last: Math.round(at), speed: 0, blur: 0 });
  }

  /**
   * Follow a path. Positions in it are measured in the direction of travel. target: the index it has to rest on. When the
   * path ends elsewhere the names are moved on under the pointer, at a moment when they go by too fast to be read.
   * -> the index it rests on, or null when it was called off.
   */
  follow(path, { dir = 1, base = 0, target = null, now = performance.now() } = {}) {
    this.cancel();
    const end = base + path.at(-1);
    let shift = target === null ? 0 : mod(target * dir - end, this.count);
    if (shift > this.count / 2) shift -= this.count;
    return new Promise((done) => { this.motion = { path, dir, base, shift, from: now, done }; });
  }

  /** Turn on to `index`, at least `least` ticks away. */
  spinTo(index, { least = 60, seconds = 4, now } = {}) {
    const start = Math.round(this.p);
    let ticks = mod(index - start, this.count);
    while (ticks < least) ticks += this.count;
    return this.follow(runTo(ticks, seconds), { base: start, target: index, now });
  }

  /** Let go at speed v, in its own direction, for a result that is drawn already. */
  flick(v, index, { now } = {}) {
    const dir = Math.sign(v) || 1, s = this.p * dir, base = Math.floor(s);
    return this.follow(run(clamp(Math.abs(v), BLUR + 6, 240), 1.05, { at: s - base }), { dir, base, target: index, now });
  }

  /** A few names on or back, for a tap on a name or a key. */
  glide(by, { now } = {}) {
    const dir = Math.sign(by) || 1, start = Math.round(this.p) * dir;
    return this.follow(ease(0, 0, Math.abs(by), 0.34), { dir, base: start, now });
  }

  /** Into the nearest tick, for a hand that lets go. */
  settle({ now } = {}) {
    const end = Math.round(this.p), off = this.p - end;
    return this.follow(Array.from({ length: 36 }, (_, i) => off * Math.exp(-i / 8) * Math.cos(i / 5)).concat(0), { base: end, now });
  }

  /** A second press: at rest within a second, on the same result. */
  brake(now = performance.now()) {
    const m = this.motion;
    if (!m || m.braked || (m.path.length - 1) * STEP - (now - m.from) / 1000 <= STOP) return;
    this.#shift();
    const s = this.p * m.dir, base = Math.floor(s), end = m.base + m.path.at(-1), v = Math.max(0, this.speed * m.dir);
    if (v > BLUR) {
      const path = run(Math.min(v, 160), 10, { at: s - base });
      const off = mod(end - base - path.at(-1), this.count);
      Object.assign(m, { path, base: base + off - (off > this.count / 2 ? this.count : 0) });
    } else Object.assign(m, { path: ease(s - base, v, end - base, STOP), base });
    Object.assign(m, { from: now, braked: true });
  }

  #shift() {
    const m = this.motion;
    if (!m?.shift) return;
    m.base += m.shift;
    this.p += m.shift * m.dir;
    m.shift = 0;
  }

  /** Move to where the dial is now. True while something still moves. */
  frame(now) {
    const m = this.motion, gone = this.seen === null ? 16 : clamp(now - this.seen, 0, 100);
    this.seen = now;
    if (m) {
      const at = Math.max(0, now - m.from) / 1000 / STEP, i = Math.floor(at);
      if (i >= m.path.length - 1) this.land();
      else {
        this.speed = m.dir * (m.path[i + 1] - m.path[i]) / STEP;
        this.p = m.dir * (m.base + m.path[i] + (m.path[i + 1] - m.path[i]) * (at - i));
        if (m.shift && (this.blur > 0.97 || at * STEP > 0.2)) this.#shift();
        this.#say();
      }
    }
    this.blur += (smooth(Math.abs(this.speed), 16, BLUR) - this.blur) * (1 - Math.exp(-gone / 40));
    if (this.blur < 0.01) this.blur = 0;
    if (this.motion || this.blur) return true;
    this.seen = null;
    return false;
  }

  /** Follow a finger. */
  hold(p, speed = 0) { this.p = p; this.speed = speed; this.#say(); }

  #say() {
    const at = Math.round(this.p);
    if (at === this.last) return;
    this.last = at;
    this.onTick?.(this.index, Math.abs(this.speed));
  }

  /** Be at rest on the result now. */
  land() {
    const m = this.motion;
    if (!m) return;
    this.#shift();
    this.p = Math.round(m.dir * (m.base + m.path.at(-1)));
    this.#rest();
    m.done(this.index);
  }
  /** Call the motion off: rest where it is. */
  cancel() {
    const m = this.motion;
    if (!m) return;
    this.p = Math.round(this.p);
    this.#rest();
    m.done(null);
  }
  #rest() { this.motion = null; this.speed = 0; this.last = NaN; this.#say(); }
}
