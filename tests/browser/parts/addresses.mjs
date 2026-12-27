import assert from 'node:assert/strict';

export default [{
  name: 'addresses: one that nobody of the game wrote',
  seconds: 5,
  async run({ evaluate, until, navigate, text }) {
    // Words that every object in JavaScript knows are no list of the Collection.
    for (const word of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      await navigate('');
      await navigate(`kpop/#collection=${word}`);
      await until('[...document.querySelectorAll(".top [role=tab]")].length === 4 && [...document.querySelectorAll(".top [role=tab]")].every((tab) => !tab.disabled)', 8000);
      assert.equal(await text('h1'), 'K-pop Collection', word);
      assert.ok(await evaluate('document.querySelector("#collection").innerText.trim().length > 20'), `${word}: the Collection is there`);
    }
  },
}];
