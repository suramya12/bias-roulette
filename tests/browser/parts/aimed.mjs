import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible, ownerOf } from '../../../pop/src/deck.js';
import { SIDES, SIZES } from '../harness.mjs';

// A name that somebody came for, from a set or the Collection: the large button is the way to it.

const label = 'document.querySelector("#hubLabel")?.textContent', pointer = 'document.querySelector("#tuner")?.getAttribute("aria-valuetext")';
const json = JSON.stringify, take = 'document.querySelector(".take").checkVisibility()', hint = 'document.querySelector("#roulette .hint").textContent';
const bare = (name) => name.replace(/\s+\([^()]+\)$/, ''), word = (name) => Math.max(...bare(name).split(/[\s-]/).map((one) => one.length));
const fits = ({ name }, longest) => bare(name).length <= 20 && word(name) <= longest;
const all = Object.fromEntries(await Promise.all(SIDES.map(async ({ id }) => [id, collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool)])));
/** The words on the hub are inside it, and inside the window. */
const FITS = `(() => {
  const range = document.createRange(); range.selectNodeContents(document.querySelector('#hubLabel'));
  const box = document.querySelector('#hub').getBoundingClientRect(), r = box.width / 2, x = box.left + r, y = box.top + r;
  return [...range.getClientRects()].every((one) => one.left >= 0 && one.right <= innerWidth && one.top >= 0 && one.bottom <= innerHeight
    && [[one.left, one.top], [one.right, one.top]].every(([a, b]) => Math.hypot(a - x, b - y) <= r));
})()`;

const hubs = SIDES.map(({ id, storage }) => ({
  name: `aimed: the hub goes to the name somebody came for, ${id}`,
  seconds: 12,
  async run({ evaluate, until, navigate, click, key, size }) {
    const { artists, songs } = all[id], song = songs.findLast((one) => ownerOf(one, artists)?.songs.length > 1), owner = ownerOf(song, artists);
    const come = async (what, who, most = 14) => {
      await evaluate(`location.hash = ${json(`roulette=${encodeURIComponent(what)}`)}; 0`);
      await until(`${pointer} === ${json(who.name)} && /^Choose /.test(${label})`);
      const name = bare(who.name);
      assert.deepEqual(await evaluate(`[${label}, ${take}]`), [fits(who, most) ? `Choose ${name}` : 'Choose this one', false], 'one button, and it is the large one');
    };
    await navigate('');
    await evaluate(`localStorage.setItem('${storage}.round', 'one'); 0`);
    await navigate(`${id}/#roulette`);
    await until(`${label} === 'Spin'`);
    // The longest names that the hub says, in every window. On a phone on its side it says short words only.
    const longest = (most) => [(one) => bare(one.name).length, (one) => word(one.name)].flatMap((by) => artists.filter((one) => fits(one, most)).toSorted((a, b) => by(b) - by(a)).slice(0, 4));
    for (const at of [...SIZES, [320, 640], [768, 1024]]) {
      const most = at[1] < 500 ? 10 : 14;
      await size(at);
      for (const one of [...longest(most), artists.find((a) => !fits(a, most))].filter(Boolean)) {
        await come(`a.${one.name}`, one, most);
        assert.equal(await evaluate(FITS), true, `${at.join(' x ')}: ${await evaluate(label)}`);
      }
    }
    // Moved to another name, it is any spin again.
    await size([390, 844]);
    await come(`s.${song.id}`, owner);
    assert.ok((await evaluate(hint)).includes(bare(song.t)));
    await evaluate('document.querySelector("#tuner").focus()');
    await key('ArrowRight');
    await until(`${label} === 'Spin' && ${take}`);
    assert.equal(await evaluate(hint), '');
    // And with a press it goes to the name, and to one of their songs.
    await come(`s.${song.id}`, owner);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(owner.songs.includes(await evaluate('__yt[0].videoId')), 'one of theirs');
    await until(`${label} === 'Spin again'`);
  },
}));

export default [...hubs, {
  name: 'aimed: the picks of friends take the place of the name somebody came for',
  seconds: 10,
  async run({ evaluate, until, navigate, click, size }) {
    const press = (words) => evaluate(`[...document.querySelectorAll('dialog[open] button')].find((one) => one.checkVisibility() && one.textContent.trim() === ${json(words)}).click()`);
    const name = 'document.querySelector("#roulette .name").textContent';
    for (const at of [[390, 844], [1440, 900]]) {
      await size(at);
      await navigate('');
      await navigate('kpop/#roulette=a.IU');
      await until(`${label} === 'Choose IU'`);
      await click('#settingsOpen');
      await until('document.querySelector("#settingsBody button")?.checkVisibility()');
      await press('My wheel and Decide together');
      await until('document.querySelector(".wheel-sheet")?.open');
      await press('Decide together');
      await until('document.querySelector(".together-sheet")?.open');
      for (const [i, words] of ['Jungkook', 'LOVE DIVE'].entries()) {
        await evaluate(`(() => { const field = document.querySelector('.together-sheet .pick-search'); field.value = ${json(words)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await until(`document.querySelector('.together-sheet .pick-found .row')?.textContent.includes(${json(words)})`);
        await evaluate(`document.querySelector('.together-sheet .pick-found .row').click()`);
        await until(`document.querySelectorAll('.picked li').length === ${i + 1}`);
      }
      await press('Everybody has picked');
      await until(`!document.querySelector('dialog[open]') && document.querySelectorAll('.finalists.votes li').length === 2`);
      // The window changes too: the name is written again then. An exception in the page fails this part.
      for (const [w, h] of [at, [at[0], at[1] - 60], [at[1], at[0]], at]) {
        await size([w, h]);
        assert.deepEqual(await evaluate(`[${label}, ${name}]`), ['Spin', '2 picks'], `${w} x ${h}`);
      }
      await click('#hub');
      await until(`__yt.length === 1 && ${label} === 'Spin again'`);
    }
  },
}];
