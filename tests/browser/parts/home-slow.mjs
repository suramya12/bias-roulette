import assert from 'node:assert/strict';

// The home page before its script is there: on a slow line nothing lies over anything and nothing jumps, and without the script
// the four kinds of music can still be reached.

const SIZES = [[390, 844], [360, 640], [844, 390], [768, 1024], [1440, 900]];
const WATCH = `
  window.__shift = 0; window.__pile = [];
  new PerformanceObserver((list) => { for (const { value, sources } of list.getEntries()) { __shift += value; (window.__moved ??= []).push(...sources.map(({ node }) => node?.className || node?.localName)); } }).observe({ type: 'layout-shift', buffered: true });
  const seen = (node) => node.checkVisibility({ visibilityProperty: true });
  const look = () => {
    const boxes = [...document.querySelectorAll('.band b, h1, .home-text p, header > *')].filter(seen).map((node) => [node.textContent, node.getBoundingClientRect()]);
    // The styles are there first: without them nothing is painted.
    if (document.body && getComputedStyle(document.body).overflow === 'hidden') {
      window.__looks = (window.__looks ?? 0) + !document.documentElement.matches('.side, .up');
      boxes.forEach(([a, p], i) => boxes.slice(i + 1).forEach(([b, q]) => { if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 3 && q.top < p.bottom - 3) __pile.push(a + ' / ' + b); }));
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);`;

export default [{
  name: 'home: on a slow line nothing lies over anything, and nothing jumps', seconds: 22,
  async run({ cdp, size, evaluate, until, navigate }) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
    await cdp('Network.enable');
    await cdp('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 5e4, uploadThroughput: 5e4 });
    for (const at of SIZES) {
      await size(at);
      await navigate(`?slow=${at[0]}`);
      await until(`location.search === '?slow=${at[0]}' && document.querySelectorAll('.band small').length === 4 && [...document.querySelectorAll('.band small')].every((node) => node.textContent)`);
      await evaluate('document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 200)))');
      const { looks, pile, shift, moved } = await evaluate('({ looks: window.__looks, pile: [...new Set(__pile)], shift: __shift, moved: window.__moved ?? [] })');
      assert.ok(looks > 2, `${at}: the page was seen before its script came: ${looks}`);
      assert.deepEqual(pile, [], `${at}: words over words`);
      assert.ok(shift < 0.02, `${at}: moved by ${shift}: ${moved}`);
    }
  },
}, {
  name: 'home: without its script the four kinds of music are a list', seconds: 18,
  async run({ cdp, size, evaluate, until, navigate, click }) {
    await cdp('Network.enable');
    await cdp('Network.setBlockedURLs', { urls: ['*landing.js', '*landing.*.js'] }); // the second is its name in a build
    for (const at of SIZES) {
      await size(at);
      await navigate(`?none=${at[0]}`);
      await until(`location.search === '?none=${at[0]}' && document.readyState === 'complete' && document.querySelector('.band b')?.checkVisibility({ visibilityProperty: true })`);
      const names = await evaluate(`[...document.querySelectorAll('h1, .home-text p, .band')].map((node) => { node.scrollIntoView({ block: 'nearest' }); const { left, right, top, bottom, height } = node.getBoundingClientRect(), over = document.elementFromPoint(left + 20, (top + bottom) / 2); return { text: node.textContent.trim(), left, right, top: top + document.querySelector('.bands').scrollTop, bottom: bottom + document.querySelector('.bands').scrollTop, height, link: node.localName !== 'a' || node.contains(over) }; })`);
      assert.deepEqual(names.slice(2).map(({ text }) => text), ['K-pop', 'Pop & Latin', 'Anime', 'Bollywood']);
      names.slice(1).forEach(({ text, top }, k) => assert.ok(top >= names[k].bottom - 1, `${at}: "${text}" is under "${names[k].text}": ${JSON.stringify(names)}`));
      for (const { text, left, right, height, link } of names.slice(2)) assert.ok(left >= 0 && right <= at[0] && height >= 44 && link, `${at}: ${text} can be pressed`);
    }
    await click('.band[data-side=anime]');
    await until('location.pathname.endsWith("/anime/")');
  },
}];
