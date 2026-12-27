import assert from 'node:assert/strict';
import { codeOf } from '../../../pop/src/cup/link.js';
import { readCups } from '../../../pop/src/cup/store.js';
import { REST, data, go, parts, skip, storageOf, store } from './late.mjs';

// My wheel and Decide together on the published site while the songs are slow, or do not come: each says so, and offers another try.

const json = JSON.stringify, hub = 'document.querySelector("#hubLabel").textContent', over = 'document.querySelector(".over").textContent', name = 'document.querySelector(".name").textContent.trim()';
const wheelOf = (names, more = {}) => json({ v: 1, names, on: 'mine', left: false, ...more });
const press = ({ evaluate }, words, within = 'dialog[open]') => evaluate(`(() => { const node = [...document.querySelectorAll(${json(`${within} button`)})].find((one) => one.checkVisibility() && one.textContent.trim() === ${json(words)}); if (!node) throw new Error('No button ' + ${json(words)}); node.click(); })()`);
const type = ({ evaluate }, words) => evaluate(`{ const node = document.querySelector('.together-sheet .pick-search'); node.value = ${json(words)}; node.dispatchEvent(new Event('input', { bubbles: true })); } 0`);
const mend = ({ evaluate }) => evaluate('window.__broken = ""; 0');
const deck = data.kpop, key = storageOf.kpop;
const deep = deck.artists.filter((a) => a.songs.length > 1 && !deck.songs.some((song) => song.o <= 100 && a.songs.includes(song.id)));
const nameOf = (artist) => artist.name.replace(/\s+\([^()]+\)$/, '');
/** Start with this stored, and these parts slow or broken. */
async function open(page, address, stored, what, ready) {
  await parts(page, {});
  await go(page, '', 'document.readyState === "complete"');
  await page.evaluate('localStorage.clear()');
  await store(page, stored);
  await parts(page, what);
  await go(page, address, ready);
}

export default [{
  name: 'late: a cup from My wheel, slow, failing and asked for again', seconds: 15, skip,
  async run(page) {
    const { evaluate, until, click } = page, mine = deep.slice(0, 8), names = mine.map((a) => a.name), ready = '!!document.querySelector(".cup-more")?.checkVisibility()';
    const why = 'document.querySelector(".cup-sheet .cup-why")?.textContent', from = 'document.querySelector(".cup-sheet [aria-label=From] [aria-pressed=true]")?.textContent', large = 'document.querySelector(".cup-opening .cup-large")?.textContent';
    // A new cup from the hub of a cup that is over, and the sheet, with nothing but the first part.
    await open(page, 'kpop/#cup', { [`${key}.wheel.v1`]: wheelOf(names) }, { broken: REST }, `${ready} || ${large} === 'Your wheel did not load'`);
    if (await evaluate(`${large} === 'Your wheel did not load'`)) {
      assert.equal(await evaluate(hub), 'Try again');
      await press(page, 'Cup from the Top 100', '.cup-opening');
      await until(ready);
    }
    await click('.cup-more');
    await until(`/^The songs of your wheel did not load\\. Try again$/.test(${why})`);
    assert.equal(await evaluate(from), 'Top 100');
    await evaluate('window.__broken = ""; window.__slow = "songs|artists"; 0');
    await press(page, 'Try again', '.cup-sheet');
    await until(`${why} === 'Getting the songs of your wheel'`);
    await evaluate('__release()');
    await until(`${from} === 'My wheel'`);
    await press(page, 'Idols', '.cup-sheet');
    await press(page, 'Draw 8 idols', '.cup-sheet');
    await until('!document.querySelector(".cup-sheet").open && document.querySelectorAll(".cup-pair .cup-sleeve strong").length === 2');
    const [cup] = readCups(await evaluate(`localStorage.getItem('${key}.cup')`));
    assert.deepEqual([cup.kind, cup.cup.entrants.toSorted()], ['artist', names.map(codeOf).toSorted()]);
  },
}, {
  name: 'late: a cup that comes when the visitor is on Spin already leaves the page alone', seconds: 8, skip,
  async run(page) {
    const { evaluate, until, click } = page, stored = `localStorage.getItem('${key}.cup')`, shown = '[location.hash, document.querySelector("#roulette").checkVisibility(), document.querySelector("#hubLabel").textContent]';
    await open(page, 'kpop/#cup', {}, {}, '!!document.querySelector(".cup-more")?.checkVisibility()');
    await click('.cup-more');
    await press(page, 'Idols', '.cup-sheet');
    await evaluate('window.__slow = "songs|photos|artists"; 0');
    await press(page, 'Draw 16 idols', '.cup-sheet');
    // At once, and when it says already that it is getting the cup.
    for (const loading of [false, true]) {
      if (loading) {
        await click('#tab-cup');
        await click('.cup-more');
        await press(page, 'Idols', '.cup-sheet');
        await evaluate('window.__slow = "songs|photos|artists"; 0');
        await press(page, 'Draw 16 idols', '.cup-sheet');
        await until(`${hub} === 'Loading'`);
      }
      const before = await evaluate(stored);
      await click('#tab-roulette');
      assert.deepEqual(await evaluate(shown), ['#roulette', true, 'Spin']);
      await evaluate('__release()');
      await page.later(800, 'true');
      assert.deepEqual(await evaluate(shown), ['#roulette', true, 'Spin']);
      assert.equal(await evaluate(stored), before, 'and the cup that was on screen is still the one');
    }
  },
}, {
  name: 'late: "unfinished only" waits for the songs that say who is finished, and tells no number before', seconds: 15, skip,
  async run(page) {
    const { evaluate, until, click } = page, [left, ...done] = deep.slice(0, 3), cards = { a: done.map((a) => a.name), s: done.flatMap((a) => a.songs) };
    const stored = { [`${key}.collection.v1`]: json(cards), [`${key}.wheel.v1`]: wheelOf([left, ...done].map((a) => a.name), { left: true }) }, ready = `document.querySelector('.name')?.textContent.trim()`;
    await open(page, 'kpop/#roulette', stored, { broken: 'songs|artists' }, ready);
    assert.equal(await evaluate(name), 'Idols', 'no number');
    await click('#hub');
    await until(`${hub} === 'Try again'`);
    assert.equal(await evaluate(over), 'The songs did not load. Check the connection.');
    // The sheet says it too, and it comes again from there.
    await click('.which');
    await until('/^The songs did not load/.test(document.querySelector(".wheel-sheet [name=left]")?.closest("label").querySelector("span").textContent)');
    assert.doesNotMatch(await evaluate('document.querySelector(".wheel-sheet fieldset").textContent'), /same chance|left to spin/);
    await press(page, 'Close');
    await evaluate('window.__broken = ""; window.__slow = "songs|artists"; 0');
    await click('#hub');
    await until(`${over} === 'Getting the songs'`);
    await evaluate('__release()');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(left.songs.includes(await evaluate('__yt[0].videoId')), 'the only one who is not finished');
  },
}, {
  name: 'late: friends pick while the songs do not come, and the spin of their picks asks again', seconds: 20, skip,
  async run(page) {
    const { evaluate, until, click } = page, [one, two] = deep, none = 'document.querySelector(".together-sheet .pick-none")', song = deck.songs.find(({ o, t }) => o > 100 && /^[a-z]{6,}( [a-z]+)*$/i.test(t));
    const rows = 'document.querySelectorAll(".pick-found .row").length', picked = (n) => until(`document.querySelectorAll('.picked .text-btn').length === ${n}`), before = json({ a: [one.name], s: [] });
    await open(page, 'kpop/#roulette', { [`${key}.collection.v1`]: before }, { broken: 'songs|artists' }, 'document.querySelector(".which")?.checkVisibility()');
    await click('.which');
    await until('document.querySelector(".wheel-sheet")?.open');
    await press(page, 'Decide together');
    await until('document.querySelector(".together-sheet")?.open');
    // Artists are found without the songs. For a song it says why there is none, not that there is no such song.
    for (const [n, artist] of [[1, one], [2, two]]) {
      await type(page, nameOf(artist));
      await until(`${rows} > 0 && /^The songs did not load\\./.test(${none}.textContent)`);
      await evaluate(`[...document.querySelectorAll('.pick-found .row')].find((row) => row.querySelector('b').textContent === ${json(nameOf(artist))}).click()`);
      await picked(n);
    }
    await press(page, 'Surprise me');
    await until(`${none}.checkVisibility() && ${none}.textContent === 'The songs did not load. Check the connection. Try again'`);
    await picked(2);
    // The dial decides, and their songs do not come. The picks stay, and can be changed.
    await press(page, 'Everybody has picked');
    await until(`${name} === '2 picks'`);
    await click('#hub');
    await until(`${hub} === 'Try again'`);
    assert.equal(await evaluate(over), 'The songs did not load. Check the connection.');
    assert.equal(await evaluate('document.querySelector(".change").checkVisibility()'), true);
    await click('#hub');
    await until(`${hub} === 'Try again'`);
    await mend(page);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok([...one.songs, ...two.songs].includes(await evaluate('__yt[0].videoId')));
    // The sheet again: it asks for the songs once more, slowly this time.
    await evaluate('window.__slow = "songs"; 0');
    await parts(page, { broken: 'songs' });
    await go(page, 'kpop/#roulette', 'document.querySelector(".which")?.checkVisibility()');
    await click('.which');
    await until('document.querySelector(".wheel-sheet")?.open');
    await press(page, 'Decide together');
    await until('document.querySelector(".together-sheet")?.open');
    await type(page, song.t);
    await until(`/^The songs did not load\\./.test(${none}.textContent)`);
    await evaluate('window.__broken = ""; window.__slow = "songs"; 0');
    await press(page, 'Try again', '.together-sheet');
    await until(`${none}.textContent === 'Getting the songs'`);
    await evaluate('__release()');
    await until(`[...document.querySelectorAll('.pick-found b')].some((node) => node.textContent === ${json(song.t)})`);
  },
}, {
  name: 'late: My wheel with one artist, whose songs do not come at first', seconds: 8, skip,
  async run(page) {
    const { evaluate, until, click } = page, [artist] = deep;
    await open(page, 'kpop/#roulette', { [`${key}.wheel.v1`]: wheelOf([artist.name]) }, { broken: 'songs|artists' }, `/^The one idol on your wheel/.test(document.querySelector('.hint')?.textContent)`);
    for (let n = 0; n < 2; n++) {
      await click('#hub');
      await until(`${hub} === 'Try again' && ${over} === 'The songs did not load. Check the connection.'`);
    }
    await mend(page);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(artist.songs.includes(await evaluate('__yt[0].videoId')));
  },
}, {
  name: 'late: the page of an artist on My wheel, asked for again', seconds: 8, skip,
  async run(page) {
    const { evaluate, until, click } = page, [artist] = deep, open_ = `document.querySelector('#colItem')?.hidden === false`;
    await open(page, 'kpop/#collection', { [`${key}.wheel.v1`]: wheelOf([artist.name]), [`${key}.collection.v1`]: json({ a: [artist.name], s: [] }) }, { broken: REST }, '!!document.querySelector("#colWon .card-open")');
    await click('#colWon .card-open');
    await until('[...document.querySelectorAll(".toast")].some((node) => node.textContent.startsWith("The songs did not load."))');
    await mend(page);
    await click('#colWon .card-open');
    await until(open_);
    assert.match(await evaluate('document.querySelector("#colItem .by").textContent'), /^None of (their|its) \d+ songs? yet$/);
    assert.equal(await evaluate('[...document.querySelectorAll("#colItem .mark")].map((node) => node.textContent).join()'), 'On my wheel');
  },
}];
