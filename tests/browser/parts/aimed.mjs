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

export default SIDES.map(({ id, storage }) => ({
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
