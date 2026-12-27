import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// A browser that keeps nothing for this site ("block all site data"): reading window.localStorage throws there, before any
// getItem. The game plays, and Settings says in one line that nothing stays.
const BLOCK = `Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } });`;

export default [{
  name: 'blocked: a browser that keeps nothing',
  seconds: 12,
  async run({ cdp, evaluate, until, navigate, click, text }) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: BLOCK }); // after page-setup.js, which writes to it
    for (const { id, storage } of SIDES) {
      await navigate(`${id}/#roulette`);
      await until('document.querySelector(".hint")?.textContent');
      assert.equal(await evaluate('(() => { try { return !!localStorage; } catch (error) { return error.name; } })()'), 'SecurityError');
      await click('#hub');
      await until('__yt.length === 1 && __yt[0].plays > 0');
      assert.equal(await evaluate('document.querySelector("#roulette .watch").hidden'), false, `${id}: a spin ends with its song`);
      // The wheel is what made every side stop here: marking somebody counts for this visit.
      if (await evaluate('document.querySelector("#roulette .mark").checkVisibility()')) {
        await click('#roulette .mark');
        assert.equal(await text('#roulette .mark'), 'On my wheel');
      }
      for (const mode of ['cup', 'top100', 'collection']) {
        await click(`#tab-${mode}`);
        await until(`!document.querySelector('#${mode}').hidden && document.querySelector('#${mode}').innerText.trim().length > 20`);
      }
      assert.equal(await evaluate('document.querySelectorAll("#colWon > li").length > 0'), true, `${id}: what was won in this visit is in the Collection`);
      await click('#settingsOpen');
      assert.match(await text('#settingsBody'), /This browser keeps nothing for this site/, `${id}: Settings says so (${storage})`);
      assert.equal(await evaluate('[...document.querySelectorAll("#settingsBody button")].some((node) => /file/.test(node.textContent) && node.checkVisibility())'), false, `${id}: and offers no file of nothing`);
    }
    await navigate('');
    await until('document.querySelectorAll(".band").length === 4 && /\\d/.test(document.body.innerText)');
  },
}];
