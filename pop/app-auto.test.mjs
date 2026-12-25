// Top 100 on its own: the mode is mounted with a stubbed ring, player and page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class Element {
  constructor() {
    this.children = []; this.listeners = {}; this.dataset = {}; this.hidden = false;
    this.classList = { add() {}, toggle() {} }; this.style = { setProperty() {} }; this.open = false;
  }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  click() { this.listeners.click?.({ target: this }); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute() {}
  querySelector(selector) { this.parts ??= {}; return this.parts[selector] ||= new Element(); }
  querySelectorAll() { return []; }
  closest(selector) { return selector === '[hidden]' && (this.hidden || this.hiddenParent) ? this : null; }
  scrollIntoView() {}
}

test('Top 100 Auto skips stale timers, resumes after three failures, waits for a hidden tab, and stops on mode exit', async () => {
  const section = new Element();
  const get = (selector) => section.querySelector(selector);
  const autoInput = get('#chartAuto'); autoInput.nextElementSibling = new Element();
  const listeners = {};
  const doc = globalThis.document = {
    hidden: false, createElement: () => new Element(), createDocumentFragment: () => new Element(), querySelector: () => null,
    addEventListener: (name, fn) => (listeners[name] ??= []).push(fn),
  };
  const setTab = (hidden) => { doc.hidden = hidden; for (const fn of listeners.visibilitychange) fn(); };
  globalThis.innerWidth = 1000; globalThis.innerHeight = 800;
  const replaced = [];
  globalThis.history = { replaceState: (...args) => replaced.push(args[2]) };
  const stored = {};
  globalThis.localStorage = { getItem: (k) => stored[k] ?? null, setItem(k, v) { stored[k] = String(v); } };
  globalThis.requestIdleCallback = (fn) => fn();
  globalThis.requestAnimationFrame = (fn) => { fn(); };
  let scrolls = 0;
  get('#tResult').scrollIntoView = () => { scrolls++; };
  get('#tPlayer').getBoundingClientRect = () => ({ top: 100, bottom: 400, height: 300 });
  const timers = new Map(); let timerId = 0;
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = (id) => timers.delete(id);
  const fire = () => { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.fn(); return timer.ms; };
  const songs = [1, 2, 3].map((o) => ({ id: 'song' + o, t: 'Song ' + o, by: 'Artist', o }));
  const h = globalThis.popHarness = {
    game: { top100: (s) => s, dealRing: (pool) => [pool[0]], songRarity: () => ({ id: 'gold', label: 'Gold' }), fmt: String, score: () => 1 },
    cards: { reveal: () => {}, reduced: { matches: false } },
    pull: { PullMachine: class {
      constructor(opts) { this.opts = opts; this.generation = 0; this.pulls = []; h.machine = this; }
      setPool(items) { this.pool = items; this.opts.onCancel(); }
      activate() { this.active = true; }
      deactivate() { this.active = false; this.generation++; this.opts.onCancel(); }
      cancel() { this.generation++; this.opts.onCancel(); }
      begin(options = {}) { this.generation++; this.pulls.push(options); this.opts.onPull(options); this.opts.say('Shuffling the deck…'); }
      pull(options = {}) { if (!this.active) return; this.begin(options); this.opts.onReveal(songs[0], options); }
    } },
  };
  const player = { plays: [], stops: 0, pauses: 0, play(id, token) { this.plays.push({ id, token }); }, stop() { this.stops++; }, pause() { this.pauses++; },
    showAutoPaused(resume) { this.resume = resume; }, clearAutoPaused() { this.resume = null; } };
  const stub = (key, names) => `data:text/javascript,${encodeURIComponent(names.map((name) => `export const ${name}=globalThis.popHarness.${key}.${name};`).join(''))}`;
  try {
    const url = new URL('./src/top100.js', import.meta.url);
    const stubs = { './game.js': ['game', Object.keys(h.game)], './cards.js': ['cards', Object.keys(h.cards)], '../../src/pull-machine.js': ['pull', ['PullMachine']] };
    const source = (await readFile(url, 'utf8')).replace(/from '(\.[^']+)'/g, (_, path) =>
      'from ' + JSON.stringify(stubs[path] ? stub(...stubs[path]) : new URL(path, url).href));
    const { top100Mode: mode } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
    mode.mount(section, {
      config: { label: 'Pop', storage: 'test', chartMethod: 'Method.', statStrip: () => [{ label: 'Views', value: '1' }, { label: 'Score', value: '' }] },
      data: { songs, updated: 'today' }, win: () => true, sound: {},
      songCard: () => { const el = new Element(); el.classList = { 1: 'gold', add() {}, toggle() {} }; return el; },
      createPlayer: (host, callbacks) => Object.assign(player, { callbacks }),
    });
    mode.resume(null);
    const p = player, m = h.machine;
    const end = () => p.callbacks.onEnd(p.plays.at(-1).token);
    assert.equal(p.plays.length, 0, 'opening the mode is silent');
    autoInput.checked = true; autoInput.listeners.change();
    assert.equal(p.plays.length, 1);
    assert.equal(scrolls, 0, 'Auto leaves the page alone while the player can be seen');
    end();
    assert.equal(timers.size, 1);
    m.pull(); // a manual pull invalidates the pending advance
    assert.equal(timers.size, 0);
    assert.equal(scrolls, 1, 'a manual pull goes to the result');
    // A hidden tab: the next pull waits, and comes once when the visitor returns.
    end();
    setTab(true);
    const pulls = m.pulls.length;
    assert.equal(fire(), 1200);
    assert.equal(m.pulls.length, pulls, 'nothing is pulled or played in a hidden tab');
    setTab(false);
    assert.equal(m.pulls.length, pulls + 1);
    assert.deepEqual(m.pulls.at(-1), { short: true });
    setTab(true); setTab(false);
    assert.equal(m.pulls.length, pulls + 1);
    assert.match(get('#topAnnounce').textContent, /^Now playing #1/);
    for (let i = 0; i < 3; i++) {
      p.callbacks.onFail(p.plays.at(-1).token);
      assert.equal(get('#topAnnounce').textContent, '#1: Song 1 by Artist.', 'a video that failed is not playing');
      if (i < 2) assert.equal(fire(), 4000);
    }
    assert.equal(autoInput.nextElementSibling.textContent, 'paused');
    assert.equal(typeof p.resume, 'function'); p.resume();
    assert.equal(autoInput.nextElementSibling.textContent, 'on');
    // Leaving the mode: no pending pull survives, the video is paused and kept, and it can still lead to the next one.
    end();
    assert.equal(timers.size, 1);
    const [count, stops, pauses] = [p.plays.length, p.stops, p.pauses];
    section.hidden = true; mode.stop();
    assert.equal(timers.size, 0);
    assert.equal(p.stops, stops, 'the video is kept');
    assert.ok(p.pauses > pauses);
    section.hidden = false; mode.resume(null);
    assert.equal(p.plays.length, count, 'and nothing starts on return');
    m.pull();
    section.hidden = true; mode.stop(); section.hidden = false; mode.resume(null);
    p.callbacks.onPlay(p.plays.at(-1).token); end();
    assert.equal(timers.size, 1, 'a video resumed by the visitor still leads to the next Auto pull');
    fire();
    // Leaving in the middle of a pull: the line above the ring does not stay on "Shuffling".
    m.begin(); mode.stop(); mode.resume(null);
    assert.match(get('#topAnnounce').textContent, /^Now playing #1/);
    // Result block: stats strip drops empty stats, Next walks the chart and wraps, Pull from is remembered.
    m.pull();
    const strip = get('#tStats');
    assert.equal(strip.hidden, false); assert.equal(strip.children.length, 1);
    assert.match(get('#tNext').textContent, /^Next: #2 Song 2$/);
    get('#tNext').click(); assert.equal(p.plays.at(-1).id, 'song2');
    get('#tNext').click(); assert.match(get('#tNext').textContent, /^Next: #1 Song 1$/);
    assert.equal(p.plays.at(-1).id, 'song3');
    get('#tNext').click(); assert.equal(p.plays.at(-1).id, 'song1'); // wraps
    get('#r10').click();
    assert.equal(stored['test.range'], '10'); assert.equal(m.pool.length, 3);
    assert.equal(p.stops, 0, 'only a new song replaces the video');
    // "Surprise me" pulls once and leaves the address.
    const before = m.pulls.length;
    mode.resume('surprise');
    assert.equal(m.pulls.length, before + 1);
    assert.deepEqual(replaced, ['#top100']);
  } finally {
    globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear;
  }
});
