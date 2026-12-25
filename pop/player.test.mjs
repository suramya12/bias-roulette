import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayer, createTabGate } from './src/player.js';

class Element {
  constructor() { this.children = []; this.style = {}; this.listeners = {}; this.box = [0, 100, 400, 325]; }
  append(...items) { for (const item of items) { this.children.push(item); if (typeof item === 'object') item.parent = this; } }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((item) => item !== this); }
  after(item) { this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, item); item.parent = this.parent; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  dispatchEvent(event) { announced.push(event.detail.id); }
  setAttribute(name, value) { this[name] = value; }
  querySelector() { return null; }
  closest(selector) { return selector === '[hidden]' && this.hidden ? this : selector === 'dialog' ? this.dialog ?? null : null; }
  contains(node) { return node === this || node.dialog === this; }
  getBoundingClientRect() { const [left, top, right, bottom] = this.box; return { left, top, right, bottom, width: right - left, height: bottom - top }; }
}
let videos, announced, docListeners, mutated, dialogs, menus, intersect, header;
beforeEach(() => {
  videos = []; announced = []; docListeners ??= {}; dialogs = []; menus = []; header = null;
  globalThis.document = {
    hidden: false, body: {}, activeElement: null, createElement: () => new Element(), querySelector: (s) => (s === '.top' ? header : null),
    querySelectorAll: (s) => (s.startsWith('dialog') ? dialogs : menus),
    addEventListener: (name, fn) => (docListeners[name] ??= []).push(fn),
  };
  // The page is watched once per page load, so the callback is kept between tests.
  globalThis.MutationObserver = class { constructor(fn) { mutated = fn; } observe() {} };
  globalThis.IntersectionObserver = class { constructor(fn) { intersect = (ratio) => fn([{ intersectionRatio: ratio }]); } observe() {} disconnect() {} };
  globalThis.window = { YT: { Player: class {
    constructor(mount, { videoId, events }) { Object.assign(this, { videoId, events, plays: 0, pauses: 0 }); videos.push(this); }
    playVideo() { this.plays++; }
    pauseVideo() { this.pauses++; }
    destroy() { this.destroyed = true; }
    emit(name, data) { this.events[name]({ target: this, data }); }
  } } };
});
const tab = (hidden) => { document.hidden = hidden; for (const fn of docListeners.visibilitychange) fn(); };
function setup(callbacks) {
  const host = new Element(), parent = new Element();
  parent.append(host);
  return { host, parent, player: createPlayer(host, callbacks) };
}
async function playing(options) {
  const s = setup(options);
  await s.player.play('AAAAAAAAAAA', 1);
  const video = videos.at(-1);
  video.emit('onReady'); intersect(1); video.emit('onStateChange', 1);
  return { ...s, video };
}

test('player handles blocked playback, duplicate errors, and stale attempt callbacks', async () => {
  const calls = [];
  const { host, parent, player } = setup({
    onEnd: (t) => calls.push(['end', t]), onFail: (t) => calls.push(['fail', t]),
    onPlay: (t) => calls.push(['play', t]), onBlocked: (t) => calls.push(['blocked', t]),
  });
  await player.play('AAAAAAAAAAA', 1);
  const first = videos[0];
  first.emit('onAutoplayBlocked');
  const tap = parent.children[1];
  assert.equal(tap.textContent, 'Tap to play');
  assert.equal(host.children.includes(tap), false, 'the button is under the player, not in it');
  tap.listeners.click();
  assert.equal(first.plays, 1);
  first.emit('onStateChange', 1);
  assert.equal(parent.children.length, 1, 'the button goes when the video plays');
  first.emit('onError', 101); first.emit('onError', 101);
  await player.play('BBBBBBBBBBB', 2);
  first.emit('onReady'); first.emit('onStateChange', 0);
  first.emit('onAutoplayBlocked'); first.emit('onError', 101);
  videos[1].emit('onStateChange', 1);
  player.stop(); videos[1].emit('onStateChange', 0);
  assert.deepEqual(calls, [['blocked', 1], ['play', 1], ['fail', 1], ['play', 2]]);
  assert.deepEqual(announced, ['AAAAAAAAAAA', 'BBBBBBBBBBB']);
  let resumed = false;
  player.showAutoPaused(() => { resumed = true; });
  const message = parent.children.at(-1);
  assert.equal(message.role, 'status');
  assert.equal(message.children[1].textContent, 'Resume');
  message.children[1].listeners.click(); assert.equal(resumed, true);
});

/** What the browser says about the network, and the event when that changes. */
function connection(t) {
  const own = Object.getOwnPropertyDescriptor(navigator, 'onLine'), listen = globalThis.addEventListener, waiting = [];
  let onLine = false;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => onLine });
  globalThis.addEventListener = (name, fn) => { if (name === 'online') waiting.push(fn); };
  t.after(() => {
    if (own) Object.defineProperty(navigator, 'onLine', own); else delete navigator.onLine;
    globalThis.addEventListener = listen;
  });
  return { back() { onLine = true; for (const fn of waiting.splice(0)) fn(); } };
}

test('without a connection the player says so, offers no way to YouTube, and shows the video when there is one again', async (t) => {
  const network = connection(t), failed = [];
  const { host, player } = setup({ onFail: (token, { code }) => failed.push([token, code]) });
  await player.play('AAAAAAAAAAA', 1);
  assert.equal(videos.length, 0, 'no frame that would stay empty');
  assert.deepEqual(host.children[0].children.map((node) => node.textContent), ['No connection. Videos need one.']);
  assert.deepEqual(failed, [[1, 'offline']]);
  network.back();
  await new Promise(setImmediate);
  assert.deepEqual(videos.map((video) => video.videoId), ['AAAAAAAAAAA']);
  videos[0].emit('onReady'); intersect(1);
  assert.equal(videos[0].plays, 0, 'the visitor starts it');
});

test('the connection comes back after the visitor went on: the old video does not', async (t) => {
  const network = connection(t);
  const { player } = setup();
  await player.play('AAAAAAAAAAA', 1);
  player.stop();
  network.back();
  await new Promise(setImmediate);
  assert.equal(videos.length, 0);
});

test('playback waits until more than half of the player is visible', async () => {
  const { player } = setup();
  await player.play('AAAAAAAAAAA');
  videos[0].emit('onReady');
  assert.equal(videos[0].plays, 0);
  intersect(0.5);
  assert.equal(videos[0].plays, 0, 'exactly half is not enough');
  intersect(0.62);
  assert.equal(videos[0].plays, 1);
  intersect(0.1); intersect(1);
  assert.equal(videos[0].plays, 1, 'scrolling away and back does not start it again');
});

test('no video starts in a hidden tab; it starts when the tab returns', async () => {
  const { player } = setup();
  tab(true);
  await player.play('AAAAAAAAAAA');
  videos[0].emit('onReady'); intersect(1);
  assert.equal(videos[0].plays, 0);
  tab(false);
  assert.equal(videos[0].plays, 1);
});

test('leaving a mode pauses and keeps the video', async () => {
  const { host, player, video } = await playing();
  host.hidden = true;
  player.pause();
  assert.equal(video.pauses, 1);
  assert.equal(video.destroyed, undefined);
  host.hidden = false; intersect(1); tab(false);
  assert.equal(video.plays, 1, 'it does not start again by itself');
});

test('a video still loading when the mode is left stays quiet', async () => {
  const { host, player } = setup();
  await player.play('AAAAAAAAAAA');
  host.hidden = true;
  player.pause();
  videos[0].emit('onReady'); host.hidden = false; intersect(1);
  assert.equal(videos[0].plays, 0);
  host.hidden = true;
  videos[0].emit('onStateChange', 1);
  assert.equal(videos[0].pauses, 1, 'a late start behind another mode is paused');
});

test('a dialog or menu over the player pauses it, and closing goes on', async () => {
  const { host, video } = await playing();
  const dialog = new Element();
  dialogs = [dialog]; mutated();
  assert.equal(video.pauses, 1);
  dialogs = []; mutated();
  assert.equal(video.plays, 2);
  video.emit('onStateChange', 1);

  const menu = new Element();
  menu.box = [500, 100, 700, 200]; menus = [menu]; mutated();
  assert.equal(video.pauses, 1, 'a menu beside the player changes nothing');
  menu.box = [300, 200, 500, 400]; mutated();
  assert.equal(video.pauses, 2);
  menus = [];
  video.emit('onStateChange', 2); mutated();
  assert.equal(video.plays, 3);

  host.dialog = dialog; dialogs = [dialog]; mutated();
  assert.equal(video.pauses, 2, 'a player inside the dialog is not covered by it');
});

test('the page header makes room while a video passes its place, and only then', async () => {
  const classes = new Set();
  header = new Element();
  header.box = [0, 0, 400, 70];
  header.classList = { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) };
  const scroll = (host, top) => { host.box = [0, top, 400, top + 225]; for (const fn of docListeners.scroll) fn(); return classes.has('yield'); };
  const { host, player, video } = await playing();
  assert.equal(scroll(host, 100), false, 'below the header');
  assert.equal(scroll(host, 69), true, 'one pixel under it');
  assert.equal(scroll(host, -200), true);
  assert.equal(scroll(host, -225), false, 'the video is gone: the header is back');
  assert.equal(video.pauses, 0, 'and the video plays on');
  scroll(host, 0);
  player.stop();
  assert.equal(classes.has('yield'), false, 'no video, no reason to move');

  const inDialog = await playing();
  inDialog.host.dialog = new Element();
  assert.equal(scroll(inDialog.host, 20), false, 'a dialog is in front of the page header');

  // A new video scrolls in from above: it has its place to itself when it starts.
  const next = setup();
  await next.player.play('BBBBBBBBBBB');
  videos.at(-1).playVideo = () => { next.free = classes.has('yield'); };
  next.host.box = [0, -20, 400, 205];
  videos.at(-1).emit('onReady'); intersect(0.61);
  assert.equal(next.free, true);
});

test('a video paused by the visitor stays paused when a dialog closes', async () => {
  const { video } = await playing();
  video.emit('onStateChange', 2);
  dialogs = [new Element()]; mutated(); dialogs = []; mutated();
  assert.equal(video.plays, 1);
});

test('only one player plays', async () => {
  const first = await playing();
  await playing();
  assert.equal(first.video.pauses, 1);
  dialogs = [new Element()]; mutated(); dialogs = []; mutated();
  assert.equal(first.video.plays, 1, 'the first one does not come back');
});

test('the tab gate runs the newest call when the tab returns, once', () => {
  const calls = [], gate = createTabGate();
  gate.run(() => calls.push('now'));
  tab(true);
  gate.run(() => calls.push('old')); gate.run(() => calls.push('new'));
  assert.deepEqual(calls, ['now']);
  tab(false); tab(false);
  assert.deepEqual(calls, ['now', 'new']);
  tab(true); gate.run(() => calls.push('cancelled')); gate.cancel(); tab(false);
  assert.deepEqual(calls, ['now', 'new']);
});
