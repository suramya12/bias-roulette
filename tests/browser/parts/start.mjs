import assert from 'node:assert/strict';

// The five pages load cleanly, fit phones and a laptop, have large enough targets and text, and load nothing from other sites.

const checkHitAreas = async ({ evaluate }, selector) => {
  const missed = await evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).flatMap(node => {'
    + 'node.scrollIntoView({ block: "center" });'
    + 'const { x, y, width, height } = node.getBoundingClientRect();'
    + 'return [[0,-19.5],[0,19.5],[-19.5,0],[19.5,0]].flatMap(([dx,dy]) => {'
    + 'const hit = document.elementFromPoint(x + width/2 + dx, y + height/2 + dy);'
    + 'return node.contains(hit) ? [] : [{ label: node.textContent.trim(), dx, dy, x, y, width, height,'
    + 'hit: hit?.outerHTML.slice(0, 180), innerHeight, innerWidth }]; }); })');
  assert.deepEqual(missed, [], '40px tap targets for ' + selector);
};

const pages = [
  ['', 'document.querySelectorAll(".stat:not([hidden])").length === 4', '.continue'],
  ['kpop/', 'document.querySelector("#deck-idols .spin")', '.top [role=tab]'],
  ['pop/', 'document.querySelector("#deck-all .spin")', '.top [role=tab]'],
  ['anime/', 'document.querySelector("#deck-shows .spin")', '.top [role=tab]'],
  ['bollywood/', 'document.querySelector("#deck-stars .spin")', '.top [role=tab]'],
];

export default pages.map(([at, ready, targetSelector]) => ({
  name: `start: ${at || 'home page'}`,
  seconds: 5,
  async run(page) {
    const { origin, evaluate, until, navigate, click, press, size, shot, localAssets, consoleErrors, badResponses } = page;
    const name = at || 'home page';
    const noScroll = 'document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight';
    const landingBoxes = () => evaluate(`[...document.querySelectorAll('.stage-card')].map(card => {
      const { x, y, width, height, right, bottom } = card.getBoundingClientRect();
      return { x, y, width, height, right, bottom };
    })`);
    await navigate(at + '?scenario=network-check' + (at ? '#roulette' : ''));
    await until(ready);
    await evaluate('document.fonts.ready.then(() => true)');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, name + ' phone overflow');
    if (!at) {
      await click('.stage-card[data-side="pop"]');
      assert.equal(await evaluate("document.querySelector('.charts').href"), origin + 'pop/#top100');
      await press('.stage-card[data-side="pop"]', 'ArrowRight');
      assert.equal(await evaluate("document.querySelector('#genre').textContent"), 'Anime');
      await click('#help');
      assert.equal(await evaluate("document.querySelector('#guide').open"), true);
      await click('#guide button');
      const json = await evaluate('performance.getEntriesByType("resource").filter(x => x.name.endsWith(".json")).map(x => new URL(x.name).pathname)');
      assert.deepEqual(json.sort(), ['/data/landing.json']);
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".stage-card")].map(card => card.dataset.side)'), ['kpop', 'pop', 'anime', 'bollywood']);
      await until('[...document.querySelectorAll(".card-face img")].filter(image => image.complete && image.naturalWidth).length >= 6');
      await evaluate('localStorage.setItem("bias-roulette.lastSide","bollywood"); dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}))');
      assert.equal(await evaluate('document.querySelector(".continue").href'), origin + 'bollywood/#roulette');
      assert.equal(await evaluate(noScroll), true, 'landing fits 390 × 844');
      const boxes = await landingBoxes();
      assert.ok(boxes.every(({ width, height, bottom }) => width >= 168 && height >= 100 && height < 152 && bottom < 844), 'two-column genre covers');
      assert.equal(new Set(boxes.map(({ y }) => y)).size, 2, 'two rows on phones');
    }
    await until('document.querySelector(' + JSON.stringify(targetSelector) + ')?.getBoundingClientRect().height > 0');
    await checkHitAreas(page, targetSelector);
    await size([320, 700]);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, name + ' small phone overflow');
    await checkHitAreas(page, targetSelector);
    await size([390, 844]);
    const smallText = await evaluate(`[...document.querySelectorAll("body *")].filter(node => {
      if (node.closest("[hidden], [aria-hidden=true], .sr-only, .tcg-back-mark") || !node.offsetWidth || !node.offsetHeight) return false;
      return [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim())
        && parseFloat(getComputedStyle(node).fontSize) < 12;
    }).slice(0, 10).map(node => [node.className, node.textContent.trim().slice(0,50)])`);
    assert.deepEqual(smallText, [], name + ' visitor text below 12px');
    assert.deepEqual(await evaluate('__csp'), [], name + ' CSP violations');
    if (!at || at === 'anime/' || at === 'bollywood/') {
      await evaluate('scrollTo(0, 0)');
      const picture = !at ? 'landing' : at === 'anime/' ? 'anime' : 'bolly';
      await shot(picture + '-phone');
      if (at !== 'anime/') {
        await size([1280, 720]);
        await until('innerWidth === 1280 && innerHeight === 720');
        if (!at) {
          assert.equal(await evaluate(noScroll), true, 'landing fits 1280 × 720');
          const boxes = await landingBoxes();
          assert.equal(new Set(boxes.map(({ y }) => y)).size, 1, 'landing desktop cards share a row');
          assert.ok(boxes.every(({ width, height, right, bottom }) => width > 240 && height > 135 && width > height && right < 1280 && bottom < 720), 'four landscape genre covers');
        }
        await shot(picture + '-desktop');
        await size([390, 844]);
      }
    }
    assert.deepEqual(badResponses, [], name + ' HTTP errors');
    assert.deepEqual(consoleErrors, [], name + ' console errors');
    return `${localAssets.size} local files`;
  },
}));
