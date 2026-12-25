import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// One shared flow, run against every side: the engine and the features are identical, only the look differs.

const menu = (mode, current) => SIDES.map(({ id, label }) => `${label}|${id === current ? '#' : `../${id}/#${mode}`}|${id === current}`);

export default SIDES.map((side) => ({
  name: `flow: ${side.id}`,
  seconds: 10,
  async run({ evaluate, until, navigate, click, text, consoleErrors }) {
    const deck = `#deck-${side.deck}`;
    await navigate(`${side.id}/#roulette`);
    await until(`document.querySelector("${deck} .spin")`);
    assert.equal(await text('h1'), `${side.label} Roulette`, `${side.id}: Roulette heading`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".genre-menu a")].map(a => a.textContent + "|" + a.getAttribute("href") + "|" + a.hasAttribute("aria-current"))'),
      menu('roulette', side.id), `${side.id}: genre menu links all four sides`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".top [role=tab]")].map(tab => tab.textContent)'), ['Roulette', 'Top 100', 'Bias Cup']);
    assert.equal(await evaluate('document.querySelector("#openBinder").getAttribute("aria-label")'), 'Collection 0 cards');
    assert.equal(await evaluate('document.querySelector("#dailyDropBtn, #unseenBtn, #quickBtn, [data-deck]") === null && !/Today.s drop|Unseen pull|Just play one|Duplicate/.test(document.body.innerText)'), true, `${side.id}: no removed features`);
    // Roulette: Choose for me runs the whole round and ends with the MV playing. A few rounds on Anime, so single-song shows are met too.
    for (let round = 1; round <= (side.id === 'anime' ? 5 : 1); round++) {
      if (round > 1) await click(`${deck} .spin`); // AGAIN
      await click(`${deck} .auto`);
      await until(`__yt.length === ${round} && __yt[${round - 1}].plays > 0`);
      await evaluate('__emit("onStateChange", 1)');
      assert.equal(await evaluate(`document.querySelector("${deck} .result").hidden`), false, `${side.id}: result shown`);
      assert.match(await text(`${deck} .now`), /Now playing:/);
      assert.equal(await evaluate(`document.querySelector("${deck} .big-slot .card") !== null && document.querySelector("${deck} .player-slot").hidden`), false);
    }
    const rounds = await evaluate('__yt.length');
    await click('#openBinder');
    assert.equal(await evaluate('document.querySelector("#binder").open && document.querySelector("#binderGrid").childElementCount > 0'), true, `${side.id}: collection opens`);
    await click('[data-bt="s"]');
    assert.equal(await evaluate("document.querySelector('#binderGrid').childElementCount"), 60);
    await click('#moreCards');
    assert.equal(await evaluate("document.querySelector('#binderGrid').childElementCount"), 120);
    await click('#closeBinder');
    // Top 100: Pull reaches the card, the player, the stats strip and the three result buttons.
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
    assert.equal(await text('h1'), `${side.label} Top 100`, `${side.id}: Top 100 heading`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".genre-menu a")].map(a => a.getAttribute("href"))'),
      menu('top100', side.id).map((entry) => entry.split('|')[1]), `${side.id}: menu keeps the mode`);
    assert.equal(await evaluate('document.querySelector("#chartBox").open'), false, `${side.id}: chart starts collapsed`);
    assert.equal(await text('#chartName'), `The all-time ${side.label} Top 100`);
    assert.equal(await evaluate('[...document.querySelectorAll(".range button")].map(b => b.textContent).join()'), 'Top 10,Top 50,Top 100');
    await click('#r10');
    assert.equal(await evaluate(`localStorage.getItem("${side.storage}.range") + document.querySelector("#r10").getAttribute("aria-pressed")`), '10true');
    await click('#pull');
    await until(`__yt.length === ${rounds + 1} && __yt[${rounds}].plays > 0`);
    await evaluate('__emit("onStateChange", 1)');
    assert.equal(await evaluate('document.querySelector("#tResult").hidden'), false);
    assert.equal(await evaluate('document.querySelector("#tCard .card") !== null && document.querySelector("#tPlayer").childElementCount > 0'), true, `${side.id}: card and player`);
    assert.equal(await evaluate('+document.querySelector("#tCard .stamp").textContent.match(/#(\\d+)/)[1] <= 10'), true, `${side.id}: Top 10 pull stays in the top 10`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#tStats dt")].map(dt => dt.textContent)'), side.stats, `${side.id}: stats strip`);
    assert.equal(await evaluate('document.querySelectorAll("#chart li.playing").length'), 1, `${side.id}: playing row highlighted`);
    assert.match(await text('#topAnnounce'), /^Now playing #\d+: /);
    assert.deepEqual(await evaluate('["#tAgain", "#tNext", "#tJump"].map(s => document.querySelector(s).textContent.replace(/#\\d+ .*/, "#"))'), ['Pull again', 'Next: #', 'Full chart']);
    await click('#tNext');
    await until(`__yt.length === ${rounds + 2}`);
    assert.equal(await evaluate('document.querySelectorAll("#chart li.playing").length'), 1);
    await click('#tAgain');
    await until(`__yt.length === ${rounds + 3}`);
    await click('#tJump');
    assert.equal(await evaluate('document.querySelector("#chartBox").open'), true);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${side.id}: no phone overflow`);
    await click('#r100');
    assert.deepEqual(await evaluate('__csp'), [], `${side.id}: CSP violations`);
    assert.deepEqual(consoleErrors, [], `${side.id}: console errors`);
  },
}));
