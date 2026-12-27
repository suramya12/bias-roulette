import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { bare } from '../../../pop/src/type.js';
import { SIDES } from '../harness.mjs';

// Under the video stands whom the dial landed on, also when the song is credited to a group, a film or somebody else; and in
// a round of friends who picked it.
const label = 'document.querySelector("#hubLabel")?.textContent';
const LINES = `[...document.querySelectorAll('.watch :is(.whose, .by)')].filter((node) => node.checkVisibility()).map((node) => node.textContent)`;
const seen = `[...document.querySelectorAll('.watch-text > *')].filter((node) => node.checkVisibility()).every((node) => { const box = document.querySelector('#roulette').getBoundingClientRect(); return node.getBoundingClientRect().bottom <= box.bottom + 1; })`;
const WINDOWS = [[390, 844], [320, 568], [844, 390], [768, 1024], [1440, 900]];

const landed = SIDES.map((side) => ({
  name: `whose: a spin says whom it landed on, ${side.id}`,
  seconds: 12,
  async run({ evaluate, until, navigate, click, size }) {
    const { artists, songs } = collectible(JSON.parse(await readFile(new URL(`../../../${side.id}/data/data.json`, import.meta.url), 'utf8')), DECKS[side.id].pool);
    const credit = new Map(songs.map((song) => [song.id, song.by ?? '']));
    // Three whose songs are credited to somebody else, and the one with the longest name of all.
    const others = artists.filter((one) => one.songs.every((id) => credit.has(id) && !credit.get(id).includes(bare(one.name))));
    assert.ok(others.length > 2 || side.id === 'pop', `${side.id}: nobody to try`); // on Pop everybody has a song of their own
    const tried = [...others.slice(0, 3), [...artists].sort((a, b) => b.name.length - a.name.length)[0]];
    for (const { name } of tried) {
      await navigate('');
      await until('document.querySelectorAll(".band").length === 4');
      await evaluate(`localStorage.setItem('${side.storage}.wheel.v1', ${JSON.stringify(JSON.stringify({ v: 1, names: [name], on: 'mine', left: false }))})`);
      await size(WINDOWS[0]);
      await navigate(`${side.id}/#roulette`);
      await until('document.querySelector(".hint")?.textContent');
      await click('#hub');
      await until(`__yt.length === 1 && ${label} === 'Spin again'`);
      for (const at of WINDOWS) {
        await size(at);
        const lines = await evaluate(LINES), text = lines.join(' | ').toLowerCase(), wanted = bare(name).toLowerCase();
        assert.ok(text.includes(wanted), `${name} at ${at.join(' x ')}: ${text}`);
        assert.equal(text.split(wanted).length, 2, `once, at ${at.join(' x ')}: ${text}`);
        assert.equal(await evaluate(seen), true, `${name} at ${at.join(' x ')}: all of it is in sight`);
      }
    }
    return tried.map(({ name }) => name).join(', ');
  },
}));

export default [...landed, {
  name: 'whose: a title is not small while there is room below',
  seconds: 10,
  async run({ evaluate, until, navigate, click, size }) {
    for (const at of [[390, 844], [412, 915], [768, 1024]]) {
      await size(at);
      await navigate('');
      await navigate('bollywood/#roulette');
      await until('document.querySelector(".hint")?.textContent');
      await click('#hub');
      await until(`__yt.length === 1 && ${label} === 'Spin again'`);
      const small = await evaluate(`(async () => {
        const [{ writeWatch, fitWatch }, data] = await Promise.all([import('/pop/src/watch.js'), fetch('data/data.json').then((r) => r.json())]);
        const section = document.querySelector('#roulette'), known = new Map(data.songs.map((song) => [song.id, song])), small = [];
        for (const star of data.artists) for (const song of star.songs.slice(0, 6).map((id) => known.get(id))) {
          writeWatch(section, { song, model: { title: song.t, by: song.film + ' · ' + song.year, detail: song.singers.join(' · ') }, isNew: true, star: star.name, another: 'Another ' + star.name + ' song' });
          fitWatch(section);
          const free = section.getBoundingClientRect().bottom - Math.max(...[...section.querySelectorAll('.watch-text :is(h2, p, button)')].filter((node) => node.checkVisibility()).map((node) => node.getBoundingClientRect().bottom));
          if (parseFloat(getComputedStyle(section.querySelector('.watch h2')).fontSize) <= 20 && free > 60) small.push(song.t + ': ' + Math.round(free) + ' px free');
        }
        return small;
      })()`);
      assert.deepEqual(small.slice(0, 4), [], `${at.join(' x ')}: ${small.length} small titles`);
    }
  },
}, {
  name: 'whose: friends see whose pick won, as long as the video is there',
  seconds: 10,
  async run({ evaluate, until, navigate, click, size }) {
    const press = (words) => evaluate(`[...document.querySelectorAll('dialog[open] button')].find((one) => one.checkVisibility() && one.textContent.trim() === ${JSON.stringify(words)}).click()`);
    await navigate('kpop/#roulette');
    await until('document.querySelector(".hint")?.textContent');
    await evaluate(`localStorage.setItem('kpop.collection.v1', '{"a":["IU"],"s":[]}')`);
    await navigate('');
    await navigate('kpop/#roulette');
    await until('document.querySelector(".which")?.checkVisibility()');
    await click('.which');
    await until('document.querySelector(".wheel-sheet")?.open');
    await press('Decide together');
    await until('document.querySelector(".together-sheet")?.open');
    // One names a person, whose songs are credited to a group, the other one a song.
    const find = async (words, count) => {
      await evaluate(`(() => { const field = document.querySelector('.together-sheet .pick-search'); field.value = ${JSON.stringify(words)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await until(`document.querySelector('.together-sheet .pick-found .row')?.textContent.includes(${JSON.stringify(words)})`);
      await evaluate(`document.querySelector('.together-sheet .pick-found .row').click()`);
      await until(`document.querySelectorAll('.picked li').length === ${count}`);
    };
    await find('Jungkook', 1);
    await find('LOVE DIVE', 2);
    await evaluate(`(() => { const field = document.querySelector('.together-sheet .pick-name'); field.value = 'Ana'; field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await press('Everybody has picked');
    const won = new Set();
    for (let round = 1; round <= 12 && won.size < 2; round++) {
      await until(`!document.querySelector('dialog[open]') && document.querySelector('#hub').getAttribute('aria-disabled') !== 'true'`);
      await click('#hub');
      await until(`__yt.length === ${round} && ${label} === 'Spin again'`);
      const line = (await evaluate(LINES))[0], ana = line.includes('Ana');
      assert.match(line, ana ? /^(Jungkook, p|P)icked by Ana$/ : /^Picked by person 2$/);
      won.add(ana);
      if (round === 1) for (const at of WINDOWS) { await size(at); assert.match((await evaluate(LINES)).join(), /[Pp]icked by (Ana|person 2)/, at.join(' x ')); assert.equal(await evaluate(seen), true, at.join(' x ')); }
      await size(WINDOWS[0]);
    }
    assert.equal(won.size, 2, 'both were seen to win');
  },
}];
