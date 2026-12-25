import assert from 'node:assert/strict';

/** What is left of the spin, in ms, once the next click has reached the page. The wheel's own clock says it, however late we ask. */
const LEFT = `new Promise((done) => document.addEventListener('click', () => {
  const [{ effect, currentTime }] = document.querySelector('.wheel-canvas').getAnimations();
  done(effect.getComputedTiming().endTime - currentTime);
}, { once: true }))`;
const brakes = async ({ evaluate }, press) => {
  await evaluate(`window.__left = ${LEFT}; 0`);
  await press();
  const left = await evaluate('__left');
  assert.ok(left > 0 && left <= 1100, `a press during the spin shortens it to about a second, got ${left}`);
};

export default [{
  name: 'wheel: real motion',
  seconds: 15,
  async run(page) {
    const { cdp, evaluate, until, later, navigate, click, motion } = page;
    await navigate('kpop/#surprise');
    await until('__yt.length === 1 && location.hash === "#top100"');
    await navigate('pop/#roulette');
    await until('document.querySelector(".spin")');
    assert.equal(await evaluate('document.querySelector("#ring").childElementCount'), 0);
    await motion('no-preference');
    await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 185, y: 275});
    await until('document.querySelector(".wheel-peek:not([hidden])")?.textContent.length > 0');
    assert.equal(await evaluate(`(() => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 18, clientY: 200 }));
      return !!document.querySelector('.sound-wave'); // it lasts half a second
    })()`), true);
    await click('.spin');
    await until('document.querySelector(".spin").textContent === "STOP"');
    assert.deepEqual(await later(3100, '[document.querySelector(".wheel-wrap").classList.contains("rolling"), document.querySelectorAll(".hand .card").length]'), [true, 0]);
    await until('document.querySelector(".tally").textContent === "1 / 3"');
    await until('document.querySelector(".spin").textContent === "SPIN"');
    assert.equal(await evaluate('document.querySelector(".readout").textContent === document.querySelector(".hand .name").textContent'), true);
    assert.equal(await evaluate('document.querySelectorAll(".sound-wave, .spark-note").length'), 0);
    await click('.spin');
    await until('document.querySelector(".spin").textContent === "STOP"');
    await brakes(page, () => click('.spin'));
    await until('document.querySelector(".tally").textContent === "2 / 3"');
    assert.equal(await evaluate('document.querySelectorAll(".hand .card").length'), 2);
  },
}, {
  name: 'wheel: face, round length, genre menu',
  seconds: 10,
  async run(page) {
    const { evaluate, until, later, navigate, click, text, motion, size, mouse, doubleClick } = page;
    // The wheel face: a double click starts one spin and does not stop it.
    await size([1440, 900]);
    await motion('no-preference');
    await navigate('pop/?face#roulette');
    await until('document.querySelector("#deck-all .spin")');
    const face = await evaluate(`(() => { const r = document.querySelector('.wheel-canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * .8 }; })()`);
    // Also when the page is still busy with the first click while the second waits: what counts is when it was pressed.
    await evaluate(`document.addEventListener('click', () => { for (const end = performance.now() + 700; performance.now() < end;); }, { once: true })`);
    await doubleClick(face);
    assert.equal(await later(1800, 'document.querySelector(".spin").textContent'), 'STOP', 'a double click on the wheel does not brake it');
    await brakes(page, () => mouse(face));
    await until('document.querySelector(".tally").textContent === "1 / 3" && document.querySelector(".spin").textContent === "SPIN"');
    assert.match(await evaluate('document.querySelector(".wheel-canvas").getAttribute("aria-label")'), /^Wheel with 24 of \d+ artists$/);
    // Round length: Full waits for the next draw when one is on the table.
    await click('[data-round=full]');
    assert.equal(await text('.tally'), '1 / 3');
    assert.match(await text('.hint'), /Full round: 5 finalists, first to 3 hits\. It starts with the next draw\./);
    await navigate('pop/?round#roulette');
    await until('document.querySelector(".tally")?.textContent === "0 / 5"');
    await click('[data-round=quick]');
    assert.equal(await text('.tally'), '0 / 3', 'before the first draw it counts at once');
    // The genre you are on closes the menu and stays in the mode.
    await click('#tab-top100');
    await click('#genreSummary');
    await click('.genre-menu [aria-current]');
    assert.deepEqual(await evaluate('[document.querySelector("#genre").open, location.hash, document.querySelector("#top100").hidden]'), [false, '#top100', false]);
  },
}, {
  name: 'collection: cards from another tab are kept',
  seconds: 5,
  async run({ evaluate, until, navigate, click }) {
    // Cards from another tab or a restored backup are kept when this page wins one.
    await navigate('kpop/?tabs#top100');
    await until('document.querySelectorAll("#chart li").length >= 90');
    await evaluate('localStorage.setItem("kpop.collection.v1", JSON.stringify({ a: ["IU"], s: ["AAAAAAAAAAA"] }))');
    await click('#pull');
    await until('__yt.length === 1');
    const both = await evaluate('JSON.parse(localStorage.getItem("kpop.collection.v1"))');
    assert.ok(both.a.includes('IU') && both.s.includes('AAAAAAAAAAA') && both.s.includes(await evaluate('__yt[0].videoId')), 'cards stored since the page loaded are kept: ' + JSON.stringify(both));
    assert.equal(await evaluate('(p => p.owned.kpop === +document.querySelector("#binderCount").textContent && p.ids.kpop.includes("AAAAAAAAAAA"))(JSON.parse(localStorage.getItem("bias-roulette.passport.v1")))'), true, 'the Passport counts them');
  },
}];
