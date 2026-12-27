import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible, ownerOf } from '../../../pop/src/deck.js';
import { SIDES } from '../harness.mjs';

// "Last time" on the home page, with the longest titles and names there are: whole or left out, never cut, never narrower than
// the others, and clear of the ticks on both sides.

const SIZES = [[320, 568], [320, 640], [360, 740], [390, 844], [768, 1024], [568, 320], [667, 375], [844, 390], [932, 430], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]];
const bare = (name) => name.replace(/\s+\([^()]+\)$/, ''), word = (text) => Math.max(...text.split(' ').map((one) => one.length));
const worst = Object.fromEntries(await Promise.all(SIDES.map(async ({ id, storage }) => {
  const { artists, songs } = collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool);
  const all = songs.map((song) => ({ song: bare(song.t), artist: bare(ownerOf(song, artists)?.name ?? song.by) })), most = (by, n) => all.toSorted((a, b) => by(b) - by(a)).slice(0, n);
  return [storage, [...most(({ song }) => song.length, 5), ...most(({ song }) => word(song), 5), ...most(({ artist }) => artist.length, 4), ...most(({ song }) => -Math.abs(song.length - 24), 5), ...most(({ song }) => -song.length, 1)]];
})));
const LOOK = `(() => {
  const wrong = [], side = document.documentElement.classList.contains('side'), range = document.createRange();
  for (const band of document.querySelectorAll('.band')) {
    const ring = band.getBoundingClientRect(), R = ring.width / 2, x0 = ring.x + R, y0 = ring.y + R, long = parseFloat(band.querySelector('circle').getAttribute('stroke-width'));
    const next = band.nextElementSibling?.getBoundingClientRect(), r = next && next.width / 2, say = (what, node) => wrong.push(band.querySelector('b').textContent + ', "' + node.textContent + '" ' + what);
    let lines = 0;
    for (const node of band.querySelectorAll('small, small > span')) {
      if (node.classList.contains('sr-only') || !node.checkVisibility() || node.offsetWidth <= 1) continue;
      const style = getComputedStyle(node);
      if (style.display !== 'inline' && node.scrollWidth > node.clientWidth + 1) say('is cut', node);
      if (style.fontStretch !== '100%') say('is narrower', node);
      if (node.localName === 'small') { lines = Math.round(node.offsetHeight / parseFloat(style.lineHeight)); continue; }
      for (const text of [...node.childNodes].filter((one) => one.nodeType === 3 || !one.classList.contains('sr-only'))) {
        range.selectNodeContents(text);
        for (const box of range.getClientRects()) {
          if (box.width < 2) continue;
          if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) say('is outside', node);
          for (const [x, y] of [[box.left, box.top + 4], [box.right, box.top + 4], [box.left, box.bottom - 4], [box.right, box.bottom - 4]]) {
            if (Math.hypot(x - x0, y - y0) > R - long - 1) say('is on the ticks of its ring', node);
            if (next && Math.hypot(x - next.x - r, y - next.y - r) < r + 2) say('reaches the next ring', node);
          }
        }
      }
    }
    if (side && lines > 3) wrong.push(band.querySelector('b').textContent + ': ' + lines + ' lines');
    if (!lines || !band.querySelector('small').innerText.trim()) wrong.push(band.querySelector('b').textContent + ' says nothing');
  }
  return [...new Set(wrong)];
})()`;

export default [{
  name: 'home: the last song is whole or left out, and clear of the dials',
  seconds: 12,
  async run({ evaluate, until, navigate, size }) {
    await navigate('');
    await until('[...document.querySelectorAll(".band small")].filter((node) => node.textContent).length === 4');
    await evaluate('document.fonts.ready.then(() => true)');
    for (const at of SIZES) {
      await size(at);
      await until(`innerWidth === ${at[0]} && innerHeight === ${at[1]}`);
      for (let i = 0; i < worst.kpop.length; i++) {
        const now = Object.fromEntries(Object.entries(worst).map(([storage, list]) => [`${storage}.last`, JSON.stringify(list[i])]));
        await evaluate(`for (const [key, value] of Object.entries(${JSON.stringify(now)})) localStorage.setItem(key, value); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); 0`);
        assert.deepEqual(await evaluate(LOOK), [], `${at.join(' x ')}: ${JSON.stringify(now)}`);
      }
    }
  },
}];
