import assert from 'node:assert/strict';

// By hand only (--live): the real YouTube player, with two Bollywood songs.
export default [{
  name: 'live: YouTube plays in Roulette and Top 100',
  live: true,
  seconds: 60,
  async run({ evaluate, until, navigate, click, size, consoleErrors }) {
    await size([1280, 720]);
    await navigate('bollywood/?scenario=live-youtube#roulette');
    await until('document.querySelector("#deck-stars .auto:not(:disabled)")');
    const playLive = async (button, host) => {
      await click(button);
      const frame = `document.querySelector('${host} iframe')`;
      const tap = `${host} + .tap-to-play`;
      const playing = `${frame} && __playing.has(${frame}.src)`;
      await until(`(${playing}) || document.querySelector('${tap}') || document.querySelector('${host} .fallback')`, 30000);
      if (await evaluate(`document.querySelector('${tap}') !== null`)) await click(tap);
      assert.equal(await evaluate(`document.querySelector('${host} .fallback') === null`), true, host + ' live YouTube failed');
      await until(playing, 30000);
    };
    await playLive('#deck-stars .auto', '#deck-stars .player');
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
    await playLive('#pull', '#tPlayer');
    assert.deepEqual(await evaluate('__csp'), [], 'live Bollywood CSP violations');
    assert.deepEqual(consoleErrors, [], 'live Bollywood console errors');
  },
}];
