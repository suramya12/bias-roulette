import assert from 'node:assert/strict';
import { SIZES, delay } from '../harness.mjs';

// What the hand and the keyboard meet: every control answers where it is seen, the keyboard is never lost,
// nothing travels for a visitor who asked for less motion, and the song that plays is the one the dial shows.

const label = 'document.querySelector("#hubLabel").textContent';
const pointer = 'document.querySelector("#tuner").getAttribute("aria-valuetext")';
const focus = 'document.activeElement.id || document.activeElement.tagName';

/** Turn the dial to a name, one key press at a time. */
const turnTo = async ({ evaluate }, name) => assert.equal(await evaluate(`(() => {
  const tuner = document.querySelector('#tuner');
  for (let i = 0; i < +tuner.getAttribute('aria-valuemax') && ${pointer} !== ${JSON.stringify(name)}; i++) tuner.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  return ${pointer};
})()`), name);
const open = async ({ navigate, until }, address) => {
  await navigate(address);
  await until(`location.href.endsWith(${JSON.stringify(address)}) && document.querySelector('.name')?.textContent`);
};

const targets = [...SIZES, [320, 640], [768, 1024]].map((at) => ({
  name: `hands: every control answers ${at.join('x')}`,
  seconds: 12,
  async run(page) {
    const { evaluate, until, click, size } = page, name = at.join('x');
    const check = async (screen) => { await delay(60); assert.deepEqual(await evaluate('__targets()'), [], `${name}, ${screen}`); };
    await size(at);
    await open(page, `kpop/?hands=${at[0]}#roulette`);
    await check('at rest');
    // A short name is the largest one, and its text box is higher than its letters.
    for (const artist of ['V', 'LOONA Odd Eye Circle', 'Kazuha']) {
      await turnTo(page, artist);
      await check(`turned to ${artist}`);
    }
    await click('.take');
    await until(`${label} === 'Skip'`);
    assert.equal((await evaluate('document.querySelector(".name").textContent')).trim(), 'Kazuha', `${name}: a press in the middle of "Choose Kazuha" chooses`);
    await until('__yt.length === 1');
    await check('a video');
    for (const sheet of ['music', 'settings']) {
      await click(`#${sheet}Open`);
      await check(sheet);
      await click(`#${sheet} [data-close]`);
    }
    await evaluate('localStorage.setItem("bias-roulette.spin", "full")');
    await open(page, `kpop/?long=${at[0]}#roulette`);
    await click('#hub');
    await until(`!document.querySelector('.aside').hidden && ${label} === 'Spin'`);
    await check('a showdown');
    for (const [mode, there] of [['top100', '#chart li'], ['cup', '.cup-play'], ['collection', '#colMissing']]) {
      await click(`#tab-${mode}`);
      await until(`document.querySelector('#${mode} ${there}')`);
      await check(mode);
    }
  },
}));

export default [...targets, {
  name: 'hands: no title and no credit is cut',
  seconds: 20,
  async run(page) {
    const { evaluate, until, size, navigate } = page;
    const cut = (selector) => evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter((node) => node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent)`);
    for (const at of [[320, 640], [390, 844], [844, 390]]) {
      await size(at);
      for (const side of ['kpop', 'pop', 'anime', 'bollywood']) {
        await navigate(`${side}/?cut=${at[0]}#top100`);
        await until(`location.search === '?cut=${at[0]}' && location.pathname === '/${side}/' && document.querySelectorAll('#chart .row').length >= 90`);
        await evaluate('document.querySelectorAll("#chart li").forEach((row) => { row.style.contentVisibility = "visible"; }); 0');
        assert.deepEqual(await cut('#chart .row-text > *'), [], `${side} at ${at.join('x')}: every title and every name in the chart`);
      }
      await open(page, `kpop/?credit=${at[0]}#roulette`);
      await turnTo(page, 'Kazuha');
      await page.click('.take');
      await until(`${label} === 'Skip' && document.querySelector('figcaption')?.checkVisibility()`);
      assert.deepEqual(await cut('figcaption, figcaption *:not(a)'), [], `at ${at.join('x')}: the credit of the photo`);
    }
  },
}, {
  name: 'hands: the keyboard goes on when its control goes away',
  seconds: 20,
  async run(page) {
    const { evaluate, until, key, size, click } = page;
    for (const [at, press] of [[[390, 844], 'Enter'], [[1440, 900], ' ']]) {
      await size(at);
      await open(page, `kpop/?keys=${at[0]}#roulette`);
      await evaluate('document.querySelector("#tuner").focus()');
      await key('ArrowRight');
      assert.equal(await evaluate(focus), 'tuner', 'turned by hand, the dial keeps the keyboard');
      const from = await evaluate('__yt.length');
      await key(press);
      await until(`${label} !== 'Spin'`);
      assert.equal(await evaluate(focus), 'hub', `${at.join('x')}: a press on the slider begins a round, and the keyboard is on the hub`);
      await until(`__yt.length === ${from + 1} && ${label} === 'Spin again'`);
      assert.equal(await evaluate(focus), 'hub', `${at.join('x')}: and still there with the video`);
    }
    // Back in the browser: to a mode without a hub.
    await click('#tab-collection');
    await evaluate('location.hash = "#roulette"');
    await until(`${label} === 'Spin again'`);
    await evaluate('document.querySelector("#hub").focus()');
    await evaluate('history.back()');
    await until('!document.querySelector("#collection").hidden');
    assert.equal(await evaluate(focus), 'tab-collection');
  },
}, {
  name: 'hands: nothing travels with reduced motion',
  seconds: 10,
  async run(page) {
    const { evaluate, until, click } = page; // reduced motion is what a page starts with
    await open(page, 'kpop/?still#roulette');
    // Each name the dial takes, and each picture in which its ticks stand elsewhere, while a round runs.
    await evaluate(`window.__passed = []; new MutationObserver((all) => all.forEach(() => __passed.push(${pointer})))
      .observe(document.querySelector('#tuner'), { attributes: true, attributeFilter: ['aria-valuenow'] }); 0`);
    const seen = async (mode, end, most) => {
      await evaluate('__passed.length = 0');
      await click('#hub');
      await until(end);
      const passed = await evaluate('__passed');
      assert.ok(passed.length >= 1 && passed.length <= most, `${mode}: the result stands there at once, no name passes on the way: ${passed.length} ${passed.slice(0, 12).join(', ')}`);
    };
    await seen('Spin', '__yt.length === 1', 8); // the artist, their songs, the song, the artist again, each said twice at most
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    await seen('Top 100', '__yt.length === 2', 4);
    await click('#tab-cup');
    await until('document.querySelector(".cup-play")');
    await seen('Cup', `document.querySelector('.cup .won')`, 4);
    // Pressed the moment the next two are there: the dial is not a second tap on a sleeve, so its answer counts at once.
    await until(`!document.querySelector('.cup .won')`);
    await evaluate(`new Promise((done) => {
      const hub = document.querySelector('#hub'), cup = document.querySelector('.cup');
      let shown = !cup.querySelector('.won'), matches = 0;
      new MutationObserver((_, watcher) => {
        const won = !!cup.querySelector('.won');
        if (won) shown = false;
        else if (!shown) { shown = true; if (++matches === 3) { watcher.disconnect(); done(); } else queueMicrotask(() => hub.click()); }
      }).observe(cup, { subtree: true, attributes: true, attributeFilter: ['class'] });
      hub.click();
    })`);
  },
}, {
  name: 'hands: the song that plays is the one at the pointer',
  seconds: 30,
  async run(page) {
    const { evaluate, until, click, motion } = page;
    // Written down whenever a result begins to stand: what the pointer is on, and the large name.
    const watch = () => evaluate(`window.__stood = []; new MutationObserver(() => { if (${label} === 'Skip') __stood.push([${pointer}, document.querySelector('.name').textContent]); })
      .observe(document.querySelector('#hubLabel'), { childList: true, characterData: true, subtree: true }); 0`);
    const played = (side) => evaluate(`(async () => (await (await fetch('/${side}/data/data.json')).json()).songs.find((s) => s.id === __yt.at(-1).videoId).t)()`);
    for (const [side, artist, photo] of [['pop', 'Feid', true], ['anime', 'League of Legends', false]]) {
      await motion('reduce');
      await open(page, `${side}/?song#roulette`);
      await turnTo(page, artist);
      await watch();
      for (let round = 1; round <= 6; round++) {
        if (round === 6) await motion('no-preference'); // once with the whole way
        await click(round === 1 ? '.take' : '.another');
        await until(`__yt.length === ${round} && ${label} === 'Spin again'`);
        const song = await played(side), [at, large] = (await evaluate('__stood')).at(-1), same = (text) => text.replace(/[\s()]/g, '');
        assert.equal(at, song, `${side}: the pointer stands on the song that plays`);
        if (photo) assert.equal(same(large), same(song), `${side}: and it is written large`);
      }
    }
    await motion('reduce');
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    for (let round = 1; round <= 3; round++) {
      const from = await evaluate('__yt.length');
      await click('#hub');
      await until(`__yt.length === ${from + 1}`);
      const song = await played('anime'), [at] = (await evaluate('__stood')).at(-1);
      assert.ok(at.includes(`, ${song} by `), `Top 100: ${at} is what plays, ${song}`);
    }
  },
}];
