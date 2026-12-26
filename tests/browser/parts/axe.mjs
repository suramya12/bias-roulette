import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { dayOf } from '../../../src/daily.js';
import { cupsOf } from '../choices.mjs';
import { SIDES } from '../harness.mjs';

// Accessibility rules of axe-core on every screen a visitor can open, at phone and laptop size.
// It is the only development dependency: `npm ci` fetches it. Without it these parts say that they were skipped.

const file = new URL('../../../node_modules/axe-core/axe.min.js', import.meta.url);
const missing = await access(file).then(() => false, () => true);
if (missing && process.env.CI) throw new Error('axe-core is missing. Run npm ci first.');
const skip = missing && 'axe-core is not installed; run npm ci';

const scan = async ({ evaluate, size }, name) => {
  await evaluate(await readFile(file, 'utf8') + '; 0');
  for (const at of [[390, 844], [1440, 900]]) {
    await size(at);
    const found = await evaluate(`new Promise(requestAnimationFrame).then(() => axe.run(document, { resultTypes: ['violations'] })).then(({ violations }) => violations
      .filter(({ impact }) => ['serious', 'critical'].includes(impact))
      .map(({ impact, id, nodes }) => impact + ' ' + id + ': ' + nodes.slice(0, 4).map((node) => node.target.join(' ') + ' ' + node.html.slice(0, 120) + ' ' + (node.any[0]?.message ?? '')).join(' | ')))`);
    assert.deepEqual(found, [], `${name} at ${at.join('x')}`);
  }
  await size([390, 844]);
};

export default [{
  name: 'axe: home page',
  seconds: 10, skip,
  async run(page) {
    const { until, navigate, click } = page;
    await navigate('');
    await until('[...document.querySelectorAll(".band small")].every((node) => node.textContent)');
    await scan(page, 'home page');
    await click('#help');
    await scan(page, 'how to play');
  },
}, {
  name: "axe: today's cup and your ranking",
  seconds: 10, skip,
  async run(page) {
    const { evaluate, until, navigate } = page, songs = JSON.parse(await readFile(new URL('../../../anime/data/data.json', import.meta.url), 'utf8')).songs.filter((song) => song.o <= 24);
    const now = new Date(), yesterday = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12));
    await navigate('');
    await until('document.querySelector("#today a")');
    await evaluate(`localStorage.setItem('bias-roulette.daily.v1', '{"v":1,"done":["${dayOf(now)}","${yesterday}"],"cups":{}}'); localStorage.setItem('anime.cup', ${JSON.stringify(cupsOf(songs, 4))}); 0`);
    await navigate('?played');
    await until('document.querySelector("#today small")');
    await scan(page, 'home page with days in a row');
    await navigate('anime/#collection=ranking');
    await until('document.querySelectorAll("#colRanking li").length > 4');
    await scan(page, 'your ranking');
  },
}, ...SIDES.map((side) => ({
  name: `axe: ${side.id}`,
  seconds: 25, skip,
  async run(page) {
    const { evaluate, until, navigate, click, key } = page;
    await navigate(`${side.id}/#roulette`);
    await until('document.querySelector(".hint")?.textContent');
    await scan(page, 'Spin');
    await click('#musicOpen');
    await scan(page, 'the music sheet');
    await key('Escape');
    await click('#settingsOpen');
    await evaluate('document.querySelector("#credits").open = true');
    await scan(page, 'Settings');
    await key('Escape');
    // The dial turned to a name, and that artist with a photo or the titles. The result waits: __stay holds its timer.
    await evaluate('document.querySelector("#tuner").focus()');
    await key('ArrowRight');
    await scan(page, 'a name on the dial');
    await evaluate(`window.__timeout = window.setTimeout; window.setTimeout = (fn, ms, ...more) => (ms === 700 ? (window.__stay = fn, 0) : __timeout(fn, ms, ...more)); 0`);
    await click('.take');
    await until('window.__stay');
    await scan(page, 'an artist');
    await evaluate('window.setTimeout = __timeout; __stay()');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await scan(page, 'a video');
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    await scan(page, 'Top 100');
    await click('#hub');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    await scan(page, 'Top 100 result and chart');
    await click('#tab-collection');
    await scan(page, 'Collection');
    // Nobody is won here: a name that is chosen by hand is not a card.
    await evaluate(`fetch('data/data.json').then((r) => r.json()).then(({ artists }) => { location.hash = 'collection=' + encodeURIComponent('a.' + artists.find((a) => a.songs.length > 2).name); })`);
    await until('!document.querySelector("#colItem").hidden');
    await scan(page, 'an artist in the Collection');
    await click('#colBack');
    await click('[data-show=t]');
    await until('document.querySelector("#colSets .row")');
    await scan(page, 'the sets');
    await click('#colSets .row');
    await until('!document.querySelector("#colItem").hidden');
    await scan(page, 'a set');
    await click('#colBack');
    await click('[data-show=s]');
    await until('document.querySelector("#colWon .card-open")');
    await click('#colWon .card-open');
    await until('__yt.length === 3');
    await scan(page, 'a song in the Collection');
    // A showdown, with the first finalist drawn.
    await evaluate('localStorage.setItem("bias-roulette.spin", "quick")');
    await navigate(`${side.id}/?showdown#roulette`);
    await until('location.search === "?showdown" && document.querySelector(".hint")?.textContent');
    await click('#hub');
    await until('document.querySelectorAll(".finalists li:not(.empty)").length === 1 && document.querySelector("#hubLabel").textContent === "Spin"');
    await scan(page, 'a showdown');
    await evaluate(`fetch('data/data.json').then((r) => r.json()).then(({ artists }) => { location.hash = 'roulette=' + encodeURIComponent('a.' + artists.find((a) => a.main ?? a.deck === 'stars').name); })`);
    await until('document.querySelector("#roulette dialog").open');
    await scan(page, 'the question before a showdown ends');
  },
}))];
