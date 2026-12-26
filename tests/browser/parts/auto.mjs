import assert from 'node:assert/strict';
import { SIDES, delay } from '../harness.mjs';

// Keep playing, on every side: startup, blocked start, a pick by hand, three failures and Resume, a hidden tab waits, mode away and back.

const PAUSED = 'Three videos in a row would not play here';
const stopped = (section) => `!!document.querySelector('${section} .auto-paused')?.textContent.includes('${PAUSED}')`;

export default SIDES.map((side) => ({
  name: `auto: ${side.id}`,
  seconds: 25,
  async run({ evaluate, until, navigate, click, key, shot, size }) {
    const name = side.id;
    await navigate(`${name}/#top100`);
    await until('document.querySelectorAll("#chart .row").length >= 90');
    assert.equal(await evaluate('__yt.length'), 0, `${name}: restored mode is silent`);
    await evaluate(`document.querySelector('#chartAuto').click()`);
    await until('__yt.length === 1');
    await evaluate(`__emit('onAutoplayBlocked')`);
    assert.equal(await evaluate(`document.querySelector('#tPlayer + .tap-to-play').hidden`), false);
    await evaluate(`document.querySelector('#tPlayer + .tap-to-play').click(); __emit('onStateChange',1); __emit('onStateChange',0);`);
    assert.equal(await evaluate('__advances.size'), 1);
    // A pick by hand must beat the old ended callback, and it is one pick, not two.
    await evaluate(`window.__staleAdvance = [...__advances.values()][0].fn; document.querySelector('#hub').click(); __staleAdvance();`);
    await until('__yt.length === 2');
    await delay(900);
    assert.equal(await evaluate('__yt.length'), 2, `${name}: one press, one video`);
    // Three distinct attempts fail; duplicate error events cannot add strikes.
    for (let i = 0; i < 3; i++) {
      await evaluate(`__emit('onError',101); __emit('onError',101);`);
      if (i < 2) { await evaluate('__due()'); await until(`__yt.length === ${i + 3}`); }
    }
    assert.equal(await evaluate('__advances.size'), 0);
    assert.equal(await evaluate(stopped('#top100')), true);
    await evaluate(`document.querySelector('#top100 .auto-paused button').focus()`);
    assert.equal(await evaluate('document.activeElement.textContent'), 'Resume');
    await key('Enter');
    await until('__yt.length === 5');
    assert.equal(await evaluate('document.activeElement.id'), 'hub', `${name}: Resume is gone, and the keyboard goes on at the hub`);
    // YouTube allows no new video in a hidden tab: the next one waits, and comes when the visitor returns.
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); __tab(true); window.__before = document.querySelector('#top100').scrollTop; __due();`);
    await delay(300);
    assert.equal(await evaluate('__yt.length'), 5, name + ': no new video in a hidden tab');
    assert.equal(await evaluate('document.querySelector("#top100").scrollTop === __before'), true, name + ': a hidden tab does not scroll');
    await evaluate('__tab(false)');
    await until('__yt.length === 6 && __yt[5].plays > 0');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); window.__awayAdvance=[...__advances.values()][0].fn; document.querySelector('#tab-roulette').click(); document.querySelector('#tab-top100').click(); __awayAdvance();`);
    await delay(450);
    assert.equal(await evaluate('__yt.length'), 6, `${name}: returning to the mode does not revive a pending advance`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${name}: no phone overflow`);
    await shot(`${name}-phone`);
    await size([1280, 900]);
    await shot(`${name}-desktop`);
    await size([390, 844]);
    // The same in Spin. The switch is in Settings, and changes nothing that is on screen.
    await click('#tab-roulette');
    await click('#settingsOpen');
    await click('#settings input[name=keep]');
    await click('#settings [data-close]');
    assert.equal(await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.autoplay')).on`), true, `${name}: the choice is kept`);
    assert.equal(await evaluate('__yt.length'), 6, `${name}: a switch in Settings starts nothing by itself`);
    await click('#hub');
    await until('__yt.length === 7');
    for (let i = 0; i < 3; i++) {
      await evaluate(`__emit('onError',101); __emit('onError',101);`);
      if (i < 2) { await evaluate('__due()'); await until(`__yt.length === ${i + 8}`); }
    }
    assert.equal(await evaluate(stopped('#roulette')), true, `${name}: Spin stops after three failures`);
    assert.equal(await evaluate('__advances.size'), 0);
    await evaluate(`document.querySelector('#roulette .auto-paused button').click()`);
    await until('__yt.length === 10');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); __tab(true); __due();`);
    await delay(300);
    assert.equal(await evaluate('__yt.length'), 10, name + ': Spin starts nothing in a hidden tab');
    await evaluate('__tab(false)');
    await until('__yt.length === 11 && __yt[10].plays > 0');
    await evaluate(`__emit('onStateChange',0); window.__stale=[...__advances.values()][0].fn; document.querySelector('#tab-top100').click(); document.querySelector('#tab-roulette').click(); __stale();`);
    await delay(450); assert.equal(await evaluate('__yt.length'), 11);
    await evaluate(`document.querySelector('#tab-top100').click(); document.querySelector('#chart .row').click();`);
    await until('__yt.length === 12');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); window.__leftStale=[...__advances.values()][0].fn; dispatchEvent(new PageTransitionEvent('pagehide')); dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); __leftStale();`);
    await delay(450); assert.equal(await evaluate('__yt.length'), 12, `${name}: going to other music cancels what was coming, also when the page comes back from the cache`);
  },
}));
