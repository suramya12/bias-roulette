import assert from 'node:assert/strict';

// The five pages load cleanly, fit phones and a laptop, have large enough targets and text, and load nothing from other sites.

const checkHitAreas = async ({ evaluate }, selector) => {
  const missed = await evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).flatMap(node => {'
    + 'node.scrollIntoView({ block: "center" });'
    + 'const { x, y, width, height } = node.getBoundingClientRect();'
    + 'return [[0,-21.5],[0,21.5],[-21.5,0],[21.5,0]].flatMap(([dx,dy]) => {'
    + 'const hit = document.elementFromPoint(x + width/2 + dx, y + height/2 + dy);'
    + 'return (node.closest("button, a") ?? node).contains(hit) ? [] : [{ label: node.textContent.trim(), dx, dy, x, y, width, height,'
    + 'hit: hit?.outerHTML.slice(0, 180), innerHeight, innerWidth }]; }); })');
  assert.deepEqual(missed, [], '44px tap targets for ' + selector);
};

const side = ['document.querySelector(".hint")?.textContent', '.top button, #hubLabel'];
const pages = [['', 'document.querySelectorAll(".band small").length === 4 && [...document.querySelectorAll(".band small")].every((node) => node.textContent)', 'header button, main button, .band-text'], ['kpop/', ...side], ['pop/', ...side], ['anime/', ...side], ['bollywood/', ...side]];

export default pages.map(([at, ready, targetSelector]) => ({
  name: `start: ${at || 'home page'}`,
  seconds: 5,
  async run(page) {
    const { evaluate, until, navigate, click, text, size, shot, localAssets, consoleErrors, badResponses } = page;
    const name = at || 'home page';
    const noScroll = 'document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight';
    /** The name of each kind of music: on screen, none over another. */
    const names = () => evaluate(`[...document.querySelectorAll('.band-text')].map(node => {
      const { x, y, width, height, right, bottom } = node.getBoundingClientRect();
      return { x, y, width, height, right, bottom, inside: x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight };
    })`);
    await navigate(at + '?scenario=network-check' + (at ? '#roulette' : ''));
    await until(ready);
    await evaluate('document.fonts.ready.then(() => true)');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, name + ' phone overflow');
    if (!at) {
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".band")].map(a => a.href.slice(location.origin.length))'),
        ['/kpop/#roulette', '/pop/#roulette', '/anime/#roulette', '/bollywood/#roulette']);
      await click('#help');
      assert.equal(await evaluate("document.querySelector('#guide').open"), true);
      await click('#guide [data-close]');
      const json = await evaluate('performance.getEntriesByType("resource").filter(x => x.name.endsWith(".json")).map(x => new URL(x.name).pathname)');
      assert.deepEqual(json.filter((x) => x !== '/data/sets.json').sort(), ['/data/landing.json']);
      // Back from a side: its last song is there.
      await evaluate('localStorage.setItem("bolly.last", JSON.stringify({ song: "Kesariya", artist: "Alia Bhatt" })); dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}))');
      assert.equal(await text('.band[data-side=bollywood] small'), 'Last time: Kesariya, Alia Bhatt');
      assert.equal(await evaluate(noScroll), true, 'home fits 390 × 844');
      const boxes = await names();
      assert.ok(boxes.every(({ inside }) => inside), 'all four names are on a phone: ' + JSON.stringify(boxes));
      assert.ok(boxes.every((box, k) => !k || box.y >= boxes[k - 1].bottom), 'one under the other');
    }
    await until('document.querySelector(' + JSON.stringify(targetSelector) + ')?.getBoundingClientRect().height > 0');
    await checkHitAreas(page, targetSelector);
    await size([320, 700]);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, name + ' small phone overflow');
    await checkHitAreas(page, targetSelector);
    await size([390, 844]);
    const smallText = await evaluate(`[...document.querySelectorAll("body *")].filter(node => {
      if (node.closest("[hidden], [aria-hidden=true], .sr-only") || !node.offsetWidth || !node.offsetHeight) return false;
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
          assert.equal(await evaluate(noScroll), true, 'home fits 1280 × 720');
          const boxes = await names();
          assert.ok(boxes.every(({ inside }) => inside), 'all four names are on a laptop: ' + JSON.stringify(boxes));
          assert.ok(boxes.every((box, k) => !k || box.x >= boxes[k - 1].right), 'side by side');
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
