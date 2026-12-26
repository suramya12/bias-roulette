import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { SIDES, delay } from '../harness.mjs';

// My wheel, friends who decide together, and the pictures that start a video.

const label = 'document.querySelector("#hubLabel").textContent';
const ready = 'document.querySelector(".hint")?.textContent';
const WINDOWS = [[390, 844], [320, 568], [844, 390], [1440, 900]];
const axeFile = new URL('../../../node_modules/axe-core/axe.min.js', import.meta.url);
const hasAxe = await access(axeFile).then(() => true, () => false);

const deckOf = async (id) => collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool);
/** What a visitor has stored, then the page. */
async function visit(page, side, stored, hash = 'roulette') {
  const { evaluate, until, navigate } = page;
  await navigate(`${side.id}/?set${Math.random()}#roulette`);
  await until(ready);
  await evaluate(`for (const [key, value] of Object.entries(${JSON.stringify(stored)})) localStorage.setItem(key, JSON.stringify(value))`);
  await navigate(`${side.id}/?go${Math.random()}#${hash}`);
  await until(hash === 'roulette' ? ready : 'document.querySelector("#hub")');
}
const wheelOf = (names, more = {}) => ({ v: 1, names, on: 'mine', left: false, ...more });
async function fits({ evaluate }, where) {
  assert.deepEqual(await evaluate('[document.documentElement.scrollWidth > innerWidth, __targets()]'), [false, []], `${where}: everything is inside the window and takes a thumb`);
}
async function scan({ evaluate }, where) {
  if (!hasAxe) return;
  await evaluate(await readFile(axeFile, 'utf8') + '; 0');
  assert.deepEqual(await evaluate(`axe.run(document, { resultTypes: ['violations'] }).then(({ violations }) => violations.filter(({ impact }) => ['serious', 'critical'].includes(impact)).map(({ id, nodes }) => id + ' ' + nodes.slice(0, 3).map((node) => node.target.join(' ')).join(' | ')))`), [], where);
}
const press = ({ evaluate }, words, within = 'dialog[open]') => evaluate(`(() => { const node = [...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((one) => one.checkVisibility() && one.textContent.trim() === ${JSON.stringify(words)}); if (!node) throw new Error('No button ' + ${JSON.stringify(words)}); node.click(); })()`);
const type = ({ evaluate }, selector, words) => evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); node.value = ${JSON.stringify(words)}; node.dispatchEvent(new Event('input', { bubbles: true })); })()`);

const wheels = [0, 1, 2, 24, 60, Infinity].map((size) => ({
  name: `wheel: ${size === Infinity ? 'everybody' : size} on the dial`,
  seconds: 20,
  async run(page) {
    const { evaluate, until, click, text, size: window, checkShown } = page, side = SIDES[0], { artists } = await deckOf(side.id);
    const step = Math.max(1, Math.floor(artists.length / Math.min(size, artists.length))), names = artists.filter((_, i) => i % step === 0).slice(0, size || 0).map((a) => a.name);
    await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf(names, size === Infinity ? { on: 'all' } : {}) });
    const large = (await text('.name')).trim(), hint = await text('.hint');
    for (const at of WINDOWS) { await window(at); await fits(page, `${size} at ${at.join('x')}`); }
    await window(WINDOWS[0]);
    assert.equal(await text('.which'), size === Infinity ? `All ${side.noun}s` : 'My wheel');
    if (!size) {
      assert.deepEqual([large, await evaluate(label)], ['Nobody yet', `Choose ${side.noun}s`]);
      assert.match(hint, /^Your wheel is empty\. Choose the \w+ you want on it\.$/, 'one line says what to do');
      await click('#hub');
      await until('document.querySelector(".wheel-sheet")?.open');
      return 'an empty wheel says what to do, and the hub does it';
    }
    const count = Math.min(size, artists.length), ticks = Number(await evaluate('document.querySelector("#tuner").getAttribute("aria-valuemax")'));
    if (size > 1) {
      assert.equal(large, `${count} ${side.noun}s`);
      assert.equal(ticks % count, 0, `every artist has as many ticks as the others: ${ticks} for ${count}`);
    } else assert.match(hint, /^The one idol on your wheel\. Spin picks one of their songs\.$/);
    for (let n = 1; n <= 3; n++) {
      await click('#hub');
      await until(`__yt.length === ${n} && __yt[${n - 1}].plays === 1`);
      await checkShown(`${size}, spin ${n}`);
      await delay(500); // two presses that close together are one double press
    }
    const won = await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.collection.v1'))`);
    if (size !== Infinity) assert.deepEqual(won.a.filter((name) => !names.includes(name)), [], 'only who is on the wheel was won');
    assert.ok(won.s.length > 0);
    return `${ticks} ticks, won ${won.a.length} and ${won.s.length} songs in three spins`;
  },
}));

const marking = {
  name: 'wheel: marked after a spin, in the Collection and in the sheet',
  seconds: 30,
  async run(page) {
    const { evaluate, until, navigate, click, text, key, focusRing } = page, side = SIDES[0], store = `${side.storage}.wheel.v1`, { artists } = await deckOf(side.id);
    const stored = () => evaluate(`JSON.parse(localStorage.getItem('${store}'))`);
    await navigate(`${side.id}/#roulette`);
    await until(ready);
    assert.equal(await evaluate('document.querySelector(".which").checkVisibility()'), false, 'nothing new on the first screen of a new visitor');
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    const [first] = await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.collection.v1')).a`);
    assert.equal(await text('.watch .mark'), 'Add to my wheel');
    await click('.watch .mark');
    assert.equal(await text('.watch .mark'), 'On my wheel');
    assert.deepEqual(await stored(), { v: 1, names: [first], on: 'all', left: false }, 'the wheel that is on stays on');
    const second = artists.find(({ name }) => name !== first).name;
    await navigate(`${side.id}/?two#collection=${encodeURIComponent(`a.${second}`)}`);
    await until('document.querySelector("#colItem .mark")?.checkVisibility()');
    // It is there on arrival: whole, above the dial, without scrolling.
    for (const at of [...WINDOWS, [360, 740], [768, 1024]]) {
      await page.size(at);
      await delay(150);
      const [bottom, edge, hit] = await evaluate(`(() => { const node = document.querySelector('#colItem .mark'), r = node.getBoundingClientRect(); return [r.bottom, node.closest('.mode').getBoundingClientRect().bottom, [r.top + 2, r.bottom - 2].every((y) => document.elementFromPoint(r.left + r.width / 2, y) === node)]; })()`);
      assert.ok(hit && bottom <= edge, `the mark at ${at.join('x')}: down to ${Math.round(bottom)}, the page ends at ${Math.round(edge)}`);
    }
    await page.size(WINDOWS[0]);
    await click('#colItem .mark');
    assert.deepEqual((await stored()).names, [first, second]);
    // A name that is not in the catalogue any more.
    await evaluate(`localStorage.setItem('${store}', JSON.stringify({ v: 1, names: ['Somebody who left', ...JSON.parse(localStorage.getItem('${store}')).names], on: 'all', left: false }))`);
    await navigate(`${side.id}/?three#roulette`);
    await until(ready);
    await click('.which');
    await until('document.querySelector(".wheel-sheet")?.open');
    assert.equal(await evaluate(`document.querySelectorAll('.wheel-names [aria-pressed=true]').length`), 2);
    const third = artists.find(({ name }) => ![first, second].includes(name)).name;
    await type(page, '.wheel-sheet .pick-search', third);
    await until(`document.querySelectorAll('.wheel-names .name-btn').length < 12`);
    await evaluate(`[...document.querySelectorAll('.wheel-names .name-btn')].find((node) => node.getAttribute('aria-pressed') === 'false').focus({ focusVisible: true })`);
    assert.ok(await focusRing() > 200, 'the focus on a name can be seen');
    await key('Enter');
    const now = await stored();
    assert.equal(now.on, 'mine', 'who marks somebody in the sheet wants to spin them');
    assert.deepEqual([now.names.length, now.names[0]], [4, 'Somebody who left'], 'who left the catalogue is kept');
    assert.match(await text('.wheel-sheet fieldset'), /My wheel3 idols, each with the same chance\./, 'and is not counted');
    await type(page, '.wheel-sheet .pick-search', 'zzzzqq');
    await until('!document.querySelector(".wheel-sheet .pick-none").hidden');
    assert.equal(await text('.wheel-sheet .pick-none'), 'Nobody here is called “zzzzqq”.');
    await type(page, '.wheel-sheet .pick-search', '');
    await delay(200);
    for (const at of WINDOWS) { await page.size(at); await fits(page, `the sheet at ${at.join('x')}`); await scan(page, `the sheet at ${at.join('x')}`); }
    await page.size(WINDOWS[0]);
    await key('Escape');
    assert.equal(await evaluate('document.activeElement.className.includes("which")'), true, 'the keyboard is back where it was');
    assert.equal((await text('.name')).trim(), '3 idols');
  },
};

const unfinished = {
  name: 'wheel: only artists of whom something is not won yet',
  seconds: 20,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], { artists } = await deckOf(side.id), [done, open] = artists;
    const cards = { a: [done.name], s: [...done.songs] };
    await visit(page, side, { [`${side.storage}.collection.v1`]: cards, [`${side.storage}.wheel.v1`]: wheelOf([done.name, open.name], { left: true }) });
    assert.equal(await text('.which'), 'My wheel, unfinished');
    assert.match(await text('.hint'), /^The one idol on your wheel/);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(open.songs.includes(await evaluate('__yt[0].videoId')));
    await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf([done.name], { left: true }) });
    assert.equal((await text('.name')).trim(), 'All won');
    assert.match(await text('.hint'), /^You have won everything of the idols on this wheel\.$/);
    assert.equal(await evaluate(label), 'Change the wheel');
  },
};

const cup = {
  name: 'wheel: a cup is drawn from it',
  seconds: 20,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], { artists, songs } = await deckOf(side.id), nine = artists.filter((_, i) => i % 7 === 0).slice(0, 9);
    const theirs = new Set(nine.flatMap((a) => a.songs)), entrants = () => evaluate('[...document.querySelectorAll(".cup-pair .cup-sleeve strong")].map((n) => n.textContent)');
    await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf(nine.map((a) => a.name)) }, 'cup');
    await until('document.querySelector(".cup-pair .cup-sleeve strong")?.textContent');
    const from = () => evaluate('[...document.querySelectorAll(".cup-sheet [aria-label=From] button")].map((n) => n.textContent + (n.getAttribute("aria-pressed") === "true" ? " on" : ""))');
    await click('.cup-more');
    await until('document.querySelector(".cup-sheet").open');
    assert.deepEqual((await from())[1], 'My wheel on', 'what Spin has, until something else is chosen');
    await fits(page, 'the sheet of the cup');
    await scan(page, 'the sheet of the cup');
    await press(page, '8');
    await press(page, 'Draw 8 songs');
    const titles = new Set(songs.filter(({ id }) => theirs.has(id)).map(({ t }) => t.replace(/\s+\([^()]+\)$/, '')));
    for (let n = 0; n < 4; n++) {
      for (const name of await entrants()) assert.ok(titles.has(name), `${name} is a song of somebody on the wheel`);
      await evaluate('document.querySelector(".cup-pair .cup-sleeve").click()');
      await delay(250);
    }
    await click('.cup-more');
    await press(page, 'Idols');
    assert.match(await text('.cup-why'), /^A cup of 16 needs 16 idols\. Your wheel has 9\.$/);
    // Too few artists for a cup, and too few songs: it says so, and there is no button that does nothing.
    const one = artists.find((a) => a.songs.length < 8);
    await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf([one.name]) }, 'cup');
    await until('document.querySelector(".cup-pair .cup-sleeve strong")?.textContent');
    await click('.cup-more');
    assert.match((await from())[0], / on$/, 'a wheel that is too small for a cup is not chosen by itself');
    await press(page, 'My wheel');
    assert.match(await text('.cup-why'), /Your wheel has \d+\.$/);
    assert.equal(await evaluate('document.querySelector(".cup-start").getAttribute("aria-disabled")'), 'true');
  },
};

const together = SIDES.map((side, at) => ({
  name: `together: friends pick on one phone, ${side.id}`,
  seconds: 30,
  async run(page) {
    const { evaluate, until, later, click, text, size, motion, checkShown } = page, { artists, songs } = await deckOf(side.id);
    const song = songs.find(({ t }) => /^[a-z]{5,}( [a-z]+)*$/i.test(t)), artist = artists.find(({ songs: own }) => own.length > 1 && !own.includes(song.id)), cards = `localStorage.getItem('${side.storage}.collection.v1')`;
    await visit(page, side, { [`${side.storage}.collection.v1`]: { a: [artist.name], s: [] } });
    await click('.which');
    await until('document.querySelector(".wheel-sheet")?.open');
    await press(page, 'Decide together');
    await until('document.querySelector(".together-sheet")?.open');
    const title = () => text('.together-sheet h2');
    assert.equal(await title(), 'Decide together');
    const pick = async (words, exact) => {
      await type(page, '.together-sheet .pick-search', words);
      await until(`[...document.querySelectorAll('.pick-found b')].some((n) => n.textContent === ${JSON.stringify(exact)})`);
      await evaluate(`[...document.querySelectorAll('.pick-found .row')].find((n) => n.querySelector('b').textContent === ${JSON.stringify(exact)}).click()`);
    };
    // The same title can belong to several songs: the first one found, every time.
    for (const n of [2, 3, 4]) {
      await pick(song.t, song.t);
      assert.equal(await title(), `Pass the phone to person ${n}`);
      assert.equal(await evaluate('document.querySelector(".together-done").checkVisibility()'), n > 2, 'two people are enough');
    }
    await press(page, 'Surprise me');
    await until(`document.querySelectorAll('.picked li').length === 4`);
    await evaluate(`document.querySelectorAll('.picked .text-btn')[3].click()`);
    assert.equal(await title(), 'Pass the phone to person 4', 'a pick can be taken back');
    const name = artist.name.replace(/\s+\([^()]+\)$/, '');
    await pick(name, name);
    for (const window of WINDOWS) { await size(window); await fits(page, `the picks at ${window.join('x')}`); }
    await size(WINDOWS[0]);
    await scan(page, 'the picks');
    const before = await evaluate(cards);
    await press(page, 'Everybody has picked');
    await until(`document.querySelector(".name").textContent.trim() === "4 picks"`);
    assert.equal(await evaluate(label), 'Spin');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.votes li')].map((n) => n.querySelectorAll('.hits .on').length)`), [3, 1], 'three votes, and one');
    for (const window of WINDOWS) { await size(window); await fits(page, `the slices at ${window.join('x')}`); }
    await size(at % 2 ? WINDOWS[3] : WINDOWS[0]);
    await scan(page, 'the slices');
    await motion('no-preference');
    await click('#hub');
    await until(`${label} === "Skip"`);
    const [shown, large, over] = await later(60, `[document.querySelector('#tuner').getAttribute('aria-valuetext'), document.querySelector('.name').innerText.replace(/\\s+/g, ' ').trim(), document.querySelector('.over').textContent]`);
    const won = over.includes('person 4') ? name : song.t;
    assert.match(over, /^Picked by (3 people|person 4)$/);
    assert.ok(shown.startsWith(won), `the slice at the pointer is the one that was drawn: ${shown}, ${won}`);
    assert.equal(large.replace(/\s/g, '').toLowerCase(), won.replace(/\s/g, '').toLowerCase());
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await checkShown(`${side.id} together`);
    const played = await evaluate('__yt[0].videoId');
    if (won === name) assert.ok(artist.songs.includes(played), 'one of the songs of the artist'); else assert.equal(songs.find(({ id }) => id === played).t, song.t);
    if (won !== name) assert.equal(await evaluate(cards), before, 'a song that somebody named is not won');
    // The picks are still there, and the way back to the wheel too.
    await click('.watch .another');
    await until('document.querySelector(".together-sheet")?.open');
    assert.equal(await evaluate(`document.querySelectorAll('.picked li').length`), 4);
    await press(page, 'Back to the wheel');
    await until(`/^\\d+ /.test(document.querySelector(".name").textContent.trim())`);
    assert.equal(await text('.which'), `All ${side.noun}s`);
  },
}));

const pictures = {
  name: 'pictures: one that starts a video is at least 120 by 70',
  seconds: 40,
  async run(page) {
    const { evaluate, until, navigate, size } = page, side = SIDES[3], { artists } = await deckOf(side.id), many = artists.toSorted((a, b) => b.songs.length - a.songs.length)[0];
    // https://developers.google.com/youtube/terms/required-minimum-functionality, "Autoplay and scripted playbacks"
    const small = () => evaluate(`[...document.querySelectorAll(':is(button, a) img')].filter((n) => /ytimg/.test(n.src) && n.checkVisibility()).map((n) => [n.offsetWidth, n.offsetHeight]).filter(([w, h]) => w < 120 || h < 70).map(String).filter((x, i, all) => all.indexOf(x) === i)`);
    const seen = () => evaluate(`[...document.querySelectorAll(':is(button, a) img')].filter((n) => /ytimg/.test(n.src) && n.checkVisibility()).length`);
    await visit(page, side, { [`${side.storage}.collection.v1`]: { a: [many.name], s: many.songs } });
    let shown = 0;
    for (const at of [[320, 568], [360, 740], [390, 844], [568, 320], [667, 375], [768, 1024], [844, 390], [1024, 768], [1440, 900]]) {
      await size(at);
      for (const [hash, there] of [['top100', 'document.querySelectorAll("#chart .row").length > 90'], ['collection=songs', 'document.querySelector("#colWon .card-open")'], [`collection=${encodeURIComponent(`a.${many.name}`)}`, 'document.querySelector("#colSongs .row")']]) {
        await navigate(`${side.id}/?${at[0]}${hash.length}#${hash}`);
        await until(there);
        assert.deepEqual(await small(), [], `${hash} at ${at.join('x')}`);
        shown += await seen();
      }
    }
    assert.ok(shown > 300, `${shown} pictures were measured`);
    return `${shown} pictures in nine windows`;
  },
};

const first = {
  name: 'wheel: at most five controls before the first spin',
  seconds: 10,
  async run({ evaluate, until, navigate, size }) {
    for (const side of SIDES) for (const at of WINDOWS) {
      await size(at);
      await navigate(`${side.id}/?first${at[0]}#roulette`);
      await until(ready);
      const controls = await evaluate(`[...new Set([...document.querySelectorAll('button, a[href], input, select, summary, [role=slider]')].filter((n) => n.checkVisibility() && !n.closest('[inert], .sr-only')).map((n) => (n.closest('.toggle') ? 'navigation' : n.id || n.className)))]`);
      assert.ok(controls.length <= 5, `${side.id} at ${at.join('x')}: ${controls}`);
    }
  },
};

const smallest = {
  name: 'wheel: the words above the large line stand clear of the header at 320x568',
  seconds: 10,
  async run(page) {
    const { evaluate, size } = page;
    await size([320, 568]);
    for (const side of SIDES) {
      const { artists } = await deckOf(side.id);
      for (const wheel of [wheelOf(artists.slice(0, 12).map((a) => a.name)), wheelOf([artists[0].name]), wheelOf([]), wheelOf([], { on: 'all' })]) {
        await visit(page, side, { [`${side.storage}.wheel.v1`]: wheel, [`${side.storage}.collection.v1`]: { a: [artists[0].name], s: [] } });
        const [head, first, hint] = await evaluate(`(() => { const range = document.createRange(), hint = document.querySelector('.hint'); range.selectNodeContents(hint); return [Math.max(...[...document.querySelectorAll('.top button')].filter((n) => n.checkVisibility()).map((n) => { range.selectNodeContents(n); return range.getBoundingClientRect().bottom; })), (range.selectNodeContents(hint), range.getBoundingClientRect().top), hint.textContent]; })()`);
        assert.ok(first - head >= 8, `${side.id}, "${hint}": ${Math.round(first - head)} pixels under the header`);
      }
    }
  },
};

export default [first, smallest, ...wheels, marking, unfinished, cup, ...together, pictures];
