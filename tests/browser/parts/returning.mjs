import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SIDES, delay } from '../harness.mjs';

// A visitor of 1.2.0 returns, and uses only the keyboard.

const keys = JSON.parse(await readFile(new URL('../../fixtures/storage-1.2.0.json', import.meta.url), 'utf8'));

export default SIDES.map((side) => ({
  name: `returning: ${side.id}`,
  seconds: 25,
  async run({ evaluate, until, navigate, click, text, key, focusRing, checkShown }) {
    await navigate('?restore');
    await until('location.search === "?restore" && document.readyState === "complete"');
    await evaluate(`localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(keys)})) localStorage.setItem(k, v)`);
    const deck = `#deck-${side.deck}`;
    await navigate(`${side.id}/#roulette`);
    await until(`document.querySelector("${deck} .spin")`);
    const saved = JSON.parse(keys[`${side.storage}.collection.v1`]);
    assert.equal(await text('#binderCount'), String(saved.a.length + saved.s.length), `${side.id}: same card count`);
    assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.collection.v1'))`), saved, `${side.id}: same cards`);
    assert.equal(await text(`${deck} .tally`), '0 / 5', `${side.id}: keeps Full rounds`);
    assert.equal(await evaluate('document.querySelector("#sound").dataset.on'), String(keys[`${side.storage}.sound`] !== 'off'), `${side.id}: sound setting`);
    // A collected song opens with the keyboard, plays, and Escape goes back to it.
    await evaluate('document.querySelector("#openBinder").focus()');
    await key('Enter');
    assert.equal(await evaluate('[...document.querySelectorAll("#binderGrid > .face-down")].every(card => card.getAttribute("aria-hidden") === "true")'), true, `${side.id}: backs are not read out`);
    await evaluate('document.querySelector("[data-bt=s]").focus()'); await key(' ');
    await evaluate('document.querySelector("#binderOwned").focus()'); await key(' ');
    assert.equal(await evaluate('document.querySelectorAll("#binderGrid .card-open").length'), saved.s.length, `${side.id}: every song is there`);
    await key('Tab');
    const opened = await evaluate('document.activeElement.dataset.open');
    const ring = await focusRing();
    assert.ok(ring > 400, `${side.id}: the focus on a collected card can be seen, ${ring} pixels change`);
    await key('Enter');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.equal(await evaluate('__yt[0].videoId'), opened, `${side.id}: the card plays its song`);
    await checkShown(`${side.id} Collection`);
    await key('Escape');
    assert.deepEqual(await evaluate('[document.querySelector("#binder").open, document.activeElement.dataset.open, !!__yt[0].destroyed]'), [true, opened, true], `${side.id}: Escape goes back to the card`);
    await evaluate('document.querySelector("[data-bt=a]").focus()'); await key(' ');
    await click('#binderGrid .card-open');
    assert.match(await text('#binderNote'), /songs? collected|No songs by/);
    await key('Escape'); await key('Escape');
    assert.equal(await evaluate('document.querySelector("#binder").open'), false);
    // A whole round with Space and Enter only.
    await evaluate(`document.querySelector('${deck} .spin').focus()`);
    for (let n = 0; n < 60 && await text(`${deck} .spin`) !== 'AGAIN'; n++) {
      await key(n % 2 ? 'Enter' : ' ');
      await until(`document.querySelector('${deck} .spin').getAttribute('aria-disabled') !== 'true' && ['SPIN', 'AGAIN'].includes(document.querySelector('${deck} .spin').textContent)`);
      await delay(260);
      assert.equal(await evaluate('document.activeElement.className'), 'spin', `${side.id}: the keyboard stays on Spin`);
    }
    await until('__yt.length === 2 && __yt[1].plays === 1');
    assert.ok(await evaluate('+document.querySelector("#binderCount").textContent') >= saved.a.length + saved.s.length);
    await click('#tab-top100');
    assert.equal(await evaluate(`document.querySelector('.range [aria-pressed=true]').id`), 'r' + (keys[`${side.storage}.range`] ?? 100), `${side.id}: chart range`);
    // Top 100 Auto is switched off by this script's own page setup, so it is not compared here.
  },
}));
