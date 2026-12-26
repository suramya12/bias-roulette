import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { KEEP, readCups } from '../../../pop/src/cup/store.js';
import { cupsOf } from '../choices.mjs';

// "Restore from a file" in Settings: what it says is what happened.

const { songs } = JSON.parse(await readFile(new URL('../../../pop/data/data.json', import.meta.url), 'utf8'));
/** n finished cups of other songs than those of another part of the list. */
const list = (from, n) => cupsOf(songs.slice(from, from + 97), n);

export default [{
  name: 'backup: a file with more cups than there is room for says so, and the newest of both stay', seconds: 6,
  async run(page) {
    const { evaluate, until, size, click } = page, said = 'document.querySelector("#settings .said").textContent';
    const restore = async (cups, mark) => {
      const file = JSON.stringify({ app: 'bias-roulette', format: 1, keys: { 'encore.cup': JSON.parse(cups) } });
      await click('#settingsOpen');
      await evaluate(`{ const input = document.querySelector('#settings input[type=file]'), given = new DataTransfer(); given.items.add(new File([${JSON.stringify(file)}], 'backup.json', { type: 'application/json' })); input.files = given.files; input.dispatchEvent(new Event('change')); }`);
      await until(`${said} !== ''`);
      const text = await evaluate(said);
      await evaluate('window.before = true; 0');
      await page.shot(`backup-${mark}`);
      return text;
    };
    const ready = 'document.querySelector("#tab-collection")?.disabled === false';
    await size([320, 640]);
    await page.navigate('pop/#collection');
    await until(ready);
    const here = list(0, KEEP), there = list(97, KEEP);
    assert.equal(new Set([...readCups(here), ...readCups(there)].map(({ cup }) => cup.entrants.join())).size, 2 * KEEP);
    await evaluate(`localStorage.setItem('encore.cup', ${JSON.stringify(here)}); 0`);
    assert.equal(await restore(there, 'too-many'), `There was no new card in this file. Only ${KEEP} cups are kept for each kind of music: the newest from here and from the file stayed, ${KEEP} older ones were left out.`);
    assert.ok(await evaluate(`(() => { const r = document.querySelector('#settings .said').getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; })()`));
    const kept = readCups(await evaluate('localStorage.getItem("encore.cup")')).map(({ cup }) => cup.entrants.join());
    for (const all of [here, there]) assert.equal(readCups(all).slice(0, KEEP / 2).filter(({ cup }) => kept.includes(cup.entrants.join())).length, KEEP / 2);
    await until(`!window.before && ${ready}`); // the page loads again, after the sentence could be read
    await evaluate('localStorage.clear()');
    assert.equal(await restore(there, 'all'), 'Restored. There was no new card in this file.');
  },
}];
