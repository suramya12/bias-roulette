import assert from 'node:assert/strict';
import { SIDES, delay } from '../harness.mjs';

// Auto, on every side: startup, blocked start, manual Skip race, three strikes and Resume, hidden tab waits, mode-away/back.

export default SIDES.map((side) => ({
  name: `auto: ${side.id}`,
  seconds: 15,
  async run({ evaluate, until, navigate, cdp, shot, size }) {
    const name = side.id;
    await navigate(`${name}/#top100`);
    await until(`document.querySelector('#chartAuto') && !document.querySelector('#chartAuto').disabled && document.querySelectorAll('#chart li').length >= 90`);
    assert.equal(await evaluate('__yt.length'), 0, `${name}: restored mode is silent`);
    await evaluate(`document.querySelector('#chartAuto').click()`);
    await until('__yt.length === 1');
    assert.equal(await evaluate(`document.querySelector('#tCard .stamp') !== null`), false, `${name}: short has no stamp`);
    await evaluate(`__emit('onAutoplayBlocked')`);
    assert.equal(await evaluate(`document.querySelector('#tPlayer + .tap-to-play').hidden`), false);
    await evaluate(`document.querySelector('#tPlayer + .tap-to-play').click(); __emit('onStateChange',1); __emit('onStateChange',0);`);
    assert.equal(await evaluate('__advances.size'), 1);
    // A manual Skip must beat the old ended callback and retain the full ceremony.
    await evaluate(`window.__staleAdvance = [...__advances.values()][0].fn; document.querySelector('#pull').click(); __staleAdvance();`);
    await until('__yt.length === 2');
    assert.equal(await evaluate(`document.querySelector('#tCard .stamp') !== null`), true, `${name}: manual stamp remains`);
    // Three distinct attempts fail; duplicate error events cannot add strikes.
    for (let i = 0; i < 3; i++) {
      await evaluate(`__emit('onError',101); __emit('onError',101);`);
      if (i < 2) { await evaluate('__due()'); await until(`__yt.length === ${i + 3}`); }
    }
    assert.equal(await evaluate('__advances.size'), 0);
    assert.equal(await evaluate(`document.body.innerText.includes("3 videos in a row wouldn't play here. Auto paused.")`), true);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Resume').focus()`);
    assert.equal(await evaluate('document.activeElement.textContent'), 'Resume');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await until('__yt.length === 5');
    // YouTube allows no new video in a hidden tab: Auto waits, and goes on when the visitor returns.
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); __tab(true); window.__scrolls = 0; const scroll = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function(...args) { __scrolls++; return scroll.apply(this, args); }; __due();`);
    await delay(300);
    assert.equal(await evaluate('__yt.length'), 5, name + ': no new video in a hidden tab');
    assert.equal(await evaluate('__scrolls'), 0, name + ': a hidden tab does not scroll');
    await evaluate('__tab(false)');
    await until('__yt.length === 6 && __yt[5].plays > 0');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); window.__awayAdvance=[...__advances.values()][0].fn; document.querySelector('[data-mode="roulette"]').click(); document.querySelector('[data-mode="top100"]').click(); __awayAdvance();`);
    await delay(450);
    assert.equal(await evaluate('__yt.length'), 6, `${name}: returning mode does not revive pending advance`);
    await evaluate(`document.querySelector('#chartAuto').scrollIntoView({block:'center'})`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${name}: no phone overflow`);
    await shot(`${name}-phone`);
    await size([1280, 900]);
    await shot(`${name}-desktop`);
    await size([390, 844]);
    // Exercise the real Roulette wiring as well as Top 100.
    await evaluate(`document.querySelector('[data-mode="roulette"]').click()`);
    const autoSelector = `#deck-${side.deck} .autoplay input[data-auto="on"]`;
    assert.equal(await evaluate(`!document.querySelector('${autoSelector}').closest('[hidden]')`), true, `${name}: Roulette Auto is available from the first screen`);
    await evaluate(`document.querySelector('${autoSelector}').checked=false; document.querySelector('${autoSelector}').dispatchEvent(new Event('change')); document.querySelector('${autoSelector}').click();`);
    await until('__yt.length === 7');
    for (let i = 0; i < 3; i++) {
      await evaluate(`__emit('onError',101); __emit('onError',101);`);
      if (i < 2) { await evaluate('__due()'); await until(`__yt.length === ${i + 8}`); }
    }
    assert.equal(await evaluate(`document.body.innerText.includes("3 videos in a row wouldn't play here. Auto paused.")`), true, `${name}: Roulette strike pause`);
    assert.equal(await evaluate('__advances.size'), 0);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Resume' && !b.closest('[hidden]')).click()`);
    await until('__yt.length === 10');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); __tab(true); __due();`);
    await delay(300);
    assert.equal(await evaluate('__yt.length'), 10, name + ': Roulette starts nothing in a hidden tab');
    await evaluate('__tab(false)');
    await until('__yt.length === 11 && __yt[10].plays > 0');
    await evaluate(`__emit('onStateChange',0); window.__rouletteStale=[...__advances.values()][0].fn; document.querySelector('[data-mode="top100"]').click(); document.querySelector('[data-mode="roulette"]').click(); __rouletteStale();`);
    await delay(450); assert.equal(await evaluate('__yt.length'), 11);
    await evaluate(`document.querySelector('[data-mode="top100"]').click(); document.querySelector('#chart .row').click();`);
    await until('__yt.length === 12');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); window.__genreStale=[...__advances.values()][0].fn; dispatchEvent(new PageTransitionEvent('pagehide')); dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); __genreStale();`);
    await delay(450); assert.equal(await evaluate('__yt.length'), 12, `${name}: genre navigation cancels advances across page cache restore`);
  },
}));
