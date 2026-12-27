import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// The Top 100 with a video: "Next" and "Keep playing" are in sight for every song of the chart, picked and new.
const LOOK = `(async () => {
  const wrong = [], section = document.querySelector('#top100'), result = document.querySelector('#tResult');
  for (const li of [...document.querySelectorAll('#chart li')]) {
    const isNew = result.querySelector('.new'), look = (when) => {
      const box = section.getBoundingClientRect(), after = result.querySelector('.after').getBoundingClientRect();
      if (after.bottom > box.bottom + 1 || after.right > box.right + 1) wrong.push(result.querySelector('h2').textContent + ', ' + when + ': ' + Math.round(after.bottom - box.bottom) + ' px below the edge');
    };
    li.querySelector('.row').click();
    look('as it starts');
    if (isNew.hidden) { isNew.hidden = false; dispatchEvent(new Event('resize')); look('new'); }
  }
  return { count: document.querySelectorAll('#chart li').length, wrong };
})()`;

const under = SIDES.map(({ id }) => ({
  name: `under the chart: "Next" is in sight, ${id}`,
  seconds: 12,
  async run({ evaluate, until, navigate, size }) {
    for (const at of [[320, 568], [390, 844], [320, 640], [844, 390], [360, 740], [412, 915], [768, 1024], [1280, 720], [1440, 900]]) {
      await size(at);
      await navigate('');
      await navigate(`${id}/#top100`);
      await until('document.querySelectorAll("#chart .row").length === 100');
      const { count, wrong } = await evaluate(LOOK);
      assert.equal(count, 100);
      assert.deepEqual(wrong.slice(0, 4), [], `${id} at ${at.join(' x ')}: ${wrong.length} songs`);
    }
  },
}));

const row = (id) => `document.querySelector('#chart li[data-id="${id}"]').getBoundingClientRect()`;
const ends = {
  name: 'the last rows of the Top 100 are in sight when an address leads to them',
  seconds: 12,
  async run({ evaluate, until, navigate, size }) {
    const filled = 'document.querySelectorAll("#chart .row").length === 100';
    for (const { id: side } of SIDES) for (const at of [[390, 844], [844, 390], [1440, 900]]) {
      await size(at);
      await navigate('');
      await navigate(`${side}/#top100`);
      await until(filled);
      for (const id of await evaluate('[99, 98].map((i) => document.querySelectorAll("#chart li")[i].dataset.id)')) for (const from of ['a new page', 'the Collection']) {
        await navigate('');
        if (from === 'a new page') await navigate(`${side}/#top100=s.${id}`);
        else {
          await navigate(`${side}/#collection`);
          await until('document.querySelector("#colCount")?.textContent');
          await evaluate(`location.hash = 'top100=s.${id}'; 0`);
        }
        await until(`${filled} && document.querySelector('#chart .at')?.dataset.id === '${id}'`);
        // The rows get their pictures and titles a few at a time, and the ones on screen are drawn: nothing may move by that.
        await evaluate('new Promise((done) => setTimeout(done, 300))');
        const [below, height] = await evaluate(`[${row(id)}.bottom - Math.min(innerHeight, document.querySelector('#top100').getBoundingClientRect().bottom), ${row(id)}.height]`);
        assert.ok(height > 60 && below <= 0, `${side} at ${at.join(' x ')}, from ${from}: ${Math.round(below)} px below the edge`);
      }
    }
  },
};

export default [...under, ends];
