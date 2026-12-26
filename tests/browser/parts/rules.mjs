import assert from 'node:assert/strict';
import { SIDES, SIZES, delay } from '../harness.mjs';

// YouTube's rules for the player, and a round that survives a mode switch.

const label = 'document.querySelector("#hubLabel").textContent';
const PHONE = [320, 640]; // the smallest screen: the video is 320 wide, and the dial still keeps off it

const measured = SIDES.flatMap((side) => [...SIZES, PHONE].map((at) => ({
  name: `rules: ${side.id} ${at.join('x')}`,
  seconds: side === SIDES[0] ? 25 : 8,
  async run({ evaluate, until, navigate, click, text, size, motion, key, checkShown }) {
    const first = side === SIDES[0], name = `${side.id} ${at.join('x')}`;
    const front = (host) => evaluate(`__front(document.querySelector('${host}'))`);
    await size(at);
    // Real spins on one side; the others share its code and check the rules.
    await motion(first ? 'no-preference' : 'reduce');
    await navigate(`${side.id}/?rules=${at[0]}#roulette`);
    await until('document.querySelector(".hint")?.textContent');
    const spin = await evaluate(`(() => { const r = document.querySelector('#hubLabel').getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom, innerWidth, innerHeight]; })()`);
    assert.ok(spin[0] >= 0 && spin[1] <= spin[4] && spin[2] > 0 && spin[3] <= spin[5], `${name}: Spin is on the first screen`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight'), true, `${name}: no overflow`);
    await evaluate(`document.querySelector('#hub').focus()`);
    const from = Date.now();
    await key('Enter');
    await until('__yt.length === 1 && __yt[0].plays === 1', 30000);
    const took = Date.now() - from;
    const inSpin = await checkShown(`${name} Spin`);
    assert.equal(await evaluate('document.activeElement.id'), 'hub', `${name}: the keyboard is still on the main button`);
    assert.match(await text('#roulette .said'), / by .+New in your collection$/, `${name}: the result is announced`);
    await evaluate('__emit("onStateChange", 1)');
    assert.deepEqual(await front('#roulette .player'), [], `${name}: nothing in front of the Spin player`);
    // Mode switch: the video is paused and still there.
    await click('#tab-top100');
    assert.deepEqual(await evaluate('[__yt[0].pauses, !!__yt[0].destroyed]'), [1, false], `${name}: leaving pauses and keeps the video`);
    await until('document.querySelectorAll("#chart .row").length >= 90');
    await click('#hub');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    const inTop100 = await checkShown(`${name} Top 100`);
    await evaluate('__emit("onStateChange", 1)');
    await delay(500); // the dial has moved aside
    assert.deepEqual(await front('#tPlayer'), [], `${name}: nothing in front of the Top 100 player`);
    await click('#tab-roulette');
    assert.deepEqual(await evaluate(`[__yt[0].plays, !!__yt[0].destroyed, document.querySelector('#roulette .watch').hidden, ${label}]`), [1, false, false, 'Spin again'], `${name}: back, with the same video, quiet`);
    assert.equal(await evaluate('__yt[1].pauses'), 1);
    assert.equal(await evaluate(`document.querySelectorAll('#roulette .player iframe').length`), 1, `${name}: one player after the switch`);
    await delay(500);
    assert.deepEqual(await front('#roulette .player'), [], `${name}: nothing in front of it after the switch`);
    return `when playback starts: Spin ${inSpin}; Top 100 ${inTop100}; nothing over it${first ? `; ${(took / 1000).toFixed(1)} s from the press to the video` : ''}`;
  },
})));

const half = {
  name: 'rules: half a round survives a mode switch',
  seconds: 25,
  async run({ evaluate, until, navigate, click, motion, text }) {
    // Each mode has its video first.
    await evaluate('0');
    await navigate('kpop/?half#roulette');
    await until('document.querySelector(".hint")?.textContent');
    await evaluate('localStorage.setItem("bias-roulette.spin", "quick")');
    await navigate('kpop/?half2#roulette');
    await until('location.search === "?half2" && document.querySelector(".hint")?.textContent');
    await click('#hub');
    await until(`!document.querySelector('.aside').hidden && ${label} === 'Spin'`);
    await click('.rest');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    await click('#hub');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    await click('#tab-roulette');
    await motion('no-preference');
    // Halfway through a showdown: the finalists stay, and so does the one the dial was turning to.
    const drawn = `[...document.querySelectorAll('.finalists li:not(.empty) b')].map((n) => n.textContent)`;
    await click('#hub');
    await until(`${drawn}.length === 1 && ${label} === 'Spin'`);
    await click('#hub');
    await until(`${label} === 'Stop'`);
    await click('#tab-top100');
    await click('#tab-roulette');
    await until(`${drawn}.length === 2 && ${label} === 'Spin'`);
    const two = await evaluate(drawn);
    // The same during "Can’t choose": it ends after the spin it is in, and waits.
    await evaluate(`window.__left = false; new MutationObserver((_, seen) => {
      if (${drawn}.length < 3) return;
      seen.disconnect(); document.querySelector('#tab-top100').click(); __left = true;
    }).observe(document.querySelector('.finalists'), { childList: true, subtree: true }); 0`);
    await click('.rest');
    await until('__left');
    assert.equal(await evaluate('location.hash'), '#top100');
    await delay(1500);
    await click('#tab-roulette');
    await until(`${label} === 'Spin'`);
    assert.deepEqual((await evaluate(drawn)).slice(0, 2), two, 'the finalists are still there');
    assert.equal(await evaluate('__yt.length'), 2, 'nothing went on behind the other mode');
    // A single spin that is left in the middle: its video is there on return, and has not started.
    await click('.restart');
    await click('#settingsOpen'); await click('#settings [value=one]'); await click('#settings [data-close]');
    await click('#hub');
    await until(`${label} === 'Stop'`);
    await click('#tab-top100');
    await until('__yt.length === 3');
    await delay(300);
    await click('#tab-roulette');
    assert.deepEqual(await evaluate(`[__yt[2].plays, document.querySelector('#roulette .watch').hidden]`), [0, false], 'the round ended unseen and its video waits');
    assert.ok((await text('#roulette .watch h2')).length > 0);
  },
};

export default [...measured, half];
