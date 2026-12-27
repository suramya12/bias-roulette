import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// Whoever goes through a page with the Tab key sees the page where it was. A box that cuts off what is too large for it
// can still be scrolled by the browser, to bring the focus into sight, and nobody gets it back: it has no scroll bar.

/** Every box that is scrolled in a direction in which a visitor cannot scroll it back. */
const LOST = `[...document.querySelectorAll('*')].flatMap((node) => {
  if (!node.scrollTop && !node.scrollLeft) return [];
  const { overflowX, overflowY } = getComputedStyle(node), name = node.id || node.className || node.tagName;
  // What <html> says is said of the window, and a window can be scrolled unless it is hidden.
  return [...(node.scrollTop && overflowY === 'hidden' ? [name + ' down by ' + Math.round(node.scrollTop)] : []), ...(node.scrollLeft && overflowX === 'hidden' ? [name + ' sideways by ' + Math.round(node.scrollLeft)] : [])];
})`;
/** Once through everything that can have the focus, there and back. -> how many there were */
async function through({ evaluate, key, cdp }, what) {
  const at = 'document.activeElement === document.body ? null : [...document.querySelectorAll("*")].indexOf(document.activeElement)', seen = new Set();
  const back = async () => { for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 }); };
  for (const [step, most] of [[() => key('Tab'), 60], [back, 12]]) for (let i = 0; i < most; i++) {
    await step();
    const now = await evaluate(at);
    assert.deepEqual(await evaluate(LOST), [], `${what}: at ${await evaluate('document.activeElement.textContent.trim().slice(0, 40)')}`);
    if (step !== back && (now === null || seen.has(now))) break;
    seen.add(now);
  }
  return seen.size;
}

export default [{
  name: 'keys: the home page stays where it is',
  seconds: 12,
  async run(page) {
    const { evaluate, until, navigate, key, size } = page;
    const words = '["h1", "#help", "#surprise", ".band-text"].map((one) => { const { x, y } = document.querySelector(one).getBoundingClientRect(); return [Math.round(x), Math.round(y)]; })';
    for (const at of [[320, 568], [320, 640], [360, 740], [390, 844], [430, 932], [768, 1024], [640, 400], [844, 390], [1440, 900]]) {
      const name = at.join(' x ');
      await size(at);
      await navigate(`?keys=${name.replaceAll(' ', '')}`);
      await until(`location.search === '?keys=${name.replaceAll(' ', '')}' && [...document.querySelectorAll('.band small')].filter((node) => node.textContent).length === 4 && document.documentElement.matches('.up, .side')`);
      await evaluate('document.fonts.ready.then(() => true)');
      const before = await evaluate(words);
      assert.ok(await through(page, name) >= 7, `${name}: the four names and what is above them`);
      if (await evaluate('document.documentElement.classList.contains("scrolls")')) continue; // too low for four rings: the page itself is scrolled
      assert.deepEqual(await evaluate(words), before, `${name}: everything is where it was`);
    }
    // In by the keyboard, and back: the page is as it was left.
    await size([390, 844]);
    await navigate('?keys=back');
    await until(`location.search === '?keys=back' && document.documentElement.matches('.up')`);
    await evaluate('document.querySelector(".band[data-side=bollywood]").focus({ focusVisible: true })');
    await key('Enter');
    await until('location.pathname === "/bollywood/" && document.querySelector(".name")?.textContent');
    await evaluate('history.back()');
    await until('location.pathname === "/" && document.querySelector(".band small")?.textContent');
    assert.deepEqual(await evaluate(LOST), [], 'after Back');
  },
}, {
  name: 'keys: no screen of a side is moved by the focus',
  seconds: 25,
  async run(page) {
    const { until, navigate, size, click } = page;
    for (const at of [[390, 844], [844, 390], [1024, 768]]) for (const { id } of SIDES.slice(0, 2)) for (const [hash, there] of [
      ['roulette', '.name'], ['cup', '.cup-pair .cup-sleeve strong'], ['top100', '#chart .row'], ['collection', '#colCount'],
    ]) {
      await size(at);
      await navigate('');
      await navigate(`${id}/#${hash}`);
      await until(`document.querySelector(${JSON.stringify(there)})?.textContent`);
      await through(page, `${id}, ${hash}, ${at.join(' x ')}`);
      if (hash !== 'roulette') continue;
      await click('#hub');
      await until('__yt.length === 1 && document.querySelector("#hubLabel").textContent === "Spin again"');
      await through(page, `${id}, a video, ${at.join(' x ')}`);
    }
  },
}];
