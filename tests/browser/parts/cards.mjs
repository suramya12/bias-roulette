import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SIDES } from '../harness.mjs';

// A card without a photo: the name stands in its place, whole and inside, and the caption stays in its own column.
const LOOK = `(() => {
  document.querySelectorAll('#colWon .pic img').forEach((img) => img.dispatchEvent(new Event('error'))); // no photo came: every card has its name
  const wrong = [], cut = [], cards = [...document.querySelectorAll('#colWon .card')].filter((card) => card.querySelector('.pic.word'));
  const parts = (node) => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()]; };
  for (const card of cards) {
    const pic = card.querySelector('.pic'), box = pic.getBoundingClientRect(), own = card.getBoundingClientRect(), text = pic.textContent, inner = pic.querySelector('span') ?? pic, long = inner.className === 'cut';
    if (parts(pic).some((r) => r.top < box.top || r.left < box.left || r.right > box.right + 1) || (!long && inner.getBoundingClientRect().height > box.height - 15)) wrong.push('cut: ' + text);
    if (parseFloat(getComputedStyle(inner).fontSize) < 14) wrong.push('too small: ' + text);
    if (long) cut.push(text);
    // A word is broken when its first and its last letter are on two lines. Behind a hyphen a line may end, and a word of
    // twenty letters is wider than the smallest card.
    const walk = document.createTreeWalker(pic, NodeFilter.SHOW_TEXT), at = walk.nextNode();
    for (const { index, 0: word } of at.data.matchAll(/[^\\s-]+/g)) {
      const [first, last] = [index, index + word.length - 1].map((i) => { const range = document.createRange(); range.setStart(at, i); range.setEnd(at, i + 1); return range.getBoundingClientRect().top; });
      if (word.length < 20 && Math.abs(first - last) > 4) wrong.push('broken: ' + word);
    }
    for (const caption of card.querySelectorAll('strong, small')) if (parts(caption).some((r) => r.right > own.right + 1)) wrong.push('beside its column: ' + caption.textContent);
  }
  return { cards: cards.length, cut, read: cards.filter((card) => !card.querySelector('.pic').closest('[aria-hidden=true]')).length, wrong };
})()`;

export default SIDES.map(({ id, storage }) => ({
  name: `cards: names in the place of a photo, ${id}`,
  seconds: 12,
  async run({ evaluate, until, navigate, size }) {
    const { artists } = JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8'));
    // The names with the most letters and the ones with the longest words are the hardest.
    const word = (name) => Math.max(...name.split(/[\s-]/).map((one) => one.length)), names = artists.map((one) => one.name);
    const hardest = [...new Set([...[...names].sort((a, b) => b.length - a.length).slice(0, 36), ...[...names].sort((a, b) => word(b) - word(a)).slice(0, 36)])].slice(0, 60);
    await navigate(`${id}/#collection`);
    await until('document.querySelector("#colCount")?.textContent');
    await evaluate(`localStorage.setItem('${storage}.collection.v1', ${JSON.stringify(JSON.stringify({ a: hardest, s: [] }))})`);
    let cards = 0, cut = [];
    for (const window of [[320, 640], [390, 844], [844, 390], [768, 1024], [1440, 900]]) {
      await size(window);
      await navigate('');
      await navigate(`${id}/#collection`);
      await until(`document.querySelectorAll('#colWon .card').length === ${hardest.length}`);
      const seen = await evaluate(LOOK);
      ({ cards, cut } = seen);
      assert.equal(cards, hardest.length, `${id}: cards with a name`);
      assert.deepEqual(seen.wrong, [], `${id} at ${window.join(' x ')}`);
      assert.equal(seen.read, 0, 'a name is read once');
    }
    assert.ok(cut.length <= 3, `more than a few names end in dots: ${cut}`);
    return `${cards} names, ${cut.length} of them end in dots${cut.length ? `: ${cut.join('; ')}` : ''}`;
  },
}));
