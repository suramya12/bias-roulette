import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

export default [{
  name: 'retry: data that fails once, late portraits, tabs by keyboard',
  seconds: 10,
  async run({ evaluate, until, navigate, press, click, key }) {
    // Without data nothing can be pressed but Retry (and Settings and the other music, which need none).
    const waits = '[...document.querySelectorAll(".top [role=tab]")].every(button => button.disabled) && document.querySelector("#hub").getAttribute("aria-disabled") === "true"';
    for (const side of SIDES.filter((x) => x.id !== 'pop')) { // Pop's own retry, tabs and credits follow
      await navigate(`${side.id}/?scenario=data-retry#roulette`);
      await until('document.querySelector(".notice button")?.textContent === "Retry"');
      assert.equal(await evaluate(waits), true, `${side.id}: disabled while data is missing`);
      await click('.notice button');
      await until(`document.querySelector(".hint")?.textContent && !(${waits})`);
      assert.equal(await evaluate('document.querySelector(".notice")'), null);
    }
    await navigate('pop/?scenario=data-retry#roulette');
    await until('document.querySelector(".notice button")?.textContent === "Retry"');
    assert.equal(await evaluate(waits), true);
    await evaluate('document.querySelector(".notice button").focus()');
    await key('Enter');
    await until('document.querySelector(".hint")?.textContent');
    assert.equal(await evaluate('document.activeElement.id'), 'hub', 'Retry is gone, and the keyboard goes on at the hub');
    await press('#tab-roulette', 'ArrowRight');
    await until('document.activeElement.id === "tab-cup" && !document.querySelector("#cup").hidden');
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".top [role=tab]")].map(tab => tab.tabIndex)'), [-1, 0, -1, -1]);
    await press('#tab-cup', 'Home');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-roulette');
    await press('#tab-roulette', 'ArrowLeft');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-collection');
    await press('#tab-collection', 'Home');
    await press('#tab-roulette', 'End');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-collection');
    await press('#tab-collection', 'ArrowLeft');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-top100');
    // The credits, for photos that come late: until then it says so.
    await click('#settingsOpen');
    await click('#credits summary');
    await until('/^Loading/.test(document.querySelector("#creditList").textContent) && !!window.__releasePortraits');
    await evaluate('__releasePortraits()');
    await until('document.querySelector("#creditList").children.length > 100');
  },
}];
