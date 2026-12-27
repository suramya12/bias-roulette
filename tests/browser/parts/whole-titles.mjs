import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { bare } from '../../../pop/src/type.js';
import { cupsOf } from '../choices.mjs';
import { SIDES } from '../harness.mjs';

// The rows of the lists: a title and who it is by are whole, in every window, and at 200 percent (720 x 450 is 1440 x 900 then).
const WINDOWS = [[320, 640], [390, 844], [768, 1024], [568, 320], [844, 390], [720, 450], [1024, 768], [1440, 900]];
const json = JSON.stringify;
/** What is cut off, and what stands in a column so narrow that a title is a pile of words, though the list is wider. */
const CUT = `(() => {
  const all = [...document.querySelectorAll('#collection .row-text > *')].filter((node) => node.checkVisibility());
  const wrong = all.filter((node) => node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 1).map((node) => 'cut: ' + node.textContent + ' (' + Math.round(100 * node.clientHeight / node.scrollHeight) + ' %)');
  const narrow = all.filter((node) => node.matches('#colItem b') && node.clientWidth < 160 && node.clientWidth < node.closest('ol').clientWidth - 8).map((node) => node.clientWidth + ' px wide: ' + node.textContent);
  return { count: all.length, wrong: [...wrong, ...narrow].slice(0, 4) };
})()`;

export default SIDES.map(({ id, storage }) => ({
  name: `whole titles: the rows of the Collection, ${id}`,
  seconds: 15,
  async run({ evaluate, until, navigate, size }) {
    const { artists, songs } = collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool);
    const longest = (of) => songs.toSorted((a, b) => of(b).length - of(a).length), titles = longest((song) => bare(song.t)), makers = longest((song) => song.by ?? '');
    // The longest titles that somebody on the dial has, and the longest credit.
    const owners = [...new Set([titles, makers].flatMap((list) => list.slice(0, 40).flatMap((song) => artists.find((one) => one.songs.includes(song.id)) ?? []).slice(0, 2)))];
    assert.ok(owners.length > 1);
    const ranked = [...new Map([...titles.slice(0, 12), ...makers.slice(0, 12)].map((song) => [song.id, song])).values()];
    await navigate('');
    await evaluate(`localStorage.setItem('${storage}.collection.v1', ${json(json({ a: owners.map(({ name }) => name), s: [...new Set(owners.flatMap((one) => one.songs))] }))}); localStorage.setItem('${storage}.cup', ${json(cupsOf(ranked, 4))}); 0`);
    for (const { name, songs: { length } } of owners) {
      await navigate(`${id}/?whole=${encodeURIComponent(name)}#collection=a.${encodeURIComponent(name)}`);
      await until(`document.querySelectorAll('#colSongs .row').length === ${length}`);
      for (const at of WINDOWS) {
        await size(at);
        const { count, wrong } = await evaluate(CUT);
        assert.ok(count >= length);
        assert.deepEqual(wrong, [], `${name} at ${at.join(' x ')}`);
      }
    }
    // The ranking has the same rows.
    await navigate(`${id}/?whole#collection`);
    await until('document.querySelector("[data-show=r]")?.checkVisibility()');
    await evaluate('document.querySelector("[data-show=r]").click()');
    await until('document.querySelectorAll("#colRanking .row").length > 4');
    for (const at of WINDOWS) {
      await size(at);
      const { count, wrong } = await evaluate(CUT);
      assert.ok(count > 4);
      assert.deepEqual(wrong, [], `the ranking at ${at.join(' x ')}`);
    }
  },
}));
