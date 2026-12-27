import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { codeOf } from '../../../pop/src/cup/link.js';
import { readCups } from '../../../pop/src/cup/store.js';
import { SIDES } from '../harness.mjs';

// What a cup is of when nobody said it: of the wheel that is on in Spin, and the cup says so.

const json = JSON.stringify, hub = 'document.querySelector("#hubLabel")?.textContent', pair = 'document.querySelectorAll(".cup-pair .cup-sleeve strong").length === 2 && document.querySelector(".cup-stage").checkVisibility()';
const corner = 'document.querySelector(".cup-corner").innerText', toasts = '[...document.querySelectorAll(".toast")].map((node) => node.textContent).join()';
const press = ({ evaluate }, words) => evaluate(`(() => { const node = [...document.querySelectorAll('.cup-sheet button')].find((one) => one.checkVisibility() && one.textContent.trim() === ${json(words)}); if (!node) throw new Error('No button ' + ${json(words)}); node.click(); })()`);

export default SIDES.map(({ id, storage }) => ({
  name: `cup: Spin has my wheel on, and so has the Cup, ${id}`,
  seconds: 15,
  async run(page) {
    const { evaluate, until, navigate, click, size } = page;
    const deck = collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool);
    // Artists without a song in the Top 100: a cup of the best known ones has none of theirs.
    const top = new Set(deck.songs.filter((song) => song.o <= 100).map((song) => song.id)), deep = deck.artists.filter((one) => one.songs.length > 2 && !one.songs.some((song) => top.has(song)));
    const mine = deep.slice(0, 10), theirs = new Set(mine.flatMap((one) => one.songs).map(codeOf)), best = new Set([...top].map(codeOf));
    const current = async () => readCups(await evaluate(`localStorage.getItem('${storage}.cup')`))[0];
    let visit = 0;
    const open = async (names, on = 'mine', { won, ...more } = {}) => {
      await navigate('');
      await evaluate(`localStorage.clear(); localStorage.setItem('${storage}.wheel.v1', ${json(json({ v: 1, names, on, left: false, ...more }))}); localStorage.setItem('${storage}.collection.v1', ${json(json({ a: won ? [won.name] : [], s: won?.songs ?? [] }))}); 0`);
      await navigate(`${id}/?source${++visit}#cup`);
      await until(`location.search === '?source${visit}' && ${pair}`);
    };
    const playOut = async () => {
      await until(`(() => { if (${hub} === 'New cup') return true; document.querySelector('.cup-pair .cup-sleeve').click(); return false; })()`);
    };
    const next = async () => { const before = json((await current()).cup.entrants); await click('#hub'); await until(`${pair} && ${corner} !== 'Undo'`); assert.notEqual(json((await current()).cup.entrants), before); };

    // The first cup, and the next one.
    await open(mine.map((one) => one.name));
    for (const step of ['the first', 'the next']) {
      const { cup, from } = await current();
      assert.equal(from, 'mine', step);
      assert.ok(cup.entrants.every((code) => theirs.has(code)), `${step}: of my wheel only`);
      assert.equal(await evaluate(corner), 'From my wheel', step);
      if (step === 'the first') { await playOut(); await next(); }
    }
    await click('.cup-more');
    assert.match(await evaluate('document.querySelector("#cupSheetTitle").textContent'), /^Cup of \d+ songs, from my wheel$/);
    // Who says "Top 100" there gets that, and the next one too.
    await until(`document.querySelector('.cup-sheet [aria-label=From] [aria-pressed=true]')?.textContent === 'My wheel'`);
    await press(page, 'Top 100');
    await press(page, '8');
    await press(page, 'Draw 8 songs');
    await until(`${pair} && ${corner} !== 'From my wheel'`);
    assert.ok((await current()).cup.entrants.every((code) => best.has(code)));
    await playOut();
    await next();
    assert.ok((await current()).cup.entrants.every((code) => best.has(code)), 'they said it');

    // The words stand in their line in the smallest window, with the longest name of a round.
    const small = deep.toSorted((a, b) => a.songs.length - b.songs.length).slice(0, 3), n = new Set(small.flatMap((one) => one.songs)).size;
    await size([320, 640]);
    await open(small.map((one) => one.name));
    assert.ok(n >= 8);
    assert.equal((await current()).cup.entrants.length, n < 16 ? 8 : 16, 'as large as the wheel allows');
    const line = await evaluate('[...document.querySelectorAll(".cup-head > *")].filter((node) => node.getClientRects().length).map((node) => { const { left, right } = node.getBoundingClientRect(); return [left, right]; })');
    line.forEach(([left, right], i) => assert.ok(right <= 320 - 23 && (!i || left >= line[i - 1][1]), `${json(line)}: one after the other`));
    await size([390, 844]);

    // Everything of the one on the wheel is won, and only unfinished ones are wanted: the sentence says that, as Spin does.
    const [done] = small;
    await open([done.name], 'mine', { left: true, won: done });
    await until(`${toasts}.includes('You have won everything on your wheel. This cup is from the Top 100.')`);

    // Too few, or none: the best known ones, and a sentence.
    const [one] = deck.artists.filter((artist) => artist.songs.length === 1);
    for (const [names, n] of [[[], 'no songs'], ...(one ? [[[one.name], '1 song']] : [])]) {
      await open(names);
      assert.ok((await current()).cup.entrants.every((code) => best.has(code)));
      assert.equal(await evaluate(corner), 'Choose one');
      await until(`${toasts}.includes(${json(`Your wheel has ${n}, and a cup needs 8. This one is from the Top 100.`)})`);
    }
    // Marked, but Spin has everybody.
    await open(mine.map((artist) => artist.name), 'all');
    assert.ok((await current()).cup.entrants.every((code) => best.has(code)));
    assert.equal(await evaluate(toasts), '');
  },
}));
