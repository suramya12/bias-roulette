import assert from 'node:assert/strict';

// The home page: four rings that keep apart, whatever stands in them, and that answer the hand.

const WIDE = [[1024, 768], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440], [844, 390]];
/** Too narrow or too low for the usual places: phones on their side, small phones with the browser's bars, small windows. */
const SMALL = [[568, 320], [667, 375], [740, 360], [750, 340], [812, 375], [740, 290], [800, 600], [640, 560], [900, 700], [932, 700], [320, 568], [375, 553], [390, 740], [860, 780]];
const ALL = [[320, 640], [390, 844], [768, 1024], ...WIDE, ...SMALL];
const LAST = { kpop: ['Whiplash', 'Karina'], encore: ["Can't Get You Out of My Head", 'Kylie Minogue'], anime: ['Zankyosanka', 'Demon Slayer: Kimetsu no Yaiba Entertainment District Arc'], bolly: ['Kesariya', 'Alia Bhatt'] };
const again = 'dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))';
const READY = '[...document.querySelectorAll(".band small")].filter((node) => node.textContent).length === 4';
const open = async ({ navigate, until, evaluate }) => {
  await navigate('');
  await until(READY);
  await evaluate('document.fonts.ready.then(() => true)');
};
/** Another window, and the rings are where they belong in it. */
const fit = async ({ size, until, evaluate }, at) => {
  await size(at);
  await until(`innerWidth === ${at[0]} && innerHeight === ${at[1]}`);
  await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0))))');
};
const played = ({ evaluate }) => evaluate(`for (const [side, [song, artist]] of Object.entries(${JSON.stringify(LAST)})) localStorage.setItem(side + '.last', JSON.stringify({ song, artist })); ${again}`);
/** The words as they are drawn, for each ring, and its pointer. */
const measure = ({ evaluate }) => evaluate(`[...document.querySelectorAll('.band')].map((band) => {
  const range = document.createRange(), box = ({ left, right, top, bottom }) => ({ left, right, top, bottom });
  const words = [band.querySelector('b'), ...band.querySelectorAll('small > span')].filter((node) => node.textContent && getComputedStyle(node).opacity === '1' && !node.classList.contains('sr-only') && node.offsetWidth > 1);
  const parts = words.filter((node) => node.checkVisibility()).map((node) => { range.selectNodeContents(node); return { text: node.textContent, cut: node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 2, inline: getComputedStyle(node).display === 'inline', ...box(range.getBoundingClientRect()) }; });
  // How far the upper corners of the letters are from the inner end of the ticks. A line is higher than its letters: a quarter of it.
  const ring = band.getBoundingClientRect(), R = ring.width / 2, long = parseFloat(band.querySelector('circle').getAttribute('stroke-width'));
  for (const part of parts) part.ticks = Math.min(...[part.left, part.right].map((x) => R - long - Math.hypot(x - ring.x - R, part.top + (part.bottom - part.top) / 4 - ring.y - R)));
  return { pointer: box(band.querySelector('i').getBoundingClientRect()), parts };
})`);

async function keepApart(page, size, what) {
  const rings = await measure(page), name = `${size.join(' x ')}, ${what}`, side = await page.evaluate('document.documentElement.classList.contains("side")');
  const { bottom: end } = await page.evaluate('document.querySelector(".home-line").getBoundingClientRect().toJSON()');
  assert.ok(end <= (side ? size[1] : rings[0].pointer.top + 6), `${name}: the words of the page end at ${end}, before the first pointer`); // 6: a line for a finger is higher than its letters
  assert.equal(rings.length, 4);
  rings.forEach(({ parts }, k) => {
    const next = rings[k + 1]?.pointer;
    for (const { text, left, right, top, bottom, ticks } of parts) {
      assert.ok(left >= 0 && right <= size[0] - 12 && top >= 0 && bottom <= size[1], `${name}: "${text}" is in the window: ${JSON.stringify({ left, right, top, bottom })}`);
      if (!side) assert.ok(ticks >= 0, `${name}: "${text}" is under the ticks of its ring: ${ticks.toFixed(1)} px`);
      if (next && side) assert.ok(next.left - right >= 11.5, `${name}: ${(next.left - right).toFixed(1)} px from "${text}" to the next pointer`);
      if (next && !side) assert.ok(next.top - bottom >= 4, `${name}: ${(next.top - bottom).toFixed(1)} px from "${text}" to the next pointer`);
    }
  });
  return rings;
}

export default [{
  name: 'home: five-figure numbers and long titles stay clear of the next ring',
  seconds: 5,
  async run(page) {
    const { evaluate } = page;
    await open(page);
    for (const at of ALL) {
      await fit(page, at);
      await keepApart(page, at, 'the numbers of today');
      await evaluate(`for (const band of document.querySelectorAll('.band')) band.dataset.stats = JSON.stringify(['12,345 artists', '98,765 songs']); ${again}`);
      await keepApart(page, at, 'five figures');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight'), true, `no scrolling at ${at}`);
    }
    await played(page);
    for (const at of ALL) {
      await fit(page, at);
      const rings = await keepApart(page, at, 'last time');
      assert.deepEqual(rings.map(({ parts }) => parts[1].text), Object.values(LAST).map(([song]) => `Last time: ${song}`));
      for (const { parts } of rings) for (const { text, cut, left, right } of parts.slice(2)) {
        assert.equal(cut, false, `${at}: a singer's name is whole or not there: ${text}`);
        if (at[0] < at[1]) assert.ok(right - left < at[0] - 60, `${at}: "${text}" does not run from edge to edge`);
      }
      if (at[0] < at[1]) for (const { parts } of rings) assert.ok(parts[1].right - parts[1].left < at[0] - 40, `${at}: ${parts[1].text}`);
    }
  },
}, {
  name: 'home: in a window too low for four rings the page can be scrolled to the last one',
  seconds: 1,
  async run(page) {
    const { evaluate, quietScroll } = page;
    await open(page);
    for (const at of [[320, 256], [640, 240], [1000, 200]]) {
      await fit(page, at);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${at}: nothing beside the window`);
      await quietScroll('scrollTo(0, 1e4)');
      const names = await evaluate(`[...document.querySelectorAll('.band b')].map((node) => { const { x, y, width, height } = node.getBoundingClientRect(); return [y + scrollY, y + height, document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.band') === node.closest('.band')]; })`);
      assert.ok(names[3][1] <= at[1] && names[3][2], `${at}: Bollywood is in sight and can be pressed: ${names[3]}`);
      names.slice(1).forEach(([y], k) => assert.ok(y - names[k][0] >= 40, `${at}: the names have their distance: ${y - names[k][0]}`));
      await quietScroll('scrollTo(0, 0)');
    }
    await fit(page, [390, 844]);
    assert.equal(await evaluate('document.documentElement.scrollHeight <= innerHeight'), true, 'and a larger window stands still again');
  },
}, {
  name: 'home: the whole ring is the way in, and it answers the hand and the keyboard',
  seconds: 4,
  async run(page) {
    const { evaluate, cdp, motion, key } = page;
    await open(page);
    for (const at of ALL) {
      await fit(page, at);
      const wrong = await evaluate(`(() => {
        const bands = [...document.querySelectorAll('.band')], boxes = bands.map((band) => band.getBoundingClientRect()), missed = [];
        let asked = 0;
        for (let x = 6; x < innerWidth; x += 24) for (let y = 6; y < innerHeight; y += 24) {
          const depth = boxes.map((r) => r.width / 2 - Math.hypot(x - r.x - r.width / 2, y - r.y - r.height / 2)), inside = depth.findLastIndex((d) => d > 0);
          const hit = document.elementFromPoint(x, y);
          if (inside < 0 || depth.some((d) => Math.abs(d) < 3) /* on the very edge the browser rounds */ || hit.closest('header, .home-text') || hit === bands[inside + 1]?.querySelector('i') /* the next pointer stands out of its ring */) continue;
          asked++;
          if (hit.closest('.band') !== bands[inside]) missed.push([x, y, inside]);
        }
        return { asked, missed: missed.slice(0, 5) };
      })()`);
      assert.ok(wrong.asked > 60, `${at}: ${wrong.asked} places`);
      assert.deepEqual(wrong.missed, [], `${at}: a place on a ring that does not lead in`);
    }
    await fit(page, [1440, 900]);
    const state = () => evaluate(`[...document.querySelectorAll('.band')].map((band) => {
      const probe = document.createElement('i'); probe.style.color = 'var(--accent)'; band.append(probe);
      const accent = getComputedStyle(probe).color; probe.remove();
      const m = new DOMMatrix(getComputedStyle(band.querySelector('svg')).transform), ticks = band.querySelector('circle').getAttribute('stroke-dasharray').split(' ').map(Number);
      const step = 360 * (ticks[0] + ticks[1]) / (2 * Math.PI * band.querySelector('circle').r.baseVal.value);
      return { turn: Math.atan2(m.b, m.a) * 180 / Math.PI / step, named: getComputedStyle(band.querySelector('b')).color === accent };
    })`);
    const only = (list, k, how) => list.forEach(({ turn, named }, i) => {
      assert.equal(named, i === k, `${how}: ring ${i} ${named ? 'has' : 'has not'} its colour`);
      if (i !== k) assert.equal(turn, 0, `${how}: ring ${i} rests`);
      else assert.ok(Math.abs(turn) > 1.9 && Math.abs(turn - Math.round(turn)) < 0.02, `${how}: whole ticks, so that one stands at the pointer again: ${turn}`);
    });
    // Not a fixed time: on a slow computer the colour is still on its way after 300 ms.
    const settled = async (k, how) => { await page.until(`document.querySelectorAll('.band')[${k}].matches('${how}')`); await evaluate('Promise.all(document.getAnimations().map((move) => move.finished.catch(() => {})))'); };
    const rests = (list) => assert.ok(list.every(({ turn, named }) => !turn && !named), 'nothing turns by itself');
    rests(await state());
    const far = await evaluate('(() => { const r = document.querySelectorAll(".band b")[1].getBoundingClientRect(); return { x: r.x + 60, y: 700 }; })()');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...far });
    await settled(1, ':hover');
    only(await state(), 1, 'pointed at, far from the name');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 200 });
    await evaluate('document.querySelector("#today a").focus()');
    await key('Tab');
    await settled(0, ':focus-visible');
    only(await state(), 0, 'reached with the keyboard');
    const seconds = 'parseFloat(getComputedStyle(document.querySelector(".band svg")).transitionDuration)';
    assert.equal(await evaluate(seconds), 0, 'no turning with reduced motion');
    await motion('no-preference');
    assert.ok(await evaluate(seconds) > 0.3);
  },
}, {
  name: "home: a line for today's cup is kept free, and moves nothing when it is filled",
  seconds: 2,
  async run(page) {
    const { evaluate } = page;
    await open(page);
    const places = () => evaluate(`[...document.querySelectorAll('h1, .home-text p, #surprise, .band b')].map((node) => { const { x, y, width, height } = node.getBoundingClientRect(); return [node.textContent, x, y, width, height].join(' '); })`);
    for (const at of ALL) {
      await fit(page, at);
      await evaluate('document.querySelector("#today").replaceChildren()');
      const before = await places();
      await evaluate(`document.querySelector('#today').replaceChildren(Object.assign(document.createElement('a'), { className: 'text-btn', href: 'kpop/#cup', textContent: "Today's cup" }))`);
      assert.deepEqual(await places(), before, `${at}`);
      const box = await evaluate(`(() => { const r = document.querySelector('#today a').getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { hit: hit?.closest('#today') !== null, height: r.height, right: r.right, off: ((top) => top('#today a') - top('#surprise'))((s) => { const g = document.createRange(); g.selectNodeContents(document.querySelector(s)); return g.getBoundingClientRect().top; }), whole: document.querySelector('#today a').scrollWidth <= Math.ceil(r.width) }; })()`);
      assert.ok(box.hit && box.whole && Math.abs(box.off) < 0.5 && box.height >= 44 && box.right <= at[0], `${at}: ${JSON.stringify(box)}`);
    }
    // Reached with the keyboard, it shows so: the box around it does not cut the line off.
    for (const at of [[390, 844], [1440, 900], [844, 390], [568, 320]]) {
      await fit(page, at);
      await evaluate('document.querySelector("#surprise").focus()');
      const beside = await page.focusRing();
      await page.key('Tab');
      assert.equal(await evaluate('document.activeElement.parentElement.id'), 'today', `${at}`);
      const ring = await page.focusRing();
      assert.ok(beside > 500 && ring > beside * 0.7, `${at}: ${ring} pixels show where the keyboard is, ${beside} at the button beside it`);
    }
    // A longer text ends in the window, on one line.
    await fit(page, [320, 640]);
    await evaluate(`document.querySelector('#today a').textContent = "Today's cup: eight songs of 2026"`);
    const long = await evaluate(`document.querySelector('#today a').getBoundingClientRect().toJSON()`);
    assert.ok(long.right <= 296 && long.height === 44, JSON.stringify(long));
  },
}, {
  name: 'home: Collection leads to the one of the side that was played last',
  seconds: 4,
  async run(page) {
    const { evaluate, navigate, until, click, text } = page;
    await open(page);
    const leads = () => evaluate(`document.querySelector('#collection').getAttribute('href')`);
    assert.equal(await leads(), 'kpop/#collection', 'nothing was played yet');
    await evaluate(`localStorage.setItem('bias-roulette.lastSide', 'elsewhere')`);
    await navigate('?again');
    await until(READY);
    assert.equal(await leads(), 'kpop/#collection', 'a damaged value leads nowhere else');
    await navigate('bollywood/#roulette');
    await until(`document.querySelector('#roulette .hint')?.textContent`);
    await navigate('?played');
    await until(READY);
    assert.equal(await leads(), 'bollywood/#collection');
    await fit(page, [390, 844]);
    const box = await evaluate(`(() => { const { width, height, y } = document.querySelector('#collection').getBoundingClientRect(), help = document.querySelector('#help').getBoundingClientRect(); return { width, height, off: y - help.y }; })()`);
    assert.ok(box.width >= 44 && box.height >= 44 && Math.abs(box.off) < 1, JSON.stringify(box));
    const look = (id) => evaluate(`(() => { const s = getComputedStyle(document.querySelector('${id}')); return [s.color, s.fontSize, s.fontWeight, s.textDecorationLine]; })()`);
    assert.deepEqual(await look('#collection'), await look('#help'), 'two words of one kind');
    await click('#collection');
    await until(`location.pathname.endsWith('/bollywood/') && document.querySelector('section#collection')?.hidden === false && document.querySelector('#colMissing')?.textContent`);
    assert.equal(await text('h1'), 'Bollywood Collection');
  },
}];
