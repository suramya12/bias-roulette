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
    await navigate(`${side.id}/#roulette`);
    await until('document.querySelector(".hint")?.textContent');
    const saved = JSON.parse(keys[`${side.storage}.collection.v1`]);
    assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.collection.v1'))`), saved, `${side.id}: same cards`);
    // One spin is the round for everybody now. What an earlier version stored stays as it is.
    assert.equal(await evaluate('document.querySelector("#settings [name=round]:checked").value'), 'one');
    assert.equal(await evaluate('localStorage.getItem("bias-roulette.round")'), keys['bias-roulette.round'] ?? null);
    assert.equal(await evaluate('document.querySelector("#settings [name=sound]").checked'), keys[`${side.storage}.sound`] !== 'off', `${side.id}: sound setting`);
    const keep = JSON.parse(keys[`${side.storage}.autoplay`] ?? '{}');
    assert.deepEqual(await evaluate('["keep", "same"].map((n) => document.querySelector(`#settings [name=${n}]`).checked)'), [!!keep.on, !!keep.same], `${side.id}: keep playing`);
    // The Collection has every card. A collected song opens with the keyboard, plays, and Escape goes back to it.
    await evaluate('document.querySelector("#tab-collection").focus()');
    await key('Enter');
    await until('document.querySelector("#colCount")?.textContent && document.querySelector("#colWon .card-open")');
    assert.equal(await text('#colCount'), String(saved.a.length), `${side.id}: same number of ${side.noun}s`);
    assert.equal(await evaluate('document.querySelectorAll("#colWon .card-open").length'), saved.a.length);
    await evaluate('document.querySelector("[data-show=s]").focus()'); await key(' ');
    await until(`document.querySelectorAll("#colWon .card-open").length === ${saved.s.length}`, 8000).catch(() => {}); // the songs may still have to come
    assert.equal(await text('#colCount'), String(saved.s.length), `${side.id}: same number of songs`);
    assert.equal(await evaluate('document.querySelectorAll("#colWon .card-open").length'), saved.s.length, `${side.id}: every song is there`);
    await key('Tab'); await key('Tab'); await key('Tab'); // past Sets and the search
    const opened = await evaluate('document.activeElement.dataset.open');
    const ring = await focusRing();
    assert.ok(ring > 400, `${side.id}: the focus on a collected card can be seen, ${ring} pixels change`);
    await key('Enter');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.equal(await evaluate('__yt[0].videoId'), opened, `${side.id}: the card plays its song`);
    await checkShown(`${side.id} Collection`);
    await key('Escape');
    await until('document.querySelector("#colItem").hidden && document.activeElement.dataset.open'); // the focus follows the card
    assert.deepEqual(await evaluate('[document.querySelector("#colItem").hidden, document.activeElement.dataset.open, !!__yt[0].destroyed]'), [true, opened, true], `${side.id}: Escape goes back to the card`);
    await evaluate('document.querySelector("[data-show=a]").focus()'); await key(' ');
    await click('#colWon .card-open');
    await until('!document.querySelector("#colItem").hidden');
    assert.match(await text('#colItem .by'), /^(\d+ of \d+ songs?|None of (their|its) \d+ songs? yet)$/);
    await key('Escape');
    await until('document.querySelector("#colItem").hidden');
    // A whole showdown with Space and Enter only: choose it in Settings, then the hub until the video is there.
    // The address changes a moment after the press, and closes an open sheet: nobody opens Settings within that moment.
    await evaluate('document.querySelector("#tab-roulette").focus()'); await key('Enter');
    await until('!document.querySelector("#roulette").hidden');
    await evaluate('document.querySelector("#settingsOpen").focus()'); await key('Enter');
    await until('document.querySelector("#settings").open');
    await evaluate('document.querySelector("#settings [value=quick]").focus()'); await key(' ');
    assert.equal(await evaluate('localStorage.getItem("bias-roulette.spin")'), 'quick');
    await key('Escape');
    assert.equal(await evaluate('document.activeElement.id'), 'settingsOpen', `${side.id}: the keyboard is back on Settings`);
    await evaluate(`document.querySelector('#hub').focus()`);
    for (let n = 0; n < 60 && await evaluate('__yt.length') < 2; n++) {
      // "Skip" is there for a moment at the end of a turn, and the press would come when the video is already there.
      if (await text('#hubLabel') !== 'Skip') await key(n % 2 ? 'Enter' : ' ');
      await delay(500); // two presses that close together are one double press
      assert.equal(await evaluate('document.activeElement.id'), 'hub', `${side.id}: the keyboard stays on the main button`);
    }
    await until('__yt.length === 2 && __yt[1].plays === 1');
    const now = await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.collection.v1'))`);
    assert.ok(saved.a.every((x) => now.a.includes(x)) && saved.s.every((x) => now.s.includes(x)), `${side.id}: nothing was lost`);
    await click('#tab-top100');
    assert.equal(await evaluate(`document.querySelector('#top100 .range [aria-pressed=true]').id`), 'r' + (keys[`${side.storage}.range`] ?? 100), `${side.id}: chart range`);
    // Keep playing in Top 100 is switched off by this script's own page setup, so it is not compared here.
  },
}));
