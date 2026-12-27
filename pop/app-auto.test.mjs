// Top 100 on its own: the mode is mounted with a stand-in for the page, the dial and the player.
import test from 'node:test';
import assert from 'node:assert/strict';

class Element {
  constructor() {
    this.children = []; this.listeners = {}; this.dataset = {}; this.hidden = false; this.style = {}; this.clientHeight = 0; this.classes = new Set();
    this.classList = { add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c), toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)) };
  }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  click() { this.listeners.click?.({ target: this }); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute() {}
  querySelector(selector) {
    if (selector === '.at') return this.children.find((child) => child.classes.has('at')) ?? null;
    this.parts ??= {}; return this.parts[selector] ||= new Element();
  }
  contains() { return false; }
  getBoundingClientRect() { return { top: 0, bottom: 0 }; }
  closest(selector) { return selector === '[hidden]' && this.hidden ? this : null; }
}

test('Top 100: keep playing skips stale timers, resumes after three failures, waits for a hidden tab, and stops on mode exit', async () => {
  const section = new Element(), listeners = {}, replaced = [], stored = {};
  const get = (selector) => section.querySelector(selector), autoInput = get('#chartAuto');
  Object.assign(get('#tResult').style, { setProperty() {}, removeProperty() {} });
  const doc = globalThis.document = {
    hidden: false, activeElement: null, createElement: () => new Element(), querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (name, fn) => (listeners[name] ??= []).push(fn),
  };
  Element.prototype.getContext = () => ({ measureText: () => ({ width: 1 }) });
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
  globalThis.history = { replaceState: (...args) => replaced.push(args[2]) };
  globalThis.localStorage = { getItem: (k) => stored[k] ?? null, setItem(k, v) { stored[k] = String(v); } };
  const setTab = (hidden) => { doc.hidden = hidden; for (const fn of listeners.visibilitychange) fn(); };
  const { top100Mode: mode } = await import('./src/top100.js');

  const timers = new Map(); let timerId = 0;
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = (id) => timers.delete(id);
  const settle = () => new Promise((done) => setImmediate(done));
  const fire = async () => { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.fn(); await settle(); return timer.ms; };
  const songs = [1, 2, 3].map((o) => ({ id: 'song' + o, t: 'Song ' + o, by: 'Artist', o, s: 0, v: 7 }));
  // The dial: a spin lands when the test says so, or at once.
  const desk = {
    on: {}, index: 0, spins: 0, hold: false, engrave(band) { this.band = band; }, level() {}, flood() {}, focusHub() {}, brake() {},
    hub(label, press) { this.label = label; this.press = press; },
    spinTo(index) { this.spins++; this.index = index; this.on.tick(index, 0); if (!this.hold) return Promise.resolve(index); return new Promise((land) => { this.finish = () => land(index); }); },
    land() { this.finish?.(); }, cancel() {}, goTo(index) { this.index = index; }, follow(index) { this.index = index; },
  };
  const p = { plays: [], cues: [], stops: 0, pauses: 0, play(id, token) { this.plays.push({ id, token }); }, cue(id, token) { this.cues.push({ id, token }); }, stop() { this.stops++; }, pause() { this.pauses++; },
    showAutoPaused(resume) { this.resume = resume; }, clearAutoPaused() { this.resume = null; } };
  try {
    mode.mount(section, {
      config: { storage: 'test', chartMethod: 'Method.' },
      top: songs, updated: 'today', win: () => true, sound: { chime() {} }, desk: () => desk,
      createPlayer: (host, callbacks) => Object.assign(p, { callbacks }),
    });
    mode.resume(null);
    const press = async () => { desk.press(); await settle(); if (desk.label === 'Skip') { desk.press(); await settle(); } };
    const look = async () => { await settle(); if (desk.label === 'Skip') await fire(); }; // the moment a result stands before its video
    const end = () => p.callbacks.onEnd(p.plays.at(-1).token);
    assert.equal(p.plays.length, 0, 'opening the mode is silent');
    autoInput.checked = true; autoInput.listeners.change(); await look();
    assert.equal(p.plays.length, 1, 'keep playing starts with a first song');
    end();
    assert.equal(timers.size, 1);
    await press(); // a pick by hand takes the place of the one that was coming
    assert.equal(timers.size, 0);
    assert.equal(p.plays.length, 2);
    // A hidden tab: the next one waits, and comes once when the visitor returns.
    end();
    setTab(true);
    const spins = desk.spins;
    assert.equal(await fire(), 1200);
    assert.equal(desk.spins, spins, 'nothing is picked or played in a hidden tab');
    setTab(false); await look();
    assert.equal(desk.spins, spins + 1);
    setTab(true); setTab(false); await settle();
    assert.equal(desk.spins, spins + 1);
    for (let i = 0; i < 3; i++) {
      p.callbacks.onFail(p.plays.at(-1).token);
      assert.match(get('#topAnnounce').textContent, /^No\. \d, Song \d by Artist/);
      assert.doesNotMatch(get('#topAnnounce').textContent, /playing/i, 'a video that failed is not said to play');
      if (i < 2) { assert.equal(await fire(), 4000); await look(); }
    }
    assert.equal(typeof p.resume, 'function', 'three in a row that do not play: it stops');
    p.resume(); await look();
    assert.equal(p.resume, null);
    // Leaving the mode: nothing that was coming survives, the video is paused and kept, and it can still lead to the next one.
    end();
    assert.equal(timers.size, 1);
    const [count, stops, pauses] = [p.plays.length, p.stops, p.pauses];
    section.hidden = true; mode.stop();
    assert.equal(timers.size, 0);
    assert.equal(p.stops, stops, 'the video is kept');
    assert.ok(p.pauses > pauses);
    section.hidden = false; mode.resume(null); await settle();
    assert.equal(p.plays.length, count, 'and nothing starts on return');
    p.callbacks.onPlay(p.plays.at(-1).token); end();
    assert.equal(timers.size, 0, 'an attempt that led to an advance once does not do so again');
    await press();
    section.hidden = true; mode.stop(); section.hidden = false; mode.resume(null);
    p.callbacks.onPlay(p.plays.at(-1).token); end();
    assert.equal(timers.size, 1, 'a video resumed by the visitor still leads to the next one');
    await fire(); await look();
    // Leaving in the middle of a pick: it ends unseen, and its video waits without a sound.
    desk.hold = true; desk.press(); await settle();
    section.hidden = true; mode.stop(); await settle();
    assert.equal(p.cues.length, 1);
    section.hidden = false; mode.resume(null); desk.hold = false;
    assert.equal(desk.label, 'Pick another');
    // The result: a number nobody has counted (0 streams) is left out, Next walks the chart and comes round, the range is remembered.
    const strip = get('#tStats');
    assert.equal(strip.hidden, false); assert.deepEqual(strip.children.map((group) => group.children.map((node) => node.children[0])), [['Video views', '7']]);
    get('#chart').children[0].children[0]?.click();
    const walk = () => { get('#tNext').click(); return p.plays.at(-1).id; };
    while (walk() !== 'song3');
    const words = (node) => (typeof node === 'string' ? node : node.textContent || node.children.map(words).join(''));
    assert.equal(words(get('#tNext')), 'Next: Song 1');
    assert.equal(walk(), 'song1', 'round again');
    get('#r10').click();
    assert.equal(stored['test.range'], '10'); assert.equal(desk.band.count, 3);
    assert.equal(p.stops, 0, 'only a new song replaces the video');
    // "Surprise me" picks once and leaves the address.
    const before = desk.spins;
    mode.resume('surprise'); await settle();
    assert.equal(desk.spins, before + 1);
    assert.deepEqual(replaced, ['#top100']);
  } finally {
    globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear;
  }
});
