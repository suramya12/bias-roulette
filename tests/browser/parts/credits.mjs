import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { codeOf } from '../../../pop/src/cup/link.js';
import { createCup } from '../../../pop/src/cup/rules.js';
import { writeCups } from '../../../pop/src/cup/store.js';

// A cup of artists: whose photo it is stands beside the photo, whole wherever there is room for it.
const LOOK = `[...document.querySelectorAll('.cup-side')].map((side) => {
  const from = side.querySelector('.cup-from'), link = from.querySelector('a') ?? from, foot = side.querySelector('.cup-foot').getBoundingClientRect();
  const credit = side.querySelector('.credit').getBoundingClientRect(), play = side.querySelector('.cup-play').getBoundingClientRect();
  const range = document.createRange(); range.selectNodeContents(from);
  return { text: from.textContent, cut: from.scrollHeight > from.clientHeight + 2 || link.scrollWidth > link.clientWidth + 1 && getComputedStyle(link).display !== 'inline',
    free: Math.round(credit.top - play.bottom), over: Math.round(credit.bottom - Math.max(foot.bottom, side.querySelector('.cup-picture').getBoundingClientRect().bottom)), wide: [...range.getClientRects()].some((r) => r.right > innerWidth) };
})`;

export default [['pop', 'encore'], ['bollywood', 'bolly'], ['kpop', 'kpop']].map(([side, storage]) => ({
  name: `credits: whose photo it is, in a cup of artists, ${side}`,
  seconds: 12,
  async run({ evaluate, until, navigate, size }) {
    const file = async (name) => JSON.parse(await readFile(new URL(`../../../${side}/data/${name}.json`, import.meta.url), 'utf8'));
    const { artists } = await file('data'), portraits = await file('portraits'), known = new Set(artists.map((one) => one.name));
    const weights = JSON.parse(await readFile(new URL('../../../data/photo-weights.json', import.meta.url), 'utf8')); // a heavy photo comes later, with its credit
    const longest = Object.entries(portraits.portraits ?? portraits).filter(([name, p]) => p && !p.mv && known.has(name) && weights[p.file]).sort(([, a], [, b]) => b.author.length - a.author.length).map(([name]) => name).slice(0, 8);
    const cup = createCup(longest.map((name) => codeOf(name)));
    let cut = 0; // a line is 18 px, and some distance to "Play" stays
    for (const window of [[390, 844], [412, 915], [320, 640], [844, 390]]) for (let k = 0; k < 4; k++) {
      await size(window);
      await navigate('');
      await until('document.querySelectorAll(".band").length === 4');
      await evaluate(`localStorage.setItem('${storage}.cup', ${JSON.stringify(writeCups([{ kind: 'artist', cup: { ...cup, picks: [0, 0, 0, 0].slice(0, k) } }]))})`);
      await navigate(`${side}/#cup`);
      await until('document.querySelectorAll(".cup-pair .credit").length === 2');
      for (const { text, cut: short, free, over, wide } of await evaluate(LOOK)) {
        const where = `${side} ${window.join(' x ')}: ${text}`;
        assert.ok(!short || free < 27, `${where}: cut, with ${free} px free above it`);
        assert.ok(over <= 1 && (short || !wide), `${where}: ${over} px under its picture`);
        cut += short;
      }
    }
    return `${cut} of 32 cut, where there was no room`;
  },
}));
