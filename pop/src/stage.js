// The stage: where the dial stands, what the hub says and does, and which mode they belong to.
//
// There is one dial and one hub, and every mode uses them. A mode asks for its own desk, once, in mount:
//
//   const desk = context.desk(section);
//   desk.engrave({ count, label: (i) => name, mark: (i) => letter or null }, at);
//   desk.level('list');
//   desk.hub('Pick one', () => ...);
//   const index = await desk.spinTo(drawn, { least: 60, seconds: 3.4 });   // null when it was called off
//
// What a desk is told counts at once when its mode is on screen, and else as soon as it is: a mode that comes back finds
// the dial, the hub and the names as it left them. Off screen, in a hidden tab and with reduced motion nothing travels:
// spinTo() gives the same result right away.
//
// desk
//   engrave(band, at = 0, { soft })  Put names on the dial (dial.js, "band"). soft: fade from the names that are there.
//   level(name, ms = 520)            How much of the dial is seen: one of LEVELS below. pair: only its edge, with room on it
//                                    for a few names in zones (dial.js, "zone").
//   hub(label, press, { off, dark, retry })  The main button. press(event) runs on a click, and on a press on a turning dial.
//                                    off: nothing to do now. dark: a video plays, the lights go down.
//                                    retry: what was pressed did not work, and this is the same once more.
//   spinTo(index, { least, seconds, flick })  Turn to a drawn result. flick: the speed of a hand, instead of a push.
//   brake()                          At rest within a second, on the same result.
//   land(), cancel()                 At rest now: on the result, or where it is (the spin gives null).
//   turn(by), goTo(index)            A few names on or back, or to one name, without a draw.
//   follow(index)                    Run along to a name without a sound, for a list that is scrolled. on.tick is not called.
//   flood()                          The hub's colour runs over the face: something was won.
//   index, moving
//   focusHub()                       The hub takes the keyboard, when the button that had it goes away.
//   busy                             Set it while a round runs: then a press on the dial is a press on the hub.
//   on.tick(index, speed)            A name passes the pointer. speed in names a second: over 26 nobody can read it.
//   on.flick(speed) -> boolean       The hand threw the dial. Draw a result and spinTo() it, or return false.
//   on.turned(index)                 The visitor turned the dial to a name: by hand, by a tap on a name, by keys.
//                                    Without on.turned and on.flick the dial cannot be taken.
//   on.place(area)                   The window or the level changed. Also right after level().
//
// Under the dial a mode has the space that the dial leaves free. Its section is exactly that box, and scrolls in itself,
// so nothing of a mode is ever behind the dial, the hub or the header. That is also what keeps them off a video.
import { Dial, readColors, reduced } from './dial.js';
import { mod } from './spin-motion.js';

const LEVELS = ['idle', 'landed', 'watch', 'list', 'pair', 'away'];
// a marked tick, in pixels
const LONG = 33.6;
// ms: so far apart are two presses that both count
const DOUBLE = 450;
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

/**
 * Where everything stands in a window of W x H. Phones and upright tablets: the dial rises from the bottom.
 * Wider windows: it comes in from the right. top, left: what the device keeps for itself, such as a notch. Every number the layout needs is made here and nowhere else.
 * -> { geo, area }. area: { side, short, tight, head, x, w, h: the box of the section, and for the roulette
 *    nameX, nameW, nameB (where the name ends below), line (the height of the pointer) and pictureW }
 */
export function layout(level, W, H, { top = 0, left = 0 } = {}) {
  const side = W > H * 1.05, short = side && H < 520, pair = level === 'pair', names = level === 'idle' || level === 'landed' || pair ? 1 : 0, long = pair ? 20 : LONG;
  if (!side) {
    // on a phone that is not tall the dial sinks when there is something to read above it
    const wide = W >= 600, tight = H < 720, head = 104 + top, R = Math.max(W * 1.25, 440), low = H < 800 && !names;
    const hubTop = H - (pair ? clamp(H * 0.128, 72, 132) : low ? clamp(H * 0.12, 64, 88) : clamp(H * 0.2, 112, 184));
    const rim = { idle: Math.max(H * 0.55, head + 150), landed: hubTop - (tight ? 72 : 86), pair: hubTop - (wide ? 58 : 50), away: H + 60 }[level] ?? hubTop - (low ? 40 : 54);
    const out = names && !pair ? (tight ? 30 : 40) : 12, x = wide ? 48 : 24;
    return {
      geo: { up: true, cx: W / 2, cy: rim + R, R, hub: rim + R - (level === 'away' ? H + 90 : hubTop), pitch: wide ? 24 : 20, long, names, out, label: wide ? 17 : 14, mark: 15, wordX: W / 2, wordY: (hubTop + H) / 2 },
      area: { side, short, tight, wide, head, x, w: W, h: (level === 'away' ? H : rim - out - 8) - head, nameX: x, nameW: Math.min(W - 48, 720), nameB: rim - out - 16, line: rim, pictureW: Math.min(W, 500) },
    };
  }
  const head = (short ? 56 : 88) + top, hubW = pair ? clamp(W * 0.145, 132, 236) : short ? Math.max(140, W * 0.17) : Math.min(236, W * 0.165), hubX = W - hubW;
  const R = Math.max(H * 1.15, 560), line = Math.round(H * (short ? 0.6 : 0.5)), x = (short ? 24 : 64) + left, edge = hubX - (short ? 44 : 72);
  // On the narrowest one the names still get 70 pixels between the ticks and the hub.
  const rim = { idle: Math.min(W * 0.61, hubX - long - 24 - 70), pair: hubX - long - 24 - clamp(W * 0.078, 72, 132), away: W + 60 }[level] ?? edge;
  // A photo is 500 pixels wide, so it is never shown larger.
  // with room for the line under it
  const pictureW = Math.min(500, (edge - x) * (short ? 0.42 : 0.46), (H - head - (short ? 44 : 64)) * 0.8);
  const nameX = level === 'landed' ? x + pictureW + (short ? 24 : 40) : x;
  return {
    geo: { up: false, cx: rim + R, cy: line, R, hub: rim + R - (level === 'away' ? W + 90 : hubX), pitch: short ? 25 : 31, long, names: level === 'idle' || pair ? 1 : 0, out: names && !pair ? rim - nameX : 16,
      label: short ? 14 : 17, mark: short ? 14 : 17, wordX: W - hubW / 2 + (short ? 4 : 8), wordY: line },
    area: { side, short, tight: false, wide: true, head, x, w: level === 'away' ? W : rim - (pair ? 40 : short ? 34 : 42), /* the letters stand outside the rim */ h: H - head, nameX, nameW: rim - nameX - (level === 'idle' ? 56 : 28), nameB: line, line, pictureW },
  };
}

/**
 * What the layout starts from: the window, what the device or the line about the connection keeps for itself, and the
 * colours. Asking for these makes the browser lay out a page that has changed, which takes a phone 50 ms or more. So it
 * is asked once before there is a page (app.js), and then only when one of them changes.
 */
export function measure() {
  const css = getComputedStyle(document.documentElement), length = (name) => parseFloat(css.getPropertyValue(name)) || 0;
  return { W: innerWidth, H: innerHeight, top: length('--safe-top'), left: length('--safe-left'), colors: readColors() };
}

/** nodes: { canvas, hub, tuner }. sound: the shared Sound. view: from measure(). */
export function createStage({ canvas, hub, tuner }, { sound, view }) {
  const root = document.documentElement, label = hub.firstElementChild, desks = new Map();
  // chase: the index the dial runs along to. said: what the hub said when it was pressed. between: something else was pressed since
  let current = null, area = null, pressed = -Infinity, said = '', between = false, chase = null;
  const quiet = () => reduced.matches || document.hidden;

  const dial = new Dial(canvas, {
    tick(index, speed) {
      if (chase !== null) { describe(); return; }
      sound.tick();
      if (sound.enabled && speed < 30 && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(4);
      current.on.tick?.(index, speed);
      describe();
    },
    grab(event) {
      if (!current || current.state.off) return false;
      chase = null;
      // a press on a turning dial stops it, like the hub
      if ((dial.turning.moving && !current.byHand) || current.busy) { press(event); return false; }
      return !!(current.on.turned || current.on.flick);
    },
    async drop(speed, moved, first) {
      const desk = current;
      if (moved && Math.abs(speed) > 9 && desk.on.flick?.(speed)) return;
      // not a throw, and no name to choose: back it goes
      if (moved && !desk.on.turned) { moving(desk, dial.turning.glide(first - Math.round(dial.turning.p))); return; }
      if (await moving(desk, dial.turning.settle()) !== null && moved) desk.on.turned?.(dial.turning.index);
    },
    tap(by) { if (current.on.turned) current.turn(by); else dial.turning.settle(); },
    geo({ cx, cy, R, hub: radius, up, wordX, wordY }) {
      Object.assign(hub.style, { left: `${cx - radius}px`, top: `${cy - radius}px`, width: `${radius * 2}px`, height: `${radius * 2}px` });
      Object.assign(label.style, { left: `${wordX - cx + radius}px`, top: `${wordY - cy + radius}px` });
      Object.assign(tuner.style, { left: `${up ? cx : cx - R + 14}px`, top: `${up ? cy - R + 14 : cy}px` });
    },
  });

  /** A motion the visitor's own hand made: the dial may be taken again while it lasts. */
  async function moving(desk, motion) {
    desk.byHand = true;
    dial.wake();
    try { return await motion; } finally { desk.byHand = false; }
  }

  /** One frame of follow(): a part of what is left of the way. */
  let seen = 0;
  function run(now) {
    const { turning } = dial, gone = Math.min(now - seen, 50);
    seen = now;
    if (chase === null || turning.motion) { chase = null; return; }
    const { count } = turning, way = mod(chase - turning.p, count), left = way > count / 2 ? way - count : way;
    const last = Math.abs(left) < 0.02;
    turning.hold(last ? Math.round(turning.p + left) : turning.p + left * (1 - Math.exp(-gone / 70)), 0);
    dial.wake();
    if (last) chase = null; else requestAnimationFrame(run);
  }

  /** Say what the pointer is on, for a screen reader on the slider. */
  function describe() {
    const { band } = current.state, at = dial.turning.index;
    if (!band) return;
    for (const [name, value] of Object.entries({ valuemin: 1, valuemax: band.count, valuenow: at + 1, valuetext: (band.full ?? band.label)(at) })) tuner.setAttribute(`aria-${name}`, value);
  }

  function place(ms = 0) {
    const { W, H } = view, { level } = current.state, { geo, area: box } = layout(level, W, H, view);
    area = box;
    for (const name of ['side', 'short', 'tight']) root.classList.toggle(name, box[name]);
    root.classList.toggle('up', !box.side);
    for (const [name, value] of Object.entries({ head: box.head, x: box.x, w: box.w, h: box.h, 'name-x': box.nameX, 'name-w': box.nameW, 'name-b': box.nameB, line: box.line, picture: box.pictureW, hub: hub.hidden ? 0 : W - geo.wordX, word: hub.hidden ? 0 : H - geo.wordY })) root.style.setProperty(`--${name}`, `${Math.round(value * 10) / 10}px`);
    tuner.setAttribute('aria-orientation', box.side ? 'vertical' : 'horizontal');
    dial.resize(W, H);
    dial.place(geo, ms);
    hub.hidden = level === 'away';
    const held = document.activeElement === tuner;
    tuner.hidden = hub.hidden || !current.on.turned;
    // a press on the slider began a round: the keyboard goes on at the hub
    if (held && tuner.hidden && !hub.hidden) current.focusHub();
    current.on.place?.(box);
  }

  function showHub() {
    const { label: words = '', off = false, dark = false } = current.state;
    if (label.textContent !== words) label.textContent = words;
    hub.classList.toggle('long', words.length > 11);
    hub.classList.toggle('lines', words.length > 14);
    // `disabled` would drop the focus
    hub.setAttribute('aria-disabled', String(off));
    document.body.classList.toggle('dark-hub', dark);
  }

  function press(event) {
    if (!current || current.state.off) return;
    // when it was pressed: a slow computer may get here much later
    const now = event.timeStamp;
    // The second half of a double click. It is not for what the first half brought, which may be another mode or another cup.
    // Where the hub says the same as before, or asks for the same once more, it is another press: without motion a showdown is
    // that quick, and so is "no connection".
    const says = `${current.id} ${current.state.label}`;
    if (now - pressed < DOUBLE && (current.moving || current.busy || (says !== said && !between && !current.state.retry))) return;
    pressed = now;
    said = says;
    between = false;
    sound.unlock();
    current.state.press?.(event);
  }
  hub.addEventListener('click', press);
  document.addEventListener('click', ({ target }) => { if (target !== hub && target !== label && target !== canvas) between = true; }, true);
  // a held key is one press
  hub.addEventListener('keydown', (event) => { if (event.repeat && event.key !== 'Tab') event.preventDefault(); });

  const STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 10, PageUp: -10 };
  document.addEventListener('keydown', (event) => {
    const { target } = event;
    if (!current || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return;
    if ((event.code === 'Space' && target === document.body) || ([' ', 'Enter'].includes(event.key) && target === tuner)) {
      event.preventDefault();
      if (!event.repeat && !hub.hidden) press(event);
      return;
    }
    if (target !== tuner && target !== hub) return;
    const { band } = current.state;
    const by = event.key === 'Home' ? -dial.turning.index : event.key === 'End' ? (band?.count ?? 1) - 1 - dial.turning.index : STEPS[event.key];
    if (!by || !band || !current.on.turned || current.state.off || (dial.turning.moving && !current.byHand)) return;
    event.preventDefault();
    current.turn(by, { still: true });
  });

  function createDesk(id) {
    const desk = {
      id, on: {}, byHand: false,
      busy: false,
      state: { band: null, at: 0, level: 'idle', label: '', press: null, off: false, dark: false, retry: false },
      get area() { return area; },
      get index() { return desk === current ? dial.turning.index : desk.state.at; },
      get moving() { return desk === current && dial.turning.moving && !desk.byHand; },
      async engrave(band, at = 0, { soft = false } = {}) {
        Object.assign(desk.state, { band, at });
        if (desk !== current) return;
        chase = null;
        const change = () => { if (desk === current && desk.state.band === band) { dial.engrave(band, at); describe(); } };
        if (soft) await dial.swap(change); else change();
      },
      level(level, ms = 520) {
        if (!LEVELS.includes(level)) throw new Error(`There is no level ${level}`);
        desk.state.level = level;
        if (desk === current) place(ms);
      },
      hub(words, act, { off = false, dark = false, retry = false } = {}) {
        Object.assign(desk.state, { label: words, press: act, off, dark, retry });
        if (desk === current) showHub();
      },
      spinTo(index, { least = 60, seconds = 3.4, flick = 0 } = {}) {
        if (desk !== current || quiet()) {
          desk.cancel();
          desk.state.at = index;
          if (desk === current) { dial.engrave(desk.state.band, index); describe(); }
          desk.on.tick?.(index, 0);
          return Promise.resolve(index);
        }
        dial.flush();
        chase = null;
        const { turning } = dial, motion = flick ? turning.flick(flick, index) : turning.spinTo(index, { least, seconds });
        dial.wake();
        return motion;
      },
      turn(by, { still = false } = {}) {
        if (desk !== current) return;
        chase = null;
        const { turning } = dial;
        if (still || quiet()) { turning.cancel(); turning.hold(Math.round(turning.p) + by); dial.wake(); desk.on.turned?.(turning.index); return; }
        moving(desk, turning.glide(by)).then((at) => { if (at !== null) desk.on.turned?.(at); });
      },
      goTo(index) {
        const { count } = desk.state.band, way = mod(index - desk.index, count), by = way > count / 2 ? way - count : way;
        if (desk !== current || quiet() || !by) { desk.state.at = index; if (desk === current) { dial.engrave(desk.state.band, index); describe(); } return; }
        chase = null;
        moving(desk, dial.turning.glide(by));
      },
      follow(index) {
        if (desk !== current || quiet()) { desk.state.at = index; if (desk === current && dial.turning.index !== index) { dial.engrave(desk.state.band, index); describe(); } return; }
        if (dial.turning.motion || (chase === null && dial.turning.index === index)) return;
        if (chase === null) { seen = performance.now(); requestAnimationFrame(run); }
        chase = index;
      },
      brake() { if (desk.moving) dial.turning.brake(); },
      land() { if (desk === current) dial.land(); },
      cancel() { if (desk === current) dial.turning.cancel(); },
      flood() { if (desk === current) dial.flood(); },
      focusHub() { if (desk === current) hub.focus({ preventScroll: true }); },
    };
    return desk;
  }

  addEventListener('resize', () => { view = measure(); if (current) place(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) dial.land(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { view = measure(); dial.colors = view.colors; dial.wake(); });
  // The canvas does not wait for a font: draw the names again when it is there.
  document.fonts?.load(`500 20px "Instrument Sans"`).then(() => { dial.names = null; dial.wake(); if (current) current.on.place?.(area); });

  return {
    /** A video starts: the dial does not take its time any more to get out of the way. */
    clear() { dial.arrive(); },
    /** The desk of a mode: the same one every time. */
    desk({ id }) {
      if (!desks.has(id)) desks.set(id, createDesk(id));
      return desks.get(id);
    },
    /** This mode is on screen now. The one before it has been told to stop. */
    show({ id }) {
      const next = this.desk({ id }), first = !current;
      if (next === current) return;
      chase = null;
      if (current) { dial.land(); current.state.at = dial.turning.index; }
      current = next;
      dial.colors ??= view.colors;
      if (next.state.band) dial.engrave(next.state.band, next.state.at); else dial.band = null;
      showHub();
      place(first ? 0 : 420);
      if (next.state.band) describe();
    },
  };
}
