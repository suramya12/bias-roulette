import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayer } from '../pop/src/player.js';
import { loadApi } from '../src/youtube-api.js';

// What the player does when YouTube does not answer or the id is wrong. The rest is in pop/player.test.mjs.
class Element {
  constructor() { this.children = []; this.style = {}; }
  append(...items) { for (const item of items) { this.children.push(item); item.parent = this; } }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((item) => item !== this); }
  setAttribute(name, value) { this[name] = value; }
  dispatchEvent() {}
  closest() { return null; }
}
let instances, timers, serial, YT;
beforeEach(() => {
  instances = []; timers = new Map(); serial = 0;
  globalThis.setTimeout = (fn, ms) => { timers.set(++serial, { fn, ms }); return serial; };
  globalThis.clearTimeout = (id) => timers.delete(id);
  globalThis.document = { head: new Element(), createElement: () => new Element(), addEventListener() {}, querySelector: () => null };
  globalThis.MutationObserver = class { observe() {} };
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
  YT = { Player: class { constructor() { instances.push(this); } destroy() {} } };
  globalThis.window = {};
});

test('two players share one request for the YouTube API; after 8 seconds they show their links, and a retry asks again', async () => {
  const hosts = [new Element(), new Element()], failures = [];
  const [one, two] = hosts.map((host) => createPlayer(host, { onFail: (token, error) => failures.push([token, error.code]) }));
  const first = loadApi();
  assert.equal(loadApi(), first);
  const results = [one.play('first-video', 1), two.play('second-vide', 2)];
  const [timeout] = timers.values();
  assert.equal(timeout.ms, 8000);
  assert.equal(document.head.children.length, 1);
  timeout.fn();
  await assert.rejects(first, /timed out/);
  await Promise.all(results);
  assert.equal(timers.size, 0);
  assert.equal(document.head.children.length, 0);
  assert.deepEqual(hosts.map((host) => host.children[0].children[1].href),
    ['https://www.youtube.com/watch?v=first-video', 'https://www.youtube.com/watch?v=second-vide']);
  assert.deepEqual(failures, [[1, 'api'], [2, 'api']]);

  const retry = two.play('second-vide', 3);
  assert.equal(document.head.children.length, 1);
  window.YT = YT;
  window.onYouTubeIframeAPIReady();
  await retry;
  assert.equal(instances.length, 1);
  assert.equal(timers.size, 0);
});

test('an invalid video id fails without an embed or a link', async () => {
  window.YT = YT;
  const host = new Element(), failures = [];
  await createPlayer(host, { onFail: (token, error) => failures.push([token, error.code]) }).play('bad-id', 3);
  assert.match(host.children[0].children[0].textContent, /link looks broken/);
  assert.equal(host.children[0].children.length, 1);
  assert.deepEqual(failures, [[3, 2]]);
  assert.equal(instances.length, 0);
});
