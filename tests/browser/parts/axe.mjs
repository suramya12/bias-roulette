import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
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
    await until('document.querySelectorAll(".stat:not([hidden])").length === 4');
    await scan(page, 'home page');
    await click('#help');
    await scan(page, 'how to play');
    await click('#guide button');
    await click('#passportBar');
    await until('!!document.querySelector("dialog[open]")');
    await scan(page, 'Passport');
  },
}, ...SIDES.map((side) => ({
  name: `axe: ${side.id}`,
  seconds: 20, skip,
  async run(page) {
    const { until, navigate, click } = page;
    const deck = `#deck-${side.deck}`;
    await navigate(`${side.id}/#roulette`);
    await until(`document.querySelector('${deck} .spin')`);
    await scan(page, 'Roulette');
    await click(`${deck} .auto`);
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await scan(page, 'Roulette result');
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
    await scan(page, 'Top 100');
    await click('#pull');
    await until('__yt.length === 2 && __yt[1].plays === 1');
    await click('#tJump');
    await scan(page, 'Top 100 result and chart');
    await click('#openBinder');
    await scan(page, 'Collection');
    await click('#binderOwned');
    await click('#binderGrid .card-open');
    await scan(page, 'an artist in the Collection');
  },
}))];
