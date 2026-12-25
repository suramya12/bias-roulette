import assert from 'node:assert/strict';
import { SIDES, SIZES, delay } from '../harness.mjs';

// YouTube's rules for the player, and a round that survives a mode switch.

/** Text, buttons, light or confetti in front of the player. */
const front = (host) => `(() => {
  const box = document.querySelector('${host}').getBoundingClientRect(), over = [];
  const hits = (r) => r.width > 0 && r.left < box.right - 1 && r.right > box.left + 1 && r.top < box.bottom - 1 && r.bottom > box.top + 1;
  for (const layer of document.querySelectorAll('#fx, .feedback')) {
    if (!layer.childElementCount || getComputedStyle(layer).display === 'none') continue;
    const hole = getComputedStyle(layer).clipPath.match(/Z ?M ?([\\d.-]+) ([\\d.-]+)/);
    const z = layer.currentCSSZoom || 1;
    if (!hole || Math.abs(hole[1] * z - box.left) > 5 || Math.abs(hole[2] * z - box.top) > 5) over.push([layer.id || layer.className, getComputedStyle(layer).clipPath, box.left, box.top].join(' '));
  }
  for (const node of document.querySelectorAll('.toast, .tap-to-play, .auto-paused, .pointer-glow')) if (hits(node.getBoundingClientRect())) over.push(node.className);
  // The card's own sparks, flare and stamp may pass the player, behind it.
  const slot = document.querySelector('${host}').closest('.player-slot'), card = slot.previousElementSibling;
  if (getComputedStyle(slot).zIndex !== '1' || getComputedStyle(card).isolation !== 'isolate') over.push('card effects');
  return over;
})()`;
const inFront = ({ evaluate }, host) => evaluate(front(host));

const measured = SIDES.flatMap((side) => SIZES.map((at) => ({
  name: `rules: ${side.id} ${at.join('x')}`,
  seconds: side === SIDES[0] ? 20 : 6,
  async run(page) {
    const { cdp, evaluate, until, navigate, click, text, size, motion, key, checkShown } = page;
    const deck = `#deck-${side.deck}`;
    const first = side === SIDES[0];
    const name = `${side.id} ${at.join('x')}`;
    await size(at);
    // Real spins, smooth scrolling and effects on one side; the others share its code and check the rules.
    await motion(first ? 'no-preference' : 'reduce');
    await navigate(`${side.id}/?rules=${at[0]}#roulette`);
    await until(`document.querySelector("${deck} .spin")`);
    const spin = await evaluate(`(() => { const r = document.querySelector('.spin').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()`);
    assert.ok(spin[0] > 0 && spin[1] <= spin[2], `${name}: SPIN is on the first screen`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${name}: no overflow`);
    await evaluate(`document.querySelector('${deck} .auto').focus()`);
    await key('Enter');
    await until('__yt.length === 1 && __yt[0].plays === 1', 30000);
    const inRoulette = await checkShown(`${name} Roulette`);
    assert.equal(await evaluate('document.activeElement.className'), 'result', `${name}: the keyboard is on the result, not on the page`);
    assert.match(await text(`${deck} .hint`), / by .+(wins and joins your collection|You already have this card)/, `${name}: the result is announced`);
    await evaluate('__emit("onStateChange", 1)');
    if (first && at[0] === 1440) {
      const { x, y } = await evaluate(`(() => { const r = document.querySelector('.result .player').getBoundingClientRect(); return { x: r.left - 12, y: r.top + 80 }; })()`);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 5, y });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await delay(120);
      // The sparks last 0.7 s, so click and look are one call.
      const [sparks, over] = await evaluate(`(async () => {
        document.querySelector('.result').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: ${x}, clientY: ${y} }));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return [document.querySelectorAll('.spark-note').length, ${front(`${deck} .player`)}];
      })()`);
      assert.ok(sparks > 0, 'sparks fly beside the player');
      assert.deepEqual(over, [], `${name}: no spark in front of the player`);
    }
    assert.deepEqual(await inFront(page, `${deck} .player`), [], `${name}: nothing in front of the Roulette player`);
    // Mode switch: the video is paused and still there.
    await click('#tab-top100');
    assert.deepEqual(await evaluate('[__yt[0].pauses, !!__yt[0].destroyed]'), [1, false], `${name}: leaving pauses and keeps the video`);
    await until('document.querySelector("#ring").childElementCount > 0');
    await click('#pull');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    const inTop100 = await checkShown(`${name} Top 100`);
    assert.deepEqual(await inFront(page, '#tPlayer'), [], `${name}: nothing in front of the Top 100 player`);
    await click('#tab-roulette');
    assert.deepEqual(await evaluate(`[__yt[0].plays, !!__yt[0].destroyed, document.querySelector('${deck} .result').hidden]`), [1, false, false], `${name}: back, with the same video, quiet`);
    assert.equal(await evaluate('__yt[1].pauses'), 1);
    assert.equal(await evaluate(`document.querySelectorAll('${deck} .player iframe').length`), 1, `${name}: one player after the switch`);
    return `when playback starts: Roulette ${inRoulette}; Top 100 ${inTop100}; nothing over it; 1 player after a mode switch`;
  },
})));

const half = {
  name: 'rules: half a round survives a mode switch',
  seconds: 20,
  async run({ evaluate, until, navigate, click, motion }) {
    const side = SIDES[0], deck = `#deck-${side.deck}`;
    // One round and one pull first: each mode has its video.
    await navigate('kpop/?half#roulette');
    await until(`document.querySelector('${deck} .spin')`);
    await click(`${deck} .auto`);
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await click('#tab-top100');
    await until('document.querySelector("#ring").childElementCount > 0');
    await click('#pull');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    await click('#tab-roulette');
    await motion('no-preference');
    // Halfway through a round: the finalists stay, and so does the one still on the wheel.
    await click(`${deck} .spin`);
    await until(`document.querySelector('${deck} .spin').textContent === 'SPIN'`);
    await click(`${deck} .spin`);
    await until(`document.querySelector('${deck} .spin').textContent === 'STOP'`);
    await click('#tab-top100');
    await click('#tab-roulette');
    await until(`document.querySelector('${deck} .tally').textContent === '1 / 3' && document.querySelector('${deck} .spin').textContent === 'SPIN'`);
    const drawn = await evaluate(`document.querySelector('${deck} .hand .name').textContent`);
    // The same during "Choose for me": it ends after the spin on the wheel and waits.
    // The page itself leaves when the second card is there: a click from here can come when the round is over.
    await evaluate(`window.__left = false; new MutationObserver((_, seen) => {
      if (document.querySelectorAll('${deck} .hand .card').length < 2) return;
      seen.disconnect(); document.querySelector('#tab-top100').click(); __left = true;
    }).observe(document.querySelector('${deck} .hand'), { childList: true, subtree: true }); 0`);
    await click(`${deck} .auto`);
    await until('__left');
    assert.equal(await evaluate('location.hash'), '#top100');
    await delay(1500);
    await click('#tab-roulette');
    const kept = await evaluate(`[...document.querySelectorAll('${deck} .hand .name')].map(n => n.textContent)`);
    assert.equal(kept[0], drawn, `${side.id}: the finalists are still there`);
    assert.ok(kept.length >= 2);
    assert.equal(await evaluate(`[document.querySelector('${deck} .spin').textContent, __yt.length].join()`), 'SPIN,2', `${side.id}: nothing went on behind the other mode`);
  },
};

export default [...measured, half];
