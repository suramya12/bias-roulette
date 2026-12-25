import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

export default [{
  name: 'retry: data that fails once, late portraits, tabs by keyboard',
  seconds: 10,
  async run({ evaluate, until, navigate, press }) {
    for (const side of SIDES.filter((x) => x.id !== 'pop')) { // Pop's own retry, tabs and credits follow
      await navigate(`${side.id}/?scenario=data-retry#roulette`);
      await until('document.querySelector("main button")?.textContent === "Retry"');
      assert.equal(await evaluate('[...document.querySelectorAll(".top [role=tab], #openBinder")].every(button => button.disabled)'), true, `${side.id}: disabled while data is missing`);
      await evaluate('document.querySelector("main button").click()');
      await until(`document.querySelector("#deck-${side.deck} .spin") && !document.querySelector("#openBinder").disabled`);
    }
    await navigate('pop/?scenario=data-retry#roulette');
    await until('document.querySelector("main button")?.textContent === "Retry"');
    assert.equal(await evaluate('[...document.querySelectorAll(".top [role=tab], #openBinder")].every(button => button.disabled)'), true);
    await evaluate('document.querySelector("main button").click()');
    await until('document.querySelector("#deck-all .spin") && !document.querySelector("#openBinder").disabled');
    await press('#tab-roulette', 'ArrowRight');
    await until('document.activeElement.id === "tab-top100" && !document.querySelector("#top100").hidden');
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".top [role=tab]")].map(tab => tab.tabIndex)'), [-1, 0, -1]);
    await press('#tab-top100', 'Home');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-roulette');
    await press('#tab-roulette', 'ArrowLeft');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-cup');
    await press('#tab-cup', 'Home');
    await press('#tab-roulette', 'End');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-cup');
    await press('#tab-cup', 'ArrowLeft');
    assert.equal(await evaluate('document.activeElement.id'), 'tab-top100');
    await evaluate('document.querySelector("#credits").open = true; __releasePortraits()');
    await until('document.querySelector("#creditList").children.length > 0');
  },
}];
