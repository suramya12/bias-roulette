// The dial, drawn on one canvas: a very large circle of which you see an arc. One tick is one name.
// How it moves is in spin-motion.js, where it stands on the page and what the hub does is in stage.js.
// Modes do not use this file: they ask the stage (redesign note in modes.js, "desk").
import { Turning, mod } from './spin-motion.js';

export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const TAU = Math.PI * 2;
const FONT = '"Instrument Sans", system-ui, sans-serif';
const FLOOD = 760;                    // ms: the hub's colour runs over the face when a name is won
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const smooth = (x, from, to) => { const t = clamp((x - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };
const turnOf = (angle) => angle - TAU * Math.round(angle / TAU); // the short way round

// ---------- text in the font that ctx has ----------
/** Lines no wider than `room`. A word that is wider gets a line of its own. */
export function linesOf(ctx, text, room) {
  const lines = [];
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`;
    if (lines.length && ctx.measureText(next).width <= room) lines[lines.length - 1] = next; else lines.push(word);
  }
  return lines;
}
/** The beginning of a text that is wider than `room`, with an ellipsis. */
function shorten(ctx, text, room) {
  let short = text;
  while (short.length > 1 && ctx.measureText(`${short}…`).width > room) short = short.slice(0, -1).trimEnd();
  return `${short}…`;
}

/** The colours of the page as it is now: they come from src/look.css. */
export function readColors(node = document.body) {
  const css = getComputedStyle(node), get = (name) => css.getPropertyValue(name).trim();
  return { face: get('--face'), ink: get('--ink'), accent: get('--accent'), on: get('--on-accent') };
}

/**
 * What stands on a dial, a "band":
 *   count      how many ticks
 *   label(i)   the name at tick i
 *   mark(i)    optional: a letter or number that stands outside the rim at tick i, else null. ' ' is a long tick without a letter
 *   won(i)     optional: the tick is long and in the colour, like on the small dial
 *   zone       optional: one name for this many ticks (an even number). It stands in the middle of its zone, and tick 0 is
 *              the border between two of them. For a few names that all can be read: the two of a match in the cup.
 *   slices     optional: [{ at, size, name }], names of different width that fill the dial: each begins at tick `at` and is
 *              `size` ticks wide. A line down to the hub parts them, and a name stays in sight as long as its slice is.
 */
export class Dial {
  /**
   * hooks: tick(index, speed), a name passes the pointer. grab() -> false when the dial may not be taken now.
   * drop(speed, moved, first), the hand lets go; first: where it took the dial. tap(by), a tap on the name `by` ticks away. geo(geometry), it moved or grew.
   */
  constructor(canvas, hooks = {}) {
    Object.assign(this, { canvas, hooks, ctx: canvas.getContext('2d'), band: null, geo: null, tween: null, fade: 1, fading: null, flooded: null, colors: null, names: null, pending: null });
    this.turning = new Turning({ onTick: (index, speed) => hooks.tick?.(index, speed) });
    this.frame = this.frame.bind(this);
    this.#listen();
  }

  resize(w, h) {
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    Object.assign(this, { w, h, dpr, names: null });
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.draw();
  }

  engrave(band, at = 0) {
    this.turning.set(band.count, at);
    this.band = band;
    this.names = null;
    this.wake();
  }

  /**
   * Go to another place: { up, cx, cy, R, hub, pitch, names, out, label, mark, wordX, wordY }. up: the pointer is at the top, else at
   * the left. hub: radius of the hub. pitch: pixels between ticks. long: a marked tick, in pixels. names: 0 or 1. out: how far the pointer sticks out. wordX, wordY: the middle of the hub's word.
   */
  place(geo, ms = 0) {
    this.names = null; // the pointer draws back at once: where it was there may be a video now
    if (ms && this.geo?.up === geo.up && !reduced.matches && !document.hidden) this.tween = { from: { ...this.geo, out: Math.min(this.geo.out, geo.out) }, to: geo, t0: performance.now(), ms };
    else { this.tween = null; this.geo = geo; this.hooks.geo?.(geo); }
    this.wake();
  }

  /** Take the names off, change them, bring them back: `change` runs while nothing can be read. */
  async swap(change) {
    this.pending = change;
    if (this.band && !reduced.matches && !document.hidden) await this.#fadeTo(0, 120);
    if (this.pending === change) this.flush();
  }
  /** The names that are on their way are there now: before a turn over them begins. */
  flush() {
    const change = this.pending;
    if (!change) return;
    this.pending = null;
    change();
    this.fade = 0;
    this.#fadeTo(1, 200);
  }
  #fadeTo(to, ms) {
    this.fading?.done();
    if (reduced.matches || document.hidden) { this.fade = to; this.wake(); return Promise.resolve(); }
    return new Promise((done) => { this.fading = { from: this.fade, to, ms, t0: performance.now(), done }; this.wake(); });
  }

  /** The hub's colour runs over the face for a moment. */
  flood() { if (!reduced.matches && !document.hidden) { this.flooded = performance.now(); this.wake(); } }

  /** At its new place now. */
  arrive() {
    if (!this.tween) return;
    this.geo = this.tween.to;
    this.tween = null;
    this.hooks.geo?.(this.geo);
    this.draw();
  }

  /** Everything at rest now, on its result. For a page that goes out of sight. */
  land() {
    this.turning.land();
    this.flush();
    this.arrive();
    if (this.fading) { this.fade = this.fading.to; const { done } = this.fading; this.fading = null; done(); }
    this.flooded = null;
    this.wake();
  }

  wake() { this.raf ||= requestAnimationFrame(this.frame); }
  frame(now) {
    this.raf = 0;
    let more = this.turning.frame(now);
    if (this.tween) {
      const { from, to, t0, ms } = this.tween, t = clamp((now - t0) / ms, 0, 1), e = 1 - (1 - t) ** 4, geo = { ...to };
      for (const key of ['cx', 'cy', 'R', 'hub', 'pitch', 'long', 'names', 'out', 'wordX', 'wordY']) geo[key] = from[key] + (to[key] - from[key]) * e;
      this.geo = geo;
      if (t === 1) this.tween = null; else more = true;
      this.hooks.geo?.(geo);
    }
    if (this.fading) {
      const { from, to, ms, t0, done } = this.fading, t = clamp((now - t0) / ms, 0, 1);
      this.fade = from + (to - from) * t;
      if (t === 1) { this.fading = null; done(); } else more = true;
    }
    if (this.flooded !== null) { if (now - this.flooded > FLOOD) this.flooded = null; else more = true; }
    this.draw(now);
    if (more) this.wake();
  }

  // ---------- a hand on the dial ----------
  #listen() {
    const node = this.canvas, turning = this.turning;
    let grab = null;
    const angle = (e) => Math.atan2(e.clientY - this.geo.cy, e.clientX - this.geo.cx);
    const onFace = (e) => !!this.geo && !!this.band && Math.hypot(e.clientX - this.geo.cx, e.clientY - this.geo.cy) < this.geo.R + 24;
    node.addEventListener('pointerdown', (e) => {
      if (e.button || !onFace(e) || this.hooks.grab?.(e) === false) return;
      turning.cancel();
      node.setPointerCapture(e.pointerId);
      grab = { angle: angle(e), at: turning.p, first: turning.p, moved: false, x: e.clientX, y: e.clientY, trail: [[e.timeStamp, turning.p]] };
      node.classList.add('held');
    });
    node.addEventListener('pointermove', (e) => {
      if (!grab) { node.classList.toggle('over', onFace(e)); return; }
      if (!grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 5) return; // a tap that trembles
      const turn = turnOf(angle(e) - grab.angle);
      Object.assign(grab, { moved: true, angle: grab.angle + turn, at: grab.at + turn * this.geo.R / this.geo.pitch * (this.geo.up ? -1 : 1) });
      grab.trail.push([e.timeStamp, grab.at]);
      while (grab.trail.length > 2 && e.timeStamp - grab.trail[0][0] > 90) grab.trail.shift();
      const [t0, p0] = grab.trail[0], gone = (e.timeStamp - t0) / 1000;
      turning.hold(grab.at - 0.11 * Math.sin(TAU * grab.at), gone > 0.02 ? (grab.at - p0) / gone : 0); // each tick holds a little
      this.wake();
    });
    const drop = (e) => {
      if (!grab) return;
      const { trail, moved, first } = grab, [t0, p0] = trail[0], [, p1] = trail.at(-1), gone = (e.timeStamp - t0) / 1000;
      grab = null;
      node.classList.remove('held');
      turning.speed = 0;
      this.wake();
      if (!moved) {
        const { up, cx, cy, R, hub, pitch } = this.geo, far = Math.hypot(e.clientX - cx, e.clientY - cy);
        const by = Math.round(turnOf(angle(e) - (up ? -Math.PI / 2 : Math.PI)) * R / pitch) * (up ? 1 : -1);
        if (e.type === 'pointerup' && far < R && far > hub && by) { this.hooks.tap?.(by); return; }
      }
      this.hooks.drop?.(moved && gone > 0.005 && gone < 0.25 ? (p1 - p0) / gone : 0, moved, first);
    };
    node.addEventListener('pointerup', drop);
    node.addEventListener('pointercancel', drop);
  }

  // ---------- drawing ----------
  /** The names once, with their widths. On a phone they stand side by side: only those with room between them are engraved. */
  #layout() {
    const { ctx, band } = this, geo = this.tween?.to ?? this.geo;
    const times = Math.max(1, Math.ceil(40 / band.count)), n = band.count * times;
    ctx.font = `500 ${geo.label}px ${FONT}`;
    const text = Array.from({ length: band.count }, (_, i) => band.label(i)), width = text.map((t) => ctx.measureText(t).width);
    const free = new Array(n).fill(!geo.up);
    if (geo.up) {
      let end = -Infinity, first = null, last = null; // a few names come round again and again: never the same one twice in a row
      for (let k = 0; k < n; k++) {
        const half = Math.min(width[k % band.count], 180) / 2 + 9, x = k * geo.pitch;
        if (x - half < end || (times > 1 && band.count > 1 && k % band.count === last) || (first !== null && x + half > n * geo.pitch + first)) continue;
        first ??= x - half;
        free[k] = true; end = x + half; last = k % band.count;
      }
    }
    return { n, text, width, free };
  }

  draw(now = performance.now()) {
    const { ctx, geo, band, w, h, dpr } = this;
    if (!w || !geo) return;
    const { colors } = this, { cx, cy, R, hub, up, pitch } = geo;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (up ? cy - R > h : cx - R > w) return; // out of sight
    const circle = (radius, color, alpha = 1) => { ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, radius, 0, TAU); ctx.fill(); };
    circle(R, colors.face);

    let ink = colors.ink, wave = 0;
    if (this.flooded !== null) {
      const t = (now - this.flooded) / FLOOD, grow = clamp(t / 0.36, 0, 1);
      wave = 1 - smooth(t, 0.46, 1);
      circle(hub + (R - hub) * (1 - (1 - grow) ** 3), colors.accent, wave);
      if (grow > 0.7 && wave > 0.5) ink = colors.on;
    }

    const da = pitch / R, a0 = up ? -Math.PI / 2 : Math.PI, dir = up ? 1 : -1, count = band?.count ?? 1;
    const reach = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => Math.abs(turnOf(Math.atan2(y - cy, x - cx) - a0))));
    const { p, blur } = this.turning, speed = Math.abs(this.turning.speed), span = Math.min(reach, Math.PI) / da;
    const smear = speed / 60 * 0.6 * pitch, short = clamp(pitch * 0.8, 9, 16), { long } = geo;

    // Ticks: long where a letter begins. A tick that moves is drawn as wide as its way in one frame, so nothing flickers.
    const plain = [], marked = [], marks = [], won = [];
    for (let k = Math.ceil(p - span); k <= Math.floor(p + span); k++) {
      const mark = band?.mark?.(mod(k, count)), a = a0 + dir * (k - p) * da;
      (band?.won?.(mod(k, count)) ? won : mark ? marked : plain).push(a);
      if (mark) marks.push([mark, a, Math.abs(k - p) * pitch]);
    }
    const ring = (list, length, width, alpha, blurred, color = ink) => {
      if (!list.length) return;
      const r = R - length / 2, half = (width + blurred) / 2 / r;
      ctx.strokeStyle = color; ctx.lineWidth = length; ctx.globalAlpha = Math.max(0.05, alpha * width / (width + blurred));
      ctx.beginPath();
      for (const a of list) { ctx.moveTo(cx + r * Math.cos(a - half), cy + r * Math.sin(a - half)); ctx.lineTo(cx + r * Math.cos(a + half), cy + r * Math.sin(a + half)); }
      ctx.stroke();
    };
    ring(plain, short, 1.4, 0.55, Math.min(smear, pitch));
    ring(marked, long, 1.8, 0.55 + 0.45 * this.fade, smear);
    ring(won, long, 3, this.fade, smear, colors.accent);

    ctx.textBaseline = 'middle';

    // Letters stand outside the rim, like the scale of a receiver. They make room for the pointer.
    ctx.fillStyle = colors.ink; ctx.textAlign = 'center'; ctx.font = `600 ${geo.mark}px ${FONT}`;
    for (const [text, a, far] of marks) {
      const alpha = smooth(far, 24, 44) * (1 - blur) * this.fade * 0.78;
      if (alpha < 0.02) continue;
      ctx.globalAlpha = alpha;
      this.#write(text, R + geo.mark * (up ? 1 : 1.05), a);
    }

    // Names near the pointer. The one at the pointer is the large one on the page.
    const show = geo.names * (1 - blur) * this.fade;
    if (band?.slices) this.#slices(show, ink, blur);
    else if (band?.zone) this.#zones(show, ink);
    else if (band && show > 0.02) {
      const L = this.names ??= this.#layout(), near = (up ? Math.min(w * 0.6, 420) : Math.min(h * 0.46, 380)) / pitch;
      const r = R - long - 12 - (up ? geo.label * 0.6 : 0), room = R - hub - long - 28;
      ctx.fillStyle = ink; ctx.font = `500 ${geo.label}px ${FONT}`; ctx.textAlign = up ? 'center' : 'left';
      // On a phone the name at the pointer is always there, engraved or not: it comes as the dial slows, and those in its way go.
      const mid = Math.round(p), here = up ? (1 - smooth(Math.abs(mid - p), 0.2, 0.5)) * (1 - smooth(speed, 3, 9)) : 0;
      const half = (k) => Math.min(L.width[mod(k, count)], 180) / 2 + 9;
      for (let k = Math.ceil(p - near); k <= Math.floor(p + near); k++) {
        const i = mod(k, count), far = Math.abs(k - p), free = L.free[mod(k, L.n)] ? 1 : 0;
        const there = k === mid ? Math.max(free, here) : up && Math.abs(k - mid) * pitch < half(k) + half(mid) ? free * (1 - here) : free;
        const alpha = show * there * (1 - far / near) ** 1.25 * (up ? 1 : smooth(far, 0.35, 1));
        if (alpha < 0.03) continue;
        ctx.globalAlpha = alpha;
        this.#write(L.width[i] > (up ? 180 : room) ? this.#cut(L, i, up ? 180 : room) : L.text[i], r, a0 + dir * (k - p) * da);
      }
    }

    if (geo.out > 0.5) {
      ctx.globalAlpha = 1; ctx.fillStyle = colors.accent;
      const length = geo.out + long + 4;
      if (up) ctx.fillRect(cx - 2, cy - R - geo.out, 4, length); else ctx.fillRect(cx - R - geo.out, cy - 2, length, 4);
    }
    ctx.globalAlpha = 1;
  }
  /** Text on the rim, in the place where it can be read at the pointer. */
  #write(text, r, a, y = 0) {
    const { ctx, geo: { cx, cy, up } } = this;
    ctx.save(); ctx.translate(cx + r * Math.cos(a), cy + r * Math.sin(a)); ctx.rotate(a + (up ? Math.PI / 2 : -Math.PI)); ctx.fillText(text, 0, y); ctx.restore();
  }
  /** One name for each zone. The one at the pointer, or the two when it stands between them, are read first. */
  #zones(show, ink) {
    if (show < 0.02) return;
    const { ctx, geo, band, w, h } = this, { R, hub, up, pitch, long, label } = geo, { zone, count } = band, { p } = this.turning;
    const room = up ? Math.min(w / 2, zone * pitch) - 20 : R - hub - long - 24, r = R - long - 10 - (up ? label * 0.6 : 0), da = pitch / R, a0 = up ? -Math.PI / 2 : Math.PI;
    const near = (up ? w : h) / 2 / pitch + zone, cache = this.names ??= new Map();
    ctx.fillStyle = ink; ctx.textAlign = up ? 'center' : 'left';
    for (let z = Math.floor((p - near) / zone); z <= (p + near) / zone; z++) {
      const at = (z + 0.5) * zone, name = band.label(mod(Math.floor(at), count)), far = Math.abs(at - p) / zone;
      if (!cache.has(name)) cache.set(name, this.#lines(name, room, up ? 1 : 3, label));
      const { font, lines } = cache.get(name), a = a0 + (up ? 1 : -1) * (at - p) * da;
      ctx.font = font; ctx.globalAlpha = show * (1 - 0.7 * smooth(far, 0.5, 0.95));
      lines.forEach((line, i) => this.#write(line, r, a, (i - (lines.length - 1) / 2) * label * 1.1));
    }
  }
  /** Names of different width: a line where one ends, and the name of each as near to the pointer as its slice allows. */
  #slices(show, ink, blur) {
    const { ctx, geo, band, w, h } = this, { R, hub, up, pitch, long, label, cx, cy } = geo, { slices, count } = band, { p } = this.turning;
    const da = pitch / R, a0 = up ? -Math.PI / 2 : Math.PI, dir = up ? 1 : -1, near = (up ? w : h) / pitch, r = R - long - 10 - (up ? label * 0.6 : 0);
    const cache = this.names ??= new Map(), pieces = [];
    for (let k = Math.floor((p - near) / count); k <= (p + near) / count; k++) for (const { at, size, name } of slices) pieces.push({ from: k * count + at, size, name });
    if (slices.length > 1) {
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.45 * this.fade * (1 - blur); ctx.beginPath();
      for (const { from } of pieces) { const a = a0 + dir * (from - p) * da, x = Math.cos(a), y = Math.sin(a); ctx.moveTo(cx + R * x, cy + R * y); ctx.lineTo(cx + hub * x, cy + hub * y); }
      ctx.stroke();
    }
    if (show < 0.02) return;
    ctx.fillStyle = ink; ctx.textAlign = up ? 'center' : 'left';
    for (const { from, size, name } of pieces) {
      // Across the rim on a phone, along the way to the hub on a wide window: there a name takes up to three lines.
      const room = up ? Math.min(size * pitch - 16, w - 48) : R - hub - long - 24, most = up ? 1 : Math.min(3, Math.floor((size * pitch - 8) / (label * 1.1)));
      const key = `${name}/${size}`;
      if (!cache.has(key)) cache.set(key, this.#lines(name, room, most, label));
      const { font, lines } = cache.get(key);
      ctx.font = font;
      const half = Math.min(size / 2, ((up ? Math.max(...lines.map((line) => ctx.measureText(line).width)) : lines.length * label * 1.1) / 2 + 8) / pitch);
      const at = clamp(p, from + half, from + size - half), a = a0 + dir * (at - p) * da, here = p >= from && p < from + size;
      ctx.globalAlpha = show * (here ? 1 : 0.55);
      lines.forEach((line, i) => this.#write(line, r, a, (i - (lines.length - 1) / 2) * label * 1.1));
    }
  }
  /** A name in at most `most` lines: condensed when that helps, and only then cut. */
  #lines(name, room, most, size) {
    const { ctx } = this, wide = (text) => ctx.measureText(text).width > room;
    let font, lines;
    for (const style of ['', 'condensed ']) {
      font = ctx.font = `600 ${style}${size}px ${FONT}`;
      lines = linesOf(ctx, name, room);
      if (lines.length <= most && !lines.some(wide)) return { font, lines };
    }
    return { font, lines: [...lines.slice(0, most - 1), lines.slice(most - 1).join(' ')].filter(Boolean).map((line) => (wide(line) ? shorten(ctx, line, room) : line)) };
  }
  #cut(L, i, room) {
    L.cut ??= new Map();
    if (!L.cut.has(i)) L.cut.set(i, shorten(this.ctx, L.text[i], room));
    return L.cut.get(i);
  }
}

/** A whole dial, still, on any canvas: its middle at x, y. colors: from readColors(). */
export function drawWhole(ctx, { x: cx, y: cy, R, colors, count, won }) {
  ctx.fillStyle = colors.face; ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  const width = clamp(TAU * R / count * 0.34, R * 0.002, R * 0.014); // more than a thousand ticks: a fine ring
  for (const mine of [false, true]) {
    ctx.strokeStyle = mine ? colors.accent : colors.ink; ctx.globalAlpha = mine ? 1 : 0.5; ctx.lineWidth = mine ? Math.max(width * 1.7, R * 0.01) : width;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (!!won(i) !== mine) continue;
      const a = TAU * i / count - Math.PI / 2, x = Math.cos(a), y = Math.sin(a), out = R * 0.955, long = R * (mine ? 0.2 : 0.055);
      ctx.moveTo(cx + out * x, cy + out * y); ctx.lineTo(cx + (out - long) * x, cy + (out - long) * y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * The whole dial, small and still, for the Collection: one tick for each name, the ones that are won long and in colour.
 * -> { node, draw({ count, won(i) }) }. The caller gives node its size, and may put a hub in its middle.
 */
export function createSmallDial() {
  const node = document.createElement('canvas');
  node.className = 'small-dial';
  node.setAttribute('aria-hidden', 'true');
  let shown = null;
  function draw(what = shown) {
    shown = what;
    const size = node.clientWidth;
    if (!shown || !size) return;
    const dpr = Math.min(devicePixelRatio || 1, 3), ctx = node.getContext('2d'), R = size / 2;
    node.width = node.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWhole(ctx, { x: R, y: R, R, colors: readColors(node), ...shown });
  }
  new ResizeObserver(() => draw()).observe(node);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => draw());
  return { node, draw };
}
