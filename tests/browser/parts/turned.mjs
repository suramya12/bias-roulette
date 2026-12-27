import assert from 'node:assert/strict';

// The page of somebody without a photo is a poster of song titles, set for one size of box. The window can change under it.
const FIT = `(() => {
  const box = document.querySelector('.col-show .picture-box').getBoundingClientRect(), list = document.querySelector('.col-show .poster');
  const all = [...list.querySelectorAll('li')].flatMap((li) => { const range = document.createRange(); range.selectNodeContents(li); return [...range.getClientRects()]; });
  return { count: all.length, outside: all.filter((r) => r.right > box.right + 1 || r.left < box.left - 1 || r.top < box.top - 8 || (r.bottom > box.bottom + 8 && !list.classList.contains('more'))).length,
    html: list.outerHTML.replace(/ class="[^"]*"/g, ''), w: Math.round(box.width), h: Math.round(box.height) };
})()`;

export default [{
  name: 'turned: a poster in the Collection follows the window',
  seconds: 8,
  async run({ evaluate, until, navigate, size, click }) {
    const show = 'anime/#collection=a.' + encodeURIComponent('Naruto Shippuden');
    for (const [from, to] of [[[768, 1024], [1024, 768]], [[390, 844], [844, 390]], [[844, 390], [390, 844]], [[1440, 900], [390, 844]]]) {
      const look = async () => { await until('document.querySelector(".col-show .poster li")'); return evaluate(FIT); };
      await size(to);
      await navigate(''); await navigate(show);
      const fresh = await look();
      await size(from);
      await navigate(''); await navigate(show);
      await look();
      await size(to);
      const how = `${from.join(' x ')} to ${to.join(' x ')}`, turned = await look();
      assert.deepEqual(turned, fresh, `${how}: the same as a page that was opened in this window`);
      assert.equal(turned.outside, 0, how);
      // Turned while another mode was on screen.
      await click('#tab-roulette');
      await size(from);
      await click('#tab-collection');
      assert.equal((await look()).outside, 0, `${how}, and back while Spin was there`);
    }
  },
}];
