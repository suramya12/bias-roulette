import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// The smallest phone on its side, and an artist with more songs than a poster has room for.

export default [{
  name: 'small: the header stands clear of the dial at 568x320',
  seconds: 15,
  async run({ evaluate, until, navigate, size }) {
    await size([568, 320]);
    for (const side of SIDES) for (const mode of ['roulette', 'cup', 'top100', 'collection']) {
      await navigate(`${side.id}/?${mode}#${mode}`);
      await until('document.querySelector("#hub") && !document.querySelector(".loading")?.checkVisibility()');
      // Every word of the header has the ground behind it, down to the lowest letter, and the bar ends where the mode begins.
      const [ground, bar, words, mode0] = await evaluate(`(() => {
        const top = document.querySelector('.top'), box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
        const range = document.createRange(), text = (n) => { range.selectNodeContents(n); return box(range); };
        return [getComputedStyle(top).backgroundColor === getComputedStyle(document.body).backgroundColor, box(top), [...top.querySelectorAll('button')].filter((n) => n.checkVisibility()).map(text), box(document.querySelector('.mode:not([hidden])'))];
      })()`);
      const where = `${side.id} ${mode}`;
      assert.ok(ground, `${where}: the header has the colour of the page behind it`);
      assert.deepEqual([bar[0], bar[2]], [0, 568], `${where}: from edge to edge`);
      assert.ok(words.length >= 6 && words.every(([left, top, right, bottom]) => left >= 0 && top >= bar[1] && right <= bar[2] && bottom <= bar[3]), `${where}: ${JSON.stringify(words)} in ${bar}`);
      assert.ok(mode0[1] >= bar[3], `${where}: nothing of the mode is under it`);
    }
  },
}, {
  name: 'small: a poster with more songs than fit says that it goes on, and shows the song at the pointer',
  seconds: 8,
  async run({ evaluate, until, navigate }) {
    await navigate('kpop/#roulette');
    await until('document.querySelector(".hint")?.textContent');
    const seen = await evaluate(`(async () => {
      const { createPicture } = await import('/pop/src/picture.js'), picture = createPicture(), host = document.createElement('div');
      host.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 150px; height: 190px; display: flex; z-index: 9';
      picture.node.style.cssText = 'width: 150px; height: 190px; display: flex; flex-direction: column';
      host.append(picture.node);
      document.body.append(host);
      const answer = {};
      for (const count of [7, 60]) {
        picture.show({ name: 'Somebody' }, null, Array.from({ length: count }, (_, i) => ({ t: 'Song number ' + (i + 1) })));
        const list = picture.node.querySelector('.poster'), box = picture.node.querySelector('.picture-box').getBoundingClientRect();
        const out = [];
        for (const i of [0, count >> 1, count - 1]) { picture.light(i); const r = list.children[i].getBoundingClientRect(); if (r.top < box.top || r.bottom > box.bottom) out.push(i); }
        picture.light(-1);
        answer[count] = { more: list.classList.contains('more'), fades: getComputedStyle(list).maskImage !== 'none', out, back: list.scrollTop };
      }
      return answer;
    })()`);
    assert.deepEqual(seen, { 7: { more: false, fades: false, out: [], back: 0 }, 60: { more: true, fades: true, out: [], back: 0 } });
  },
}];
