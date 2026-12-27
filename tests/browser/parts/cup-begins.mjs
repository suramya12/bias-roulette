import assert from 'node:assert/strict';
import { codeOf, encodeCup } from '../../../pop/src/cup/link.js';
import { choose, createCup, isDone } from '../../../pop/src/cup/rules.js';
import { delay } from '../harness.mjs';

// How a cup begins: a link that does not work says so, also to somebody who was never here, and the press that begins a cup
// chooses nothing in it.

const json = JSON.stringify, hub = 'document.querySelector("#hubLabel")?.textContent';
const pair = 'document.querySelector(".cup-stage")?.checkVisibility() && document.querySelectorAll(".cup-pair .cup-sleeve strong").length === 2';
const saved = () => `(JSON.parse(localStorage.getItem('kpop.cup'))?.cups ?? []).map(({ picks, dial = '' }) => [picks, dial])`;
/** Two presses so many ms apart, both timed by the page. A press is what a mouse or a finger makes of it. */
const twice = (gap) => `new Promise((done) => { const press = () => document.querySelector('#hub').click(); press(); setTimeout(() => { press(); done(0); }, ${gap}); })`;

export default [{
  name: 'cup: a link that does not work says so on a first visit, and there is a cup behind it',
  seconds: 8,
  async run({ evaluate, until, navigate, click }) {
    const opening = 'document.querySelector(".cup-opening")', cases = [['1.16.abc', /is damaged/], ['1.s.abc', /is cut off/], ['9.99', /newer version/], [encodeCup('song', createCup(Array.from({ length: 8 }, (_, i) => `AAAA${i}`))), /None of these/]];
    const wheels = [null, { v: 1, names: ['IU', 'Jennie', 'Lisa', 'Jungkook'], on: 'mine', left: false }];
    for (const wheel of wheels) for (const [link, words] of cases) {
      await navigate('');
      await evaluate(`localStorage.clear(); ${wheel ? `localStorage.setItem('kpop.wheel.v1', ${json(json(wheel))});` : ''} 0`);
      await navigate(`kpop/#cup=${link}`);
      await until(`${pair} || ${opening}?.checkVisibility() && ${hub} !== 'Loading'`);
      assert.match(await evaluate(`${opening}.checkVisibility() ? ${opening}.innerText.replace(/\\s+/g, ' ') : 'a cup, and not a word about the link'`), words, link);
      assert.deepEqual(await evaluate(`[${hub}, location.hash]`), ['New cup', '#cup'], link);
      await delay(500); // two presses that close together are one double press
      await click('#hub');
      await until(pair);
      assert.deepEqual(await evaluate(saved()), [['', '']], `${link}: one cup, from the beginning`);
    }
  },
}, {
  name: 'cup: a double press on "New cup" or "Start" begins the cup and chooses nothing',
  seconds: 25,
  async run({ evaluate, until, navigate, motion, click }) {
    const { songs } = await fetchJson(evaluate, until, navigate), codes = songs.filter((song) => song.o <= 8).map((song) => codeOf(song.id));
    let done = createCup(codes);
    while (!isDone(done)) done = choose(done, 0);
    for (const calm of ['reduce', 'no-preference']) for (const gap of [60, 250, 420]) for (const what of ['New cup', 'Start']) {
      const name = `${what}, ${gap} ms, motion: ${calm}`;
      await motion(calm);
      await navigate('');
      await evaluate(`localStorage.clear(); 0`);
      await navigate(`kpop/#cup=${encodeCup('song', done)}`);
      await until(`${hub} === 'Start'`);
      if (what === 'New cup') { // the end of a cup: their result is one
        await evaluate(`[...document.querySelectorAll('.cup-opening button')].find((one) => one.textContent === 'Just show their result').click()`);
        await until(`${hub} === 'New cup'`);
      }
      await delay(500);
      await evaluate(twice(gap));
      await until(`${pair} && ${hub} === 'Can’t choose'`);
      await delay(400);
      assert.equal(await evaluate(hub), 'Can’t choose', `${name}: the dial is at rest`);
      assert.deepEqual((await evaluate(saved()))[0], ['', ''], name);
    }
    // And after that moment the dial does decide.
    await delay(200);
    await click('#hub');
    await until(`${saved()}[0][1] === '1'`);
  },
}, {
  name: 'hub: a double press that leads to another page does not press the hub of that page',
  seconds: 8,
  async run({ evaluate, until, navigate }) {
    // Nothing is won yet: the hub of the Collection is the way to Spin.
    await navigate('');
    await evaluate('localStorage.clear(); 0');
    await navigate('kpop/#collection');
    await until(`${hub} === 'Spin'`);
    await delay(500);
    await evaluate(twice(250));
    await until('location.hash === "#roulette"');
    await delay(700);
    assert.deepEqual(await evaluate(`[${hub}, __yt.length]`), ['Spin', 0]);
  },
}];

async function fetchJson(evaluate, until, navigate) {
  await navigate('');
  await until('location.pathname === "/"');
  return { songs: await evaluate(`fetch('kpop/data/data.json').then((r) => r.json()).then(({ songs }) => songs.filter((song) => song.o <= 100).map(({ id, o }) => ({ id, o })))`) };
}
