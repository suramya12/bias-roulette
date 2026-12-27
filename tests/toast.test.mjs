import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// A window of 844 x 390 with the toast stack of src/look.css: 240 x 36 messages in one of five places.
const SPOTS = { bottom: [302, 336], dial: [302, 290], top: [302, 72], right: [588, 336], left: [16, 336] };
let players, frames, timers, now, host;
class Node {
  remove() { host.children = host.children.filter((node) => node !== this); }
  getBoundingClientRect() {
    const [left, top] = SPOTS[host.dataset.at], y = top + host.children.indexOf(this) * 44;
    return { left, top: y, right: left + 240, bottom: y + 36 };
  }
}
const rect = ([left, top, right, bottom]) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
globalThis.innerWidth = 844; globalThis.innerHeight = 390;
globalThis.document = {
  getElementById: (id) => (id === 'toastStack' ? host : null),
  createElement: () => new Node(),
  querySelectorAll: (s) => (s.split(', ').includes('.player') ? players.map((box) => ({ getBoundingClientRect: () => rect(box) })) : []),
};
globalThis.requestAnimationFrame = (fn) => { frames.push(fn); };
globalThis.performance = { now: () => now };
const { showToast } = await import('../src/toast.js');
const realTimeout = globalThis.setTimeout;
const texts = () => host.children.map((node) => node.textContent);
/** Run what is due, `ms` later. */
function later(ms) {
  now += ms;
  const due = [...frames, ...timers];
  frames = []; timers = [];
  for (const fn of due) fn();
}
beforeEach(() => {
  players = []; frames = []; timers = []; now = 0;
  host = { dataset: {}, children: [], append(node) { this.children.push(node); } };
  globalThis.setTimeout = (fn) => { timers.push(fn); };
});
test.afterEach(() => { players = []; for (let i = 0; i < 6; i++) later(4000); globalThis.setTimeout = realTimeout; });

test('a message is at the bottom, goes after its time, and the next one starts there again', () => {
  showToast('one');
  assert.deepEqual([texts(), host.dataset.at], [['one'], 'bottom']);
  later(3100); assert.deepEqual(texts(), ['one']);
  later(200); assert.deepEqual(texts(), []);
  assert.equal(frames.length + timers.length, 0, 'nothing keeps running');
  players = [[0, 300, 844, 390]];
  showToast('two'); assert.equal(host.dataset.at, 'top');
  players = []; later(3300);
  showToast('three'); assert.equal(host.dataset.at, 'bottom');
});

test('it goes above the word on the hub', () => {
  players = [[360, 330, 480, 380]]; // whatever is taken: here the word
  showToast('one');
  assert.deepEqual([texts(), host.dataset.at], [['one'], 'dial']);
});

test('it moves out of the way of a player that scrolls under it', () => {
  showToast('one');
  players = [[34, 78, 571, 380]]; later(16);
  assert.deepEqual([texts(), host.dataset.at], [['one'], 'right'], 'the reported case: a player that reaches both middle places');
  players = [[273, 78, 810, 380]]; later(16);
  assert.equal(host.dataset.at, 'left');
  players = [[0, 300, 844, 390]]; later(16);
  assert.equal(host.dataset.at, 'top');
});

test('without a free place it waits, and then has its whole time', () => {
  players = [[0, 60, 844, 380]];
  showToast('one'); showToast('two');
  assert.deepEqual(texts(), []);
  for (let i = 0; i < 40; i++) later(250);
  assert.deepEqual(texts(), []);
  players = []; later(250);
  assert.deepEqual(texts(), ['one', 'two']);
  later(3100); assert.deepEqual(texts(), ['one', 'two']);
  later(200); assert.deepEqual(texts(), []);
});

test('a message a player pushed away comes back only when it was hardly seen', () => {
  showToast('one');
  later(500); players = [[0, 60, 844, 380]]; later(16);
  assert.deepEqual(texts(), []);
  players = []; later(250); assert.deepEqual(texts(), ['one']);
  later(2500); players = [[0, 60, 844, 380]]; later(16);
  players = []; later(250); later(250);
  assert.deepEqual(texts(), []);
});

test('two at once where there is room for one: they come one after the other', () => {
  players = [[0, 116, 844, 390]]; // free: the first line at the top, 72 to 108, and nothing for a second one
  showToast('one'); showToast('two');
  later(16);
  assert.deepEqual([texts(), host.dataset.at], [['one'], 'top']);
  for (let i = 0; i < 12; i++) { later(250); assert.deepEqual([texts(), host.dataset.at], [['one'], 'top'], 'it stands still meanwhile'); }
  later(250); later(16);
  assert.deepEqual([texts(), host.dataset.at], [['two'], 'top']);
  later(3300);
  assert.deepEqual([texts(), frames.length + timers.length], [[], 0]);
});
