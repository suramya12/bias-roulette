import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { KEEP, readCups } from '../../../pop/src/cup/store.js';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { dayOf } from '../../../src/daily.js';
import { cupsOf } from '../choices.mjs';

// "Restore from a file" in Settings: what it says is what happened.

const { songs, artists } = JSON.parse(await readFile(new URL('../../../pop/data/data.json', import.meta.url), 'utf8'));
/** n finished cups of other songs than those of another part of the list. */
const list = (from, n) => cupsOf(songs.slice(from, from + 97), n);

export default [{
  name: 'backup: a file with more cups than there is room for says so, and the newest of both stay', seconds: 6,
  async run(page) {
    const { evaluate, until, size, click } = page, said = 'document.querySelector("#settings .said").textContent';
    const restore = async (cups, mark) => {
      const file = JSON.stringify({ app: 'bias-roulette', format: 1, keys: { 'encore.cup': JSON.parse(cups) } });
      await click('#settingsOpen');
      await evaluate(`{ const input = document.querySelector('#settings input[type=file]'), given = new DataTransfer(); given.items.add(new File([${JSON.stringify(file)}], 'backup.json', { type: 'application/json' })); input.files = given.files; input.dispatchEvent(new Event('change')); }`);
      await until(`${said} !== ''`);
      // Read and measured at once: the page loads again after a few seconds, and a slow computer is no faster than that.
      const [text, whole] = await evaluate(`((node) => { const r = node.getBoundingClientRect(); return [node.textContent, r.width > 0 && r.right <= innerWidth]; })(document.querySelector('#settings .said'))`);
      assert.ok(whole, `${mark}: the sentence is whole in the window`);
      await evaluate('window.before = true; 0');
      await page.shot(`backup-${mark}`);
      return text;
    };
    const ready = 'document.querySelector("#tab-collection")?.disabled === false';
    await size([320, 640]);
    await page.navigate('pop/#collection');
    await until(ready);
    const here = list(0, KEEP), there = list(97, KEEP);
    assert.equal(new Set([...readCups(here), ...readCups(there)].map(({ cup }) => cup.entrants.join())).size, 2 * KEEP);
    await evaluate(`localStorage.setItem('encore.cup', ${JSON.stringify(here)}); 0`);
    assert.equal(await restore(there, 'too-many'), `There was no new card in this file. Only ${KEEP} cups are kept for each kind of music: the newest from here and from the file stayed, ${KEEP} older ones were left out.`);
    const kept = readCups(await evaluate('localStorage.getItem("encore.cup")')).map(({ cup }) => cup.entrants.join());
    for (const all of [here, there]) assert.equal(readCups(all).slice(0, KEEP / 2).filter(({ cup }) => kept.includes(cup.entrants.join())).length, KEEP / 2);
    await until(`!window.before && ${ready}`); // the page loads again, after the sentence could be read
    await evaluate('localStorage.clear()');
    assert.equal(await restore(there, 'all'), 'Restored. There was no new card in this file.');
  },
}, {
  name: 'backup: cups, ranking, cards, the wheel and the cup of the day move to another browser', seconds: 12,
  async run(page) {
    const { evaluate, until, click } = page, day = dayOf(), won = collectible({ songs, artists }, DECKS.pop.pool), deck = won.songs, marked = won.artists.slice(0, 3).map((a) => a.name), some = [...deck.slice(0, 12), ...deck.slice(-12)];
    const saved = 'Object.fromEntries(["encore.cup", "encore.collection.v1", "encore.wheel.v1", "bias-roulette.daily.v1"].map((key) => [key, JSON.parse(localStorage.getItem(key))]))';
    const rows = '[...document.querySelectorAll("#colRanking li")].map((row) => row.textContent)', list = async () => { await until(`${rows}.length > 4`); return evaluate(rows); };
    const values = { 'encore.cup': cupsOf(some, 4), 'encore.collection.v1': JSON.stringify({ a: [], s: [deck[0].id, deck.at(-1).id] }), 'bias-roulette.daily.v1': JSON.stringify({ v: 1, done: [day], cups: {} }),
      'encore.wheel.v1': JSON.stringify({ v: 1, names: marked, on: 'mine', left: false }) };
    await page.navigate('pop/?from#collection');
    await until('document.querySelector("#tab-collection")?.disabled === false');
    await evaluate(`for (const [key, value] of Object.entries(${JSON.stringify(values)})) localStorage.setItem(key, value); 0`);
    await page.navigate('pop/?there#collection=ranking');
    await until('location.search === "?there"');
    const before = await list(), stored = await evaluate(saved);
    // The file as Settings writes it.
    await evaluate(`{ const make = URL.createObjectURL; URL.createObjectURL = (blob) => { window.__file = blob; return make.call(URL, blob); }; HTMLAnchorElement.prototype.click = () => {}; } 0`);
    await click('#settingsOpen');
    await evaluate(`[...document.querySelectorAll('#settings button')].find((node) => node.textContent === 'Save to a file').click()`);
    await until('window.__file');
    const file = await evaluate('__file.text()');
    // Another browser.
    await evaluate('localStorage.clear()');
    await page.navigate('pop/?new#collection=ranking');
    await until('location.search === "?new" && document.querySelector("#tab-collection")?.disabled === false');
    assert.equal(await evaluate('document.querySelector("[data-show=r]")?.hidden ?? true'), true, 'nothing to rank here yet');
    const restore = async () => {
      await evaluate('window.before = true; 0');
      await click('#settingsOpen');
      await evaluate(`{ const input = document.querySelector('#settings input[type=file]'), given = new DataTransfer(); given.items.add(new File([${JSON.stringify(file)}], 'backup.json', { type: 'application/json' })); input.files = given.files; input.dispatchEvent(new Event('change')); }`);
    };
    await restore();
    await until('/^2 cards added\\.$/.test(document.querySelector("#settings .said")?.textContent)');
    await until('!window.before && document.querySelector("#tab-collection")?.disabled === false');
    assert.deepEqual(await evaluate(saved), stored);
    await evaluate("location.hash = 'collection'; 0");
    await until('document.querySelector("[data-show=r]")?.hidden === false');
    await click('[data-show=r]');
    assert.deepEqual(await list(), before, 'the same songs in the same order');
    // One name goes off the wheel. The same file, now an old one, does not bring it back.
    await click('#tab-roulette');
    await click('.which');
    await until('document.querySelectorAll(".wheel-names [aria-pressed=true]").length === 3');
    await evaluate('document.querySelector(".wheel-names [aria-pressed=true]").click()');
    const names = 'JSON.parse(localStorage.getItem("encore.wheel.v1")).names', left = await evaluate(names);
    assert.equal(left.length, 2);
    await click('.wheel-sheet .sheet-head .text-btn');
    await restore();
    await until('!window.before && document.querySelector("#tab-collection")?.disabled === false');
    assert.deepEqual(await evaluate(names), left);
  },
}];
