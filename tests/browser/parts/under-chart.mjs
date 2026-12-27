import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// The Top 100 with a video: "Next" and "Keep playing" are in sight for every song of the chart, picked and new.
const LOOK = `(async () => {
  const wrong = [], section = document.querySelector('#top100'), result = document.querySelector('#tResult');
  for (const li of [...document.querySelectorAll('#chart li')]) {
    li.querySelector('.row').click();
    const isNew = result.querySelector('.new');
    if (isNew.hidden) { isNew.hidden = false; dispatchEvent(new Event('resize')); }
    const box = section.getBoundingClientRect(), after = result.querySelector('.after').getBoundingClientRect();
    if (after.bottom > box.bottom + 1 || after.right > box.right + 1) wrong.push(result.querySelector('h2').textContent + ': ' + Math.round(after.bottom - box.bottom) + ' px below the edge');
  }
  return { count: document.querySelectorAll('#chart li').length, wrong };
})()`;

export default SIDES.map(({ id }) => ({
  name: `under the chart: "Next" is in sight, ${id}`,
  seconds: 12,
  async run({ evaluate, until, navigate, size }) {
    for (const at of [[390, 844], [320, 640], [844, 390], [360, 740], [412, 915], [768, 1024], [1280, 720], [1440, 900]]) {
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
