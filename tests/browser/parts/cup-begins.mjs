import assert from 'node:assert/strict';
import { codeOf, encodeCup } from '../../../pop/src/cup/link.js';
import { createCup } from '../../../pop/src/cup/rules.js';
import { delay } from '../harness.mjs';

// How a cup begins: a link that does not work says so, also to somebody who was never here.

const json = JSON.stringify, hub = 'document.querySelector("#hubLabel")?.textContent';
const pair = 'document.querySelector(".cup-stage")?.checkVisibility() && document.querySelectorAll(".cup-pair .cup-sleeve strong").length === 2';
const saved = () => `(JSON.parse(localStorage.getItem('kpop.cup'))?.cups ?? []).map(({ picks, dial = '' }) => [picks, dial])`;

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
}];
