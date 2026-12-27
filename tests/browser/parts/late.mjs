import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { codeOf } from '../../../pop/src/cup/link.js';
import { choose, createCup, isDone, result } from '../../../pop/src/cup/rules.js';
import { keyOf, writeCups } from '../../../pop/src/cup/store.js';
import { DECKS, collectible, ownerOf } from '../../../pop/src/deck.js';
import { dayOf, sideOf } from '../../../src/daily.js';
import { cupsOf } from '../choices.mjs';
import { SIDES } from '../harness.mjs';

// Today's cup, the ranking and the sets on the published site, where the songs come in parts (pop/src/load.js): before the
// parts are there, when they are slow, and when they do not come at all.

export const skip = process.argv.includes('--built') ? undefined : 'only the built site has its songs in parts';
export const data = Object.fromEntries(await Promise.all(SIDES.map(async ({ id }) => [id, collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool)])));
const { sets } = JSON.parse(await readFile(new URL('../../../data/sets.json', import.meta.url), 'utf8'));
export const storageOf = Object.fromEntries(SIDES.map(({ id, storage }) => [id, storage])), json = JSON.stringify;

/** From now on requests for these parts fail (__broken), or wait until __release() (__slow). __asked: every part that was asked for. */
export async function parts(page, { broken = '', slow = '' }) {
  if (page.parts) await page.cdp('Page.removeScriptToEvaluateOnNewDocument', page.parts);
  page.parts = await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{
  const real = window.fetch, held = [];
  window.__asked = []; window.__broken = ${json(broken)}; window.__slow = ${json(slow)};
  window.__release = () => { window.__slow = ''; held.splice(0).forEach((go) => go()); };
  const is = (path, what) => what && new RegExp('/data/(' + what + ')\\\\b').test(path);
  window.fetch = (url, options) => {
    const path = new URL(url, location.href).pathname;
    if (/\\/data\\//.test(path)) __asked.push(path.replace(/.*\\/data\\//, ''));
    if (is(path, __broken)) return Promise.reject(new TypeError('Failed to fetch'));
    return is(path, __slow) ? new Promise((done) => held.push(done)).then(() => real(url, options)) : real(url, options);
  };
}` });
}
export const REST = 'songs|photos|artists|data|portraits';
let load = 0;
export async function go({ navigate, until }, address, ready) {
  const [path, hash = ''] = address.split('#'), mark = `?late${++load}`;
  await navigate(`${path}${mark}${hash && `#${hash}`}`);
  await until(`location.search === '${mark}' && (${ready})`);
}
export const store = (page, values) => page.evaluate(`for (const [key, value] of Object.entries(${json(values)})) localStorage.setItem(key, value); 0`);
const home = '!!document.querySelector("#today:not([hidden]) a")', hub = 'document.querySelector("#hubLabel").textContent', large = 'document.querySelector(".cup-opening .cup-large")?.textContent';
const over = '!!document.querySelector(".cup-result h2")?.getClientRects().length';
const cupIn = (side) => `JSON.parse(localStorage.getItem('${storageOf[side]}.cup')).cups[0]`;
/** The first song always wins. */
const playOut = (cup) => { while (!isDone(cup)) cup = choose(cup, 0); return cup; };

export default [{
  name: 'late: a first visit straight to today’s cup needs no part but the first, to the end and to the picture', seconds: 8, skip,
  async run(page) {
    const { evaluate, until, click } = page, side = sideOf(dayOf());
    await parts(page, { broken: REST });
    await go(page, `${side}/#cup=today`, 'document.querySelectorAll(".cup-pair .cup-sleeve strong").length === 2');
    for (let n = 0; n < 7; n++) await until(`(() => { const n = () => ${cupIn(side)}.picks.length; if (n() === ${n} && !document.querySelector('.won')) document.querySelector('.cup-pair .cup-sleeve').click(); return n() === ${n + 1}; })()`);
    await until(over);
    assert.equal(await evaluate('document.querySelector(".cup-over").textContent'), 'Today’s champion');
    await evaluate('{ window.__saved = null; HTMLAnchorElement.prototype.click = function () { window.__saved = this.download; }; }');
    await click('.cup-save');
    await until('window.__saved');
    assert.equal(await evaluate('document.querySelector(".cup-said").textContent'), 'Picture saved.');
    assert.deepEqual((await evaluate('__asked')).filter((name) => !name.startsWith('start.') && name !== 'sets.json'), [], 'no other part was asked for');
    // The choices are not enough for a ranking, and the Collection does not ask for every song to find that out.
    await click('#tab-collection');
    await until('!!document.querySelector("#colMissing")?.childElementCount');
    assert.deepEqual(await evaluate('[document.querySelector("[data-show=r]").hidden, __asked.some((name) => name.startsWith("songs"))]'), [true, false]);
  },
}, {
  name: 'late: today’s cup from before a data update waits for its songs, and keeps the name of its champion', seconds: 10, skip,
  async run(page) {
    const { evaluate, until, click } = page, day = dayOf(), side = sideOf(day), deep = data[side].songs.filter((song) => song.o > 100).slice(0, 8);
    const cup = playOut(createCup(deep.map((song) => codeOf(song.id)))), champion = deep[result(cup).champion].t, key = keyOf({ kind: 'song', cup });
    await go(page, '', home);
    await store(page, { [`${storageOf[side]}.cup`]: writeCups([{ kind: 'song', cup, by: null, friend: null }]), 'bias-roulette.daily.v1': json({ v: 1, done: [day], cups: { [day]: { side, cup: key, champion } } }) });
    await parts(page, { broken: REST });
    await go(page, `${side}/#cup=today`, `${large} === 'This cup did not load'`);
    assert.equal(await evaluate(hub), 'Try again');
    const kept = `JSON.parse(localStorage.getItem('bias-roulette.daily.v1')).cups['${day}'].champion`;
    assert.equal(await evaluate(kept), champion, 'the home page still has the name');
    // To another mode and back: it is asked for again, and says so again.
    await click('#tab-top100');
    await until('document.querySelector("#chart li")');
    await click('#tab-cup');
    await until(`${large} === 'This cup did not load' && ${hub} === 'Try again'`);
    await evaluate('window.__broken = ""; 0');
    await click('#hub');
    await until(over);
    assert.equal(await evaluate('document.querySelector(".cup-over").textContent'), 'Today’s champion');
    assert.equal(await evaluate('document.querySelector(".cup-large").textContent.length > 0 && !document.querySelector(".cup-result").textContent.includes("No longer in the deck")'), true);
    assert.equal(await evaluate(kept), champion);
  },
}, {
  name: 'late: a cup that is on its way is not left standing when the visitor goes back to theirs', seconds: 6, skip,
  async run(page) {
    const { evaluate, until } = page, pair = '[...document.querySelectorAll(".cup-pair .cup-sleeve strong")].map((node) => node.textContent).join()';
    const deep = data.pop.songs.filter((song) => song.o > 100).slice(0, 8), shown = '!!document.querySelector(".cup-stage")?.getClientRects().length';
    await parts(page, { slow: REST });
    await go(page, 'pop/#cup', shown);
    const mine = await evaluate(pair);
    await evaluate(`location.hash = 'cup=${keyOf({ kind: 'song', cup: createCup(deep.map((song) => codeOf(song.id))) })}'; 0`);
    await until(`${large} === 'Getting the cup'`);
    await evaluate('history.back()');
    await until(`${shown} && ${pair} === ${json(mine)}`);
    await evaluate('__release()');
    assert.equal(await page.later(600, `${shown} && ${pair} === ${json(mine)}`), true, 'and the other one does not come after all');
  },
}, {
  name: 'late: the Collection does not go on saying that the songs did not load', seconds: 10, skip,
  async run(page) {
    const { evaluate, until, click } = page, side = SIDES[0], mine = data.kpop.songs.slice(-3).map((song) => song.id);
    const cards = 'document.querySelectorAll("#colWon li").length', note = 'document.querySelector("#colNote")', lost = `${note}?.checkVisibility() && /^The songs did not load/.test(${note}.textContent)`;
    await go(page, '', home);
    await store(page, { [`${side.storage}.collection.v1`]: json({ a: [data.kpop.artists[0].name], s: mine }) });
    for (const [how, leave, comeBack] of [
      ['from another mode', () => click('#tab-roulette'), () => click('#tab-collection')],
      ['from another list', () => click('[data-show=a]'), () => click('[data-show=s]')],
      ['with the word itself', () => {}, () => click('[data-show=s]')],
    ]) {
      await parts(page, { broken: REST });
      await go(page, 'kpop/#collection=songs', lost);
      await leave();
      await evaluate('window.__broken = ""; 0');
      await comeBack();
      await until(`${cards} === 3 && !${note}.checkVisibility()`, 4000).catch((error) => { throw new Error(`${how}: ${error.message}`); });
    }
  },
}, {
  name: 'late: the ranking of songs from the Top 100 is there at once, and any other says what it waits for', seconds: 12, skip,
  async run(page) {
    const { evaluate, until, click } = page, side = SIDES[1], best = data.pop.songs.filter((song) => song.o <= 100).slice(0, 24), more = [...best.slice(0, 20), ...data.pop.songs.filter((song) => song.o > 100).slice(0, 4)];
    const rows = 'document.querySelectorAll("#colRanking li").length', note = 'document.querySelector("#colNote")?.textContent', songsAsked = '__asked.filter((name) => name.startsWith("songs")).length';
    await go(page, '', home);
    await store(page, { [`${side.storage}.cup`]: cupsOf(best, 4) });
    await parts(page, { broken: REST });
    await go(page, 'pop/#collection=ranking', `${rows} > 4`);
    assert.equal(await evaluate(songsAsked), 0, 'nothing is fetched for it');
    const count = +(await page.text('#colCount')), listed = await evaluate(rows);
    assert.ok(count >= listed && count <= 24, `${count} counted, ${listed} listed`);

    // Some of the songs are further down. The word is there, and the list says what is missing.
    await store(page, { [`${side.storage}.cup`]: cupsOf(more, 4) });
    await go(page, 'pop/#collection', 'document.querySelector("[data-show=r]")?.hidden === false');
    assert.equal(await evaluate(songsAsked), 0, 'not before somebody opens it');
    await click('[data-show=r]');
    await until(`/^The songs did not load\\. Check the connection, then try again/.test(${note})`);
    assert.deepEqual(await evaluate(`[${rows}, document.querySelector('[data-show=r]').getAttribute('aria-pressed'), location.hash]`), [0, 'true', '#collection=ranking']);
    // They come for another part of the page, here a song by its address: the list knows it without being asked again.
    await evaluate('window.__broken = ""; 0');
    await evaluate(`location.hash = 'collection=s.${more.at(-1).id}'; 0`);
    await until('document.querySelector("#colItem").hidden === false');
    await evaluate('history.back()');
    await until(`${rows} > 4`);
    // "try again", with a slow answer.
    await parts(page, { broken: REST });
    await go(page, 'pop/#collection=ranking', `/try again/.test(${note})`);
    await evaluate('window.__broken = ""; window.__slow = "songs"; 0');
    await evaluate('document.querySelector("#colNote button").click()');
    await until(`${note} === 'Getting the songs'`);
    await evaluate('__release()');
    await until(`${rows} > 4`);
    assert.match(await evaluate(note), /^Made from your 60 choices in cups/);
    assert.equal(await evaluate('[...document.querySelectorAll("#colRanking b, #colRanking span")].some((node) => /undefined|null/.test(node.textContent))'), false);
    // The same from the address, with every part slow.
    await parts(page, { slow: REST });
    await go(page, 'pop/#collection=ranking', `${note} === 'Getting the songs'`);
    await evaluate('__release()');
    await until(`${rows} > 4`);
  },
}, {
  name: 'late: a missing song of a set leads to its artist before their file is there, and when it never comes', seconds: 12, skip,
  async run(page) {
    const { evaluate, until, click } = page, artists = data.kpop.artists;
    const at = (id) => { const song = data.kpop.songs.find((one) => one.id === id), owner = song && ownerOf(song, artists); return owner && { song, owner }; };
    const set = sets.find((one) => one.side === 'kpop' && one.items.every(({ id }) => at(id))), { song, owner } = at(set.items.at(-1).id);
    const press = async () => {
      await until('document.querySelector("#colItem")?.hidden === false');
      await evaluate(`[...document.querySelectorAll('#colRest .name-btn')].find((node) => node.textContent.startsWith(${json(song.t.split(' (')[0])})).click()`);
      await until(`!document.querySelector('#roulette').hidden && document.querySelector('.take').checkVisibility()`);
      assert.equal(await evaluate('document.querySelector("#tuner").getAttribute("aria-valuetext")'), owner.name);
      assert.match(await evaluate('document.querySelector(".hint").textContent'), /is one of (their|its) \d+ songs\.$|is (their|its) one song\.$/);
    };
    // Slow: every song is here since the set was opened, and theirs are among them. Nothing waits for the file.
    await parts(page, { slow: 'artists' });
    await go(page, `kpop/#collection=${encodeURIComponent(`t.${set.id}`)}`, 'document.querySelector("#colItem")?.hidden === false');
    await press();
    await click('.take');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(owner.songs.includes(await evaluate('__yt[0].videoId')), 'one of theirs');
    // Never.
    await evaluate('localStorage.clear()'); // the song that played may have been the missing one
    await parts(page, { broken: 'artists' });
    await go(page, `kpop/#collection=${encodeURIComponent(`t.${set.id}`)}`, 'document.querySelector("#colItem")?.hidden === false');
    await press();
    await click('.take');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    // Nothing comes: the set does not open, says why, and the list of sets is there.
    await parts(page, { broken: REST });
    const far = sets.find((one) => one.side === 'kpop' && one.items.some(({ id }) => at(id)?.song.o > 100));
    if (!far) return;
    await go(page, 'kpop/#collection=sets', 'document.querySelectorAll("#colSets li").length > 0');
    await click(`#colSets [data-open="${far.id}"]`);
    await until('[...document.querySelectorAll(".toast")].some((node) => node.textContent.startsWith("The songs did not load."))');
    assert.equal(await evaluate('document.querySelector("#colItem").hidden'), true);
    await evaluate('window.__broken = ""; 0');
    await click(`#colSets [data-open="${far.id}"]`);
    await until('document.querySelectorAll("#colRest .name-btn").length > 3');
  },
}];
