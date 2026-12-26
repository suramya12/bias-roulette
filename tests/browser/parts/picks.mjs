import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { codeOf } from '../../../pop/src/cup/link.js';
import { SIDES, delay } from '../harness.mjs';

// My wheel, friends who decide together, and the pictures that start a video.

const label = 'document.querySelector("#hubLabel")?.textContent';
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
    assert.equal(await text('.watch .which'), `All ${side.noun}s`, 'after the first spin there is a way to the wheel');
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
    // On the published site the songs that say who is finished may still have to come.
    await until(`/^The one idol on your wheel/.test(document.querySelector('.hint').textContent)`);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(open.songs.includes(await evaluate('__yt[0].videoId')));
    await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf([done.name], { left: true }) });
    await until(`document.querySelector('.name').textContent.trim() === 'All won'`);
    assert.match(await text('.hint'), /^You have won everything of the idols on this wheel\.$/);
    assert.equal(await evaluate(label), 'Change the wheel');
  },
};

const sheet = 'document.querySelector(".wheel-sheet")?.open', closed = '!document.querySelector("dialog[open]")';

const watching = {
  name: 'wheel: the way to it stays under the video, and a change counts for the next spin',
  seconds: 30,
  async run(page) {
    const { evaluate, until, navigate, click, text, key } = page, side = SIDES[0], { artists } = await deckOf(side.id);
    await navigate(`${side.id}/#roulette`);
    await until(ready);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    const video = await evaluate('__yt[0].videoId'), here = async (when) => assert.deepEqual(await evaluate('[__yt.length, __yt[0].videoId, document.querySelector(".watch").checkVisibility()]'), [1, video, true], when);
    // It can be pressed where it stands, in every window, and it is still there after a look at the other modes.
    for (const at of WINDOWS) { await page.size(at); await fits(page, `under the video at ${at.join('x')}`); assert.equal(await evaluate('document.querySelector(".watch .which").checkVisibility()'), true, at.join('x')); }
    await page.size(WINDOWS[0]);
    for (const mode of ['cup', 'collection', 'roulette']) { await click(`#tab-${mode}`); await delay(150); }
    await click('.watch .mark');
    await click('.watch .which');
    await until(sheet);
    await evaluate('document.querySelector(".wheel-sheet input[value=mine]").click()');
    await key('Escape');
    await until(closed);
    await here('the video stays');
    assert.equal(await text('.watch .which'), 'My wheel');
    assert.equal(await evaluate('document.activeElement.className.includes("which")'), true, 'the keyboard is back where it was');
    await scan(page, 'under the video');
    const [name] = (await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.wheel.v1'))`)).names;
    await click('#hub');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    assert.ok(artists.find((one) => one.name === name).songs.includes(await evaluate('__yt[1].videoId')), 'the artist who was marked is spun');
    // Friends can start from here too, and with their picks on the dial the word is not there: it would not be true.
    await click('.watch .which');
    await until(sheet);
    await press(page, 'Decide together');
    await until('document.querySelector(".together-sheet")?.open');
    for (const n of [1, 2]) { await press(page, 'Surprise me'); await until(`document.querySelectorAll('.picked li').length === ${n}`); }
    await press(page, 'Everybody has picked');
    await until(`${closed} && !document.querySelector('.group-aside').hidden`);
    await click('#hub');
    await until('__yt.length === 3 && __yt[2].plays === 1');
    assert.equal(await evaluate('document.querySelector(".which").checkVisibility()'), false);
  },
};

const counts = {
  name: 'wheel: the words give the numbers that this wheel has',
  seconds: 20,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], { artists } = await deckOf(side.id), names = artists.map((a) => a.name);
    for (const [round, size, words] of [['quick', 2, 'Two finalists. The first to two wins'], ['quick', 3, 'Three finalists. The first to two wins'], ['full', 2, 'Two finalists. The first to three wins'], ['full', 4, 'Four finalists. The first to three wins'], ['full', 24, 'Five finalists. The first to three wins']]) {
      await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf(names.slice(0, size)) });
      await evaluate(`localStorage.setItem('bias-roulette.spin', '${round}')`);
      await page.navigate(`${side.id}/?round${Math.random()}#roulette`);
      await until(ready);
      assert.equal(await text('.hint'), `${words}, then their songs.`, `${round} with ${size}`);
      await click('#hub');
      await until(`${label} === 'Spin' && document.querySelectorAll('.finalists li').length`);
      assert.equal(await evaluate(`document.querySelectorAll('.finalists li').length`), { quick: Math.min(3, size), full: Math.min(5, size) }[round], 'and so many there are');
    }
    // Unfinished only: how many are left, not how many there are.
    const done = artists.slice(0, 2), all = artists.length;
    await visit(page, side, { [`${side.storage}.collection.v1`]: { a: done.map((a) => a.name), s: done.flatMap((a) => a.songs) }, [`${side.storage}.wheel.v1`]: wheelOf(names.slice(0, 3), { left: true }) });
    await until(`/^The one idol on your wheel/.test(document.querySelector('.hint').textContent)`);
    await click('.which');
    await until(sheet);
    const rows = () => evaluate(`[...document.querySelectorAll('.wheel-sheet .opt span')].map((n) => n.textContent)`);
    assert.deepEqual((await rows()).slice(0, 2), [`${all - 2} of ${all} idols, each with the same chance.`, '1 of 3 idols. The dial goes straight to their songs.']);
    await evaluate('document.querySelector(".wheel-sheet input[name=left]").click()');
    assert.deepEqual((await rows()).slice(0, 2), [`${all} idols, each with the same chance.`, '3 idols, each with the same chance.']);
  },
};

/** What a cup was drawn from: the songs or artists of the newest one that is stored. */
const newest = async ({ evaluate }, side) => { const { cup: code, from } = await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.cup')).cups[0]`); return { codes: code.split('.').pop().match(/.{5}/g), from }; };
const cupReady = 'document.querySelector(".cup-pair .cup-sleeve strong")?.textContent';
/** Choose until the result is there. */
async function finish({ evaluate, until }) {
  await until(`(() => { if (${label} === 'New cup') return true; document.querySelector('.cup-pair .cup-sleeve').click(); return false; })()`);
}

const cupAgain = {
  name: 'wheel: a new cup is drawn from the wheel as it is now, or says why not',
  seconds: 30,
  async run(page) {
    const { evaluate, until, click, text, navigate } = page, side = SIDES[0], store = `${side.storage}.wheel.v1`, { artists } = await deckOf(side.id), many = artists.filter((a) => a.songs.length >= 10), old = many.slice(0, 2), now = many.slice(2, 4), few = artists.find((a) => a.songs.length < 8);
    const of = (list) => { const codes = new Set(list.flatMap((a) => a.songs).map(codeOf)); return (code) => codes.has(code); };
    /** The wheel of another tab: this page hears of it, as it does when Spin changes it. */
    const change = (value) => evaluate(`(() => { localStorage.setItem('${store}', ${JSON.stringify(JSON.stringify(value))}); dispatchEvent(new StorageEvent('storage', { key: '${store}' })); })()`);
    await visit(page, side, { [store]: wheelOf(old.map((a) => a.name)) }, 'cup');
    await until(cupReady);
    await click('.cup-more');
    await until('document.querySelector(".cup-sheet [aria-label=From] [aria-pressed=true]")?.textContent === "My wheel"');
    await press(page, '8');
    await press(page, 'Draw 8 songs');
    await finish(page);
    assert.ok((await newest(page, side)).codes.every(of(old)));
    await change(wheelOf(now.map((a) => a.name)));
    await click('#hub');
    await until(`${label} !== 'New cup'`);
    assert.ok((await newest(page, side)).codes.every(of(now)), 'only songs of the new wheel');
    // After a reload it is still a cup from the wheel.
    await finish(page);
    await navigate(`${side.id}/?again#cup`);
    await until(`${label} === 'New cup'`);
    await delay(500);
    await click('#hub');
    await until(`${label} !== 'New cup'`);
    assert.ok((await newest(page, side)).codes.every(of(now)), 'also after a reload');
    // Too small: it says so, and nothing is drawn from elsewhere before the visitor says so.
    await finish(page);
    const before = await newest(page, side);
    await change(wheelOf([few.name]));
    await delay(500);
    await click('#hub');
    await until(`document.querySelector('.cup-opening').checkVisibility()`);
    assert.equal((await text('.cup-large')).trim(), 'Your wheel is too small');
    assert.equal(await text('.cup-text'), `A cup of 8 needs 8 songs. Your wheel has ${few.songs.length}.`);
    assert.deepEqual(await newest(page, side), before);
    for (const at of WINDOWS) { await page.size(at); await fits(page, `too small at ${at.join('x')}`); }
    await page.size(WINDOWS[0]);
    await scan(page, 'the wheel is too small');
    assert.equal(await evaluate(label), 'Top 100');
    await delay(500);
    await click('#hub');
    await until(cupReady);
    assert.equal((await newest(page, side)).from, undefined, 'from the Top 100, because the visitor said so');
  },
};

const cupSource = {
  name: 'wheel: a new cup is drawn from the wheel that the last one came from',
  seconds: 40,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], store = `${side.storage}.wheel.v1`, { artists } = await deckOf(side.id);
    const [one, two] = artists.filter((a) => a.songs.length >= 10), left = artists.slice(-10), done = artists.slice(0, -10);
    const of = (list) => { const codes = new Set(list.flatMap((a) => a.songs).map(codeOf)); return (code) => codes.has(code); };
    const change = (value) => evaluate(`(() => { localStorage.setItem('${store}', ${JSON.stringify(JSON.stringify(value))}); dispatchEvent(new StorageEvent('storage', { key: '${store}' })); })()`);
    const all = (names, more = {}) => wheelOf(names, { on: 'all', ...more }), toasts = () => evaluate('[...document.querySelectorAll(".toast")].map((n) => n.textContent).filter((words) => words.includes("This cup"))');
    const another = async () => { await finish(page); await delay(500); await click('#hub'); await until(`${label} !== 'New cup'`); return (await newest(page, side)).codes; };
    const first = async (wheel, cards, words) => {
      await visit(page, side, { [store]: wheel, [`${side.storage}.collection.v1`]: cards, [`${side.storage}.cup`]: { v: 1, cups: [] } }, 'cup');
      await until(cupReady);
      await click('.cup-more');
      await until(`document.querySelector(".cup-sheet [aria-label=From] [aria-pressed=true]")?.textContent === ${JSON.stringify(words)}`);
      await press(page, '8');
      await press(page, 'Draw 8 songs');
      return (await newest(page, side)).codes;
    };
    const cards = { a: done.map((a) => a.name), s: done.flatMap((a) => a.songs) };
    // From all of them, unfinished only. Then everybody is on the dial again: not the marked ones, and not the Top 100.
    for (const names of [[], [one.name]]) {
      assert.ok((await first(all(names, { left: true }), cards, 'All idols, unfinished')).every(of(left)));
      await change(all(names));
      const drawn = await another();
      assert.ok(drawn.some(of(done.filter((a) => a !== one))), `${names.length} marked: from everybody`);
      assert.deepEqual(await toasts(), [], 'there is nothing to explain');
      // Also after the filter is on again: the cup still goes with the dial of Spin.
      await change(all(names, { left: true }));
      assert.ok((await another()).every(of(left)), `${names.length} marked: unfinished only again`);
    }
    // Spin has my wheel now: so has the cup, and it says so once.
    await change(wheelOf([one.name]));
    assert.ok((await another()).every(of([one])));
    assert.deepEqual(await toasts(), ['This cup is from My wheel, like Spin.']);
    await page.shot('cup-from-my-wheel');
    // From my wheel, and Spin has all of them, unfinished only: still my wheel, without what is finished.
    await first(wheelOf([one.name, two.name]), { a: [one.name], s: one.songs }, 'My wheel');
    await change(all([one.name, two.name], { left: true }));
    assert.ok((await another()).every(of([two])), 'the marked one who is not finished');
    // Too few are left.
    const few = artists.find((a) => a.songs.length < 8), rest = artists.filter((a) => a !== few);
    await first(all([], { left: true }), { a: [], s: [] }, 'All idols, unfinished');
    await finish(page);
    await evaluate(`localStorage.setItem('${side.storage}.collection.v1', ${JSON.stringify(JSON.stringify({ a: rest.map((a) => a.name), s: rest.flatMap((a) => a.songs) }))})`);
    await page.navigate(`${side.id}/?few#cup`);
    await until(`${label} === 'New cup'`);
    await delay(500);
    await click('#hub');
    await until(`document.querySelector('.cup-opening').checkVisibility()`);
    assert.equal(await text('.cup-text'), `A cup of 8 needs 8 songs. Your wheel has ${few.songs.length}.`);
  },
};

const goneAll = {
  name: 'wheel: everybody on it has left the catalogue',
  seconds: 12,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], names = ['Somebody Who Left', 'Another Who Left'], key = `${side.storage}.wheel.v1`;
    await visit(page, side, { [key]: wheelOf(names) });
    assert.deepEqual([(await text('.name')).trim(), await evaluate(label), await text('.which')], ['Nobody yet', 'Choose idols', 'My wheel']);
    await click('#hub');
    await until(sheet);
    assert.match(await text('.wheel-sheet fieldset'), /My wheelEmpty so far\. Press names below\./);
    await evaluate('document.querySelector(".wheel-names .name-btn").click()');
    await press(page, 'Close');
    await until(`${closed} && /^The one idol/.test(document.querySelector('.hint').textContent)`);
    assert.deepEqual((await evaluate(`JSON.parse(localStorage.getItem('${key}')).names`)).slice(0, 2), names, 'they come back with their artists');
    // The Cup has nobody to draw from it, and still a cup of the best known ones.
    await visit(page, side, { [key]: wheelOf(names) }, 'cup');
    const opening = `document.querySelector('.cup-opening')?.checkVisibility()`;
    await until(`${opening} || ${cupReady}`);
    if (await evaluate(opening)) await evaluate(`[...document.querySelectorAll('.cup-opening button')].find((n) => /Top 100/.test(n.textContent)).click()`);
    await until(cupReady);
    await click('.cup-more');
    await until('document.querySelector(".cup-sheet")?.open');
    await delay(300);
    assert.doesNotMatch(await text('.cup-sheet'), /undefined|NaN|null|did not load/);
    await click('.cup-start');
    await until(`${closed} && ${cupReady}`);
  },
};

const wander = {
  name: 'wheel: back and forward through the sheet, a spin and the page of an artist, and a change to dark on the way',
  seconds: 25,
  async run(page) {
    const { evaluate, until, click, text, checkShown } = page, side = SIDES[0], { artists } = await deckOf(side.id), names = artists.slice(3, 6).map((a) => a.name);
    const scheme = (value) => page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    const colours = () => evaluate(`[document.querySelector('.wheel-sheet'), document.querySelector('.wheel-names .name-btn')].map((n) => { const s = getComputedStyle(n); return s.backgroundColor + s.color; }).join()`);
    const at = (hash, shown) => until(`location.hash.startsWith('#${hash}') && ${shown}`), item = '!document.querySelector("#colItem").hidden';
    await scheme('light');
    await visit(page, side, { [`${side.storage}.wheel.v1`]: wheelOf(names), [`${side.storage}.collection.v1`]: { a: names, s: [] } });
    await click('.which');
    await until(sheet);
    const light = await colours();
    await scheme('dark');
    assert.notEqual(await colours(), light, 'the open sheet follows the system');
    await scan(page, 'the sheet after a change to dark');
    await press(page, 'Close');
    await click('#tab-collection');
    await until('document.querySelector("#colWon .card-open")');
    await click('#colWon .card-open');
    await at('collection=', item);
    await evaluate('history.back()');
    await at('collection', 'document.querySelector("#colItem").hidden');
    await evaluate('history.forward()');
    await at('collection=', item);
    await click('#tab-roulette');
    await at('roulette', 'document.querySelector(".which").checkVisibility()');
    await click('#hub');
    await until('__yt.some((one) => one.plays === 1 && !one.destroyed)');
    await checkShown('after the way there');
    await click('.which');
    await until(sheet);
    await evaluate('history.back()');
    await until('!location.hash.startsWith("#roulette")');
    await delay(200);
    assert.equal(await evaluate('[...document.querySelectorAll("dialog[open]")].length'), 0, 'no sheet is left over the page before');
    await evaluate('history.forward()');
    await at('roulette', '!document.querySelector("#roulette").hidden');
    await scheme('light');
    await click('.which');
    await until(sheet);
    assert.equal(await colours(), light);
    assert.match(await text('.wheel-sheet fieldset'), /My wheel3 idols, each with the same chance\./);
  },
};

const cupLeft = {
  name: 'wheel: a cup is drawn from what the dial of Spin has, unfinished only too',
  seconds: 20,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], { artists } = await deckOf(side.id), open = artists.slice(-10), done = artists.slice(0, -10), cards = { a: done.map((a) => a.name), s: done.flatMap((a) => a.songs) };
    // Nobody marked, and somebody marked who is finished: neither is what the dial has.
    for (const names of [[], done.slice(0, 9).map((a) => a.name)]) {
      await visit(page, side, { [`${side.storage}.wheel.v1`]: { v: 1, names, on: 'all', left: true }, [`${side.storage}.collection.v1`]: cards });
      assert.equal(await text('.which'), 'All idols, unfinished');
      await until(`document.querySelector('.name').textContent.trim() === '10 idols'`);
      await click('#tab-cup');
      await until(cupReady);
      await click('.cup-more');
      await until('document.querySelector(".cup-sheet [aria-label=From] [aria-pressed=true]")?.textContent === "All idols, unfinished"');
      for (const at of WINDOWS) {
        await page.size(at);
        await fits(page, `the sheet of the cup at ${at.join('x')}`);
        assert.ok(await evaluate(`[...document.querySelectorAll('.cup-sheet .choice-btn')].every((n) => n.offsetHeight < 50)`), `every choice on one line at ${at.join('x')}`);
      }
      await page.size(WINDOWS[0]);
      await press(page, 'Idols');
      assert.match(await text('.cup-why'), /^A cup of 16 needs 16 idols\. Your wheel has 10\.$/);
      await press(page, 'Draw 8 idols');
      await delay(300);
      const { codes } = await newest(page, side), theirs = new Set(open.map((a) => codeOf(a.name)));
      assert.ok(codes.length === 8 && codes.every((code) => theirs.has(code)), 'only idols of whom something is left');
    }
  },
};

const changed = {
  name: 'together: a pick that is taken back, and picks that are changed',
  seconds: 30,
  async run(page) {
    const { evaluate, until, later, click, text } = page, side = SIDES[0], { artists } = await deckOf(side.id);
    await visit(page, side, { [`${side.storage}.collection.v1`]: { a: [artists[0].name], s: [] } });
    await click('.which');
    await until(sheet);
    await press(page, 'Decide together');
    const open = 'document.querySelector(".together-sheet")?.open', rows = () => evaluate(`[...document.querySelectorAll('.picked li')].map((n) => [n.querySelector('input').placeholder, n.querySelector('b').textContent])`);
    const large = async (words) => { await until(`${closed} && document.querySelector('.name').textContent.trim() === ${JSON.stringify(words)}`); };
    const back = (at) => evaluate(`document.querySelectorAll('.picked li')[${at}].querySelector('.text-btn').click()`);
    const surprise = async (picked) => { await press(page, 'Surprise me'); await until(`[...document.querySelectorAll('.picked .text-btn')].length === ${picked}`); };
    await until(open);
    for (const n of [1, 2, 3]) await surprise(n);
    // The first person takes it back and does not pick again.
    await back(0);
    const [, two, three] = await rows();
    assert.deepEqual([two[0], three[0]], ['Person 2', 'Person 3']);
    await press(page, 'Everybody has picked');
    await large('2 picks');
    await page.motion('no-preference');
    await click('#hub');
    await until(`${label} === "Skip"`);
    const [over, won] = await later(60, `[document.querySelector('.over').textContent, document.querySelector('.said').textContent]`), who = won.startsWith(two[1]) ? 2 : 3;
    if (two[1] !== three[1]) assert.equal(over, `Picked by person ${who}`);
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await page.motion('reduce');
    // With a video: the sheet has everybody where they were, and what is changed there counts for the next spin.
    await click('.watch .another');
    await until(open);
    assert.deepEqual((await rows()).slice(1), [two, three]);
    await surprise(3);
    await press(page, 'Close');
    await until(closed);
    assert.deepEqual(await evaluate('[__yt.length, document.querySelector(".watch").checkVisibility()]'), [1, true], 'the video stays');
    await click('.watch .another');
    await until(open);
    const all = await rows();
    assert.equal(all.length, 3);
    await press(page, 'Everybody has picked');
    await large('3 picks');
    // On the dial: one more, then Close. It is on the dial, and there when the sheet opens again.
    await click('.change');
    await until(open);
    await surprise(4);
    const four = await rows();
    await press(page, 'Close');
    await large('4 picks');
    assert.equal(await evaluate(`[...document.querySelectorAll('.votes .on')].length`), 4);
    await click('.change');
    await until(open);
    assert.deepEqual(await rows(), four);
    // Taken back until one is left: no pick that was taken back can win.
    for (const at of [3, 2, 1]) await back(at);
    await page.key('Escape');
    await large('1 pick');
    assert.deepEqual([await text('.over'), await evaluate(label)], ['It takes two', 'Pick more']);
    for (const at of WINDOWS) { await page.size(at); await fits(page, `one pick at ${at.join('x')}`); }
    await page.size(WINDOWS[0]);
    await click('#hub');
    await until(open);
    assert.equal((await rows()).length, 1);
    await back(0);
    await press(page, 'Close');
    await large('No picks');
    await click('.leave');
    await large(`${artists.length} ${side.noun}s`);
  },
};

/** From here on a round follows a video by itself. */
const keepSpinning = async ({ click }) => { await click('#settingsOpen'); await click('#settings input[name=keep]'); await click('#settings [data-close]'); };

const during = {
  name: 'together: no pick can be taken back while the dial turns',
  seconds: 25,
  async run(page) {
    const { evaluate, until, click, text } = page, side = SIDES[0], { artists } = await deckOf(side.id);
    await visit(page, side, { [`${side.storage}.collection.v1`]: { a: [artists[0].name], s: [] } });
    await keepSpinning(page);
    await click('.which');
    await until(sheet);
    await press(page, 'Decide together');
    const open = 'document.querySelector(".together-sheet")?.open', back = () => evaluate(`document.querySelector('.picked .text-btn').click()`);
    await until(open);
    // Two that differ, so that the dial has something to decide.
    for (const [n, { name }] of artists.slice(0, 2).entries()) {
      await type(page, '.together-sheet .pick-search', name);
      await until(`document.querySelector('.pick-found .row')`);
      await evaluate(`document.querySelector('.pick-found .row').click()`);
      await until(`document.querySelectorAll('.picked .text-btn').length === ${n + 1}`);
    }
    await press(page, 'Everybody has picked');
    await until(`${closed} && ${label} === 'Spin'`);
    await page.motion('no-preference');
    const roomUnder = async () => { const rooms = []; for (const at of [WINDOWS[1], WINDOWS[0]]) { await page.size(at); rooms.push(await evaluate(`Math.round(document.querySelector('.name').getBoundingClientRect().top - document.querySelector('.votes').getBoundingClientRect().bottom)`)); } return rooms; }, before = await roomUnder();
    await page.shot('together-before-390x844');
    await evaluate(`document.querySelector('.change').focus()`);
    await click('#hub');
    await until(`${label} === "Stop"`);
    assert.deepEqual(await evaluate(`[document.querySelector('.change').checkVisibility(), document.activeElement.id, document.querySelectorAll('.votes li').length]`), [false, 'hub', 2], 'the picks stand, and there is no way to change them');
    assert.deepEqual(await roomUnder(), before, 'the list does not drop when the buttons go');
    for (const at of WINDOWS) { await page.size(at); await fits(page, `the dial turns at ${at.join('x')}`); await page.shot(`together-spin-${at.join('x')}`); }
    await page.size(WINDOWS[0]);
    await until(`document.querySelector('.votes.decided')`);
    assert.deepEqual(await roomUnder(), before, 'nor when it is decided');
    await page.shot('together-decided-390x844');
    await page.motion('reduce');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    // The video ends or fails while the sheet is open: the next spin waits, and has what stands in the sheet when it closes.
    await evaluate(`__emit('onError', 101)`);
    await click('.watch .another');
    await until(open);
    await evaluate('__due()');
    await delay(600);
    assert.deepEqual([await evaluate(label), await evaluate('document.querySelector(".watch").checkVisibility()')], ['Spin again', true], 'no spin behind the sheet');
    await back();
    await back();
    await press(page, 'Close');
    await until(`${closed} && document.querySelector('.name').textContent.trim() === 'No picks'`);
    await delay(600);
    assert.deepEqual([await evaluate(label), await evaluate('__yt.length')], ['Pick more', 1], 'nobody has a pick, so nothing plays');
    // The wheel is the same: who is taken off it in the sheet is not on the next spin.
    await click('.leave');
    await until(`${label} === 'Spin'`);
    await click('#hub');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    const last = artists.at(-1);
    await evaluate(`__emit('onError', 101)`);
    await click('.which');
    await until(sheet);
    await evaluate('__due()');
    await delay(600);
    assert.equal(await evaluate(label), 'Spin again', 'no spin behind the sheet of the wheel');
    await type(page, '.wheel-sheet .pick-search', last.name);
    await until(`document.querySelectorAll('.wheel-names button').length === 1`);
    await evaluate(`document.querySelector('.wheel-names button').click()`);
    await press(page, 'Close');
    await until('__yt.length === 3 && __yt[2].plays === 1');
    assert.ok(last.songs.includes(await evaluate('__yt[2].videoId')), 'it goes on by itself, with the wheel as it is now');
    // Switched off in Settings while it waited there.
    await evaluate(`__emit('onError', 101)`);
    await click('#settingsOpen');
    await evaluate('__due()');
    await click('#settings input[name=keep]');
    await click('#settings [data-close]');
    await delay(600);
    assert.deepEqual([await evaluate(label), await evaluate('__yt.length')], ['Spin again', 3], 'switched off is off');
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
    // what Spin has, until something else is chosen. The songs of the wheel may still have to come
    const loaded = 'document.querySelector(".cup-sheet [aria-label=From] button:last-child")?.getAttribute("aria-disabled") !== "true"';
    await until(loaded);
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
    await until(loaded);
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

export default [first, smallest, ...wheels, marking, watching, counts, unfinished, goneAll, wander, cup, cupAgain, cupSource, cupLeft, ...together, changed, during, pictures];
