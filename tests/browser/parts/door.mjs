import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// My wheel and Decide together, for somebody who has never spun: Settings names them, in every mode, and the home page says where.

const label = 'document.querySelector("#hubLabel")?.textContent', open = '[...document.querySelectorAll("dialog[open]")].map((node) => node.className + (node.id && ` #${node.id}`))';
const press = (words) => `(() => { const node = [...document.querySelectorAll('dialog[open] button')].find((one) => one.textContent.trim() === ${JSON.stringify(words)}); if (!node) return false; node.click(); return true; })()`;

export default [...SIDES.map(({ id }) => ({
  name: `door: Settings leads to My wheel and Decide together, ${id}`,
  seconds: 8,
  async run({ evaluate, until, navigate, click, key, size }) {
    await size([390, 844]);
    for (const mode of ['roulette', 'cup', 'top100', 'collection']) {
      await navigate(`${id}/?door${mode}#${mode}`);
      await until(`location.search === '?door${mode}' && ${label} && !document.querySelector('#${mode}').hidden`);
      assert.equal(await evaluate('document.querySelector(".which").checkVisibility()'), false, 'no new control on the first screen');
      const steps = await evaluate('history.length');
      await click('#settingsOpen');
      assert.equal(await evaluate(press('My wheel and Decide together')), true, `${mode}: Settings names them`);
      await until(`document.querySelector('.wheel-sheet')?.open`);
      assert.deepEqual(await evaluate(`[${open}, location.hash, document.querySelector('#roulette').hidden, history.length]`), [['sheet wheel-sheet'], '#roulette', false, steps], mode);
      assert.equal(await evaluate(press('Decide together')), true);
      await until(`document.querySelector('.together-sheet')?.open`);
      assert.deepEqual(await evaluate(open), ['sheet together-sheet']);
      await key('Escape');
      await until('!document.querySelector("dialog[open]")');
      assert.deepEqual(await evaluate(`[${label}, document.activeElement !== document.body]`), ['Spin', true], `${mode}: and the keyboard has a place`);
    }
  },
})), {
  name: 'door: How to play says where they are',
  seconds: 2,
  async run({ evaluate, until, navigate, click }) {
    await navigate('');
    await until('!!document.querySelector("#help")');
    await click('#help');
    assert.match(await evaluate('document.querySelector("#guide").innerText'), /In Settings you can spin only the artists you choose, or let friends pick/);
  },
}];
