import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// Under a video the type is as large as it is meant, as long as space between the lines, and a little of the height of a video
// beside the dial, make room for all of them. And the edge does not go through the words "Top 10, Top 50, Top 100".
const WINDOWS = [[360, 740], [375, 812], [390, 844], [393, 852], [412, 915], [430, 932], [768, 1024], [820, 1180], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]];
// px: in smaller type the title can need a line less (42), or the buttons do (44, and 8 between them). More than that was not needed.
const ROOM = 56;
/** The credit has 20px where nothing is smaller than meant. free: from the last line to the edge, though the type is smaller. */
const LOOK = `(section, watch) => {
  const edge = section.getBoundingClientRect().bottom, size = parseFloat(getComputedStyle(watch.querySelector('.by')).fontSize);
  const last = Math.max(...[...watch.querySelectorAll('.watch-text :is(h2, p, dl, label, button)')].filter((node) => node.checkVisibility()).map((node) => node.getBoundingClientRect().bottom));
  return { small: size < 20, free: Math.round(edge - last), title: watch.querySelector('h2').textContent, player: watch.querySelector('.player').getBoundingClientRect().toJSON() };
}`;

export default SIDES.map(({ id }) => ({
  name: `type: large as long as there is room, and no words cut by the edge, ${id}`,
  seconds: 25,
  async run({ evaluate, until, navigate, click, size }) {
    await navigate(`${id}/#roulette`);
    await until('document.querySelector(".hint")?.textContent');
    await click('#hub');
    await until('__yt.length === 1 && document.querySelector("#hubLabel").textContent === "Spin again"');
    const check = (what, at, { seen, cut }) => {
      const name = `${what} at ${at.join(' x ')}`, small = seen.filter((one) => one.small), wide = at[0] >= 768;
      assert.ok(seen.length >= 100, name);
      assert.deepEqual(small.filter(({ free }) => free > ROOM).map(({ title, free }) => `${title}: small, with ${free} px free`).slice(0, 4), [], name);
      if (wide) assert.ok(small.length <= seen.length / 10, `${name}: ${small.length} of ${seen.length} are small, ${small[0]?.title} for one`);
      assert.deepEqual((cut ?? []).slice(0, 4), [], `${name}: the words "Top 10" are cut`);
      // On a phone the video is as wide as the window; beside the dial it gives an eighth of its height at most.
      const heights = seen.map(({ player }) => player.height);
      if (at[0] < at[1]) assert.ok(seen.every(({ player }) => player.width === at[0]), `${name}: from edge to edge`);
      else assert.ok(Math.min(...heights) >= Math.max(200, Math.max(...heights) * 7 / 8 - 1), `${name}: ${Math.min(...heights)} of ${Math.max(...heights)}`);
    };
    for (const at of WINDOWS) {
      await size(at);
      check('Spin', at, await evaluate(`(async () => {
        const [{ writeWatch, fitWatch }, data] = await Promise.all([import('/pop/src/watch.js'), fetch('data/data.json').then((r) => r.json())]);
        const section = document.querySelector('#roulette'), known = new Map(data.songs.map((song) => [song.id, song])), look = ${LOOK}, seen = [];
        for (const star of data.artists.filter((_, i, all) => i % Math.ceil(all.length / 60) === 0)) for (const song of star.songs.slice(0, 3).flatMap((id) => known.get(id) ?? [])) {
          const model = { title: song.t, ...(song.film ? { by: song.film + ' · ' + song.year, detail: song.singers.join(' · ') } : { by: song.by, detail: song.show && song.show + ' · ' + song.use }) };
          writeWatch(section, { song, model, isNew: true, star: star.name, another: 'Another ' + star.name + ' song' });
          fitWatch(section);
          seen.push(look(section, section.querySelector('.watch')));
        }
        return { seen };
      })()`));
    }
    await navigate('');
    await navigate(`${id}/#top100`);
    await until('document.querySelectorAll("#chart .row").length === 100');
    for (const at of WINDOWS) {
      await size(at);
      for (const isNew of [true, false]) check(isNew ? 'Top 100, new' : 'Top 100', at, await evaluate(`(() => {
        const section = document.querySelector('#top100'), result = document.querySelector('#tResult'), look = ${LOOK}, seen = [], cut = [], words = document.createRange();
        words.selectNodeContents(document.querySelector('#r10'));
        for (const li of document.querySelectorAll('#chart li')) {
          li.querySelector('.row').click();
          result.querySelector('.new').hidden = ${!isNew};
          dispatchEvent(new Event('resize'));
          const { top, bottom } = words.getBoundingClientRect(), edge = section.getBoundingClientRect().bottom;
          if (top < edge - 1 && bottom > edge + 1) cut.push(result.querySelector('h2').textContent + ': ' + Math.round(100 * (edge - top) / (bottom - top)) + ' % of them');
          seen.push(look(section, result));
        }
        return { seen, cut };
      })()`));
    }
  },
}));
