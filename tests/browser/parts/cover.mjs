import assert from 'node:assert/strict';
import { SIZES, delay } from '../harness.mjs';

// Nothing slides over a video that plays, and the Collection scrolls from the keyboard.

const cover = SIZES.map((at) => ({
  name: `cover: messages and headers off the video ${at.join('x')}`,
  seconds: 20,
  async run({ cdp, evaluate, until, navigate, click, text, motion, size, quietScroll, checkShown }) {
    const name = at.join('x');
    await size(at);
    await motion('no-preference');
    await navigate(`kpop/?cover=${at[0]}#top100`);
    await until('document.querySelectorAll("#chart li").length >= 90');
    // Every song completes a set, so that each pull has something to say. Fetched when the page starts.
    await evaluate(`localStorage.clear()`);
    const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{
      const real = window.fetch.bind(window);
      window.fetch = async (url, options) => {
        if (!String(url).includes('sets.json')) return real(url, options);
        const { songs } = await (await real('/kpop/data/data.json')).json();
        return new Response(JSON.stringify({ sets: songs.filter((s) => s.o <= 100).map((s) => ({ id: 's' + s.o, side: 'kpop', name: 'All of number ' + s.o, items: [{ side: 'kpop', id: s.id }] })) }));
      };
    }` });
    await navigate(`kpop/?sets=${at[0]}#surprise`);
    await until('document.querySelector("#tPlayer")');
    // A resize observer runs after every frame callback and before the frame is painted: it sees what the visitor sees.
    // beside: a message was there while the whole player was on screen.
    await evaluate(`window.__toast = { beside: 0, over: 0 }; {
      const ruler = document.body.appendChild(document.createElement('div'));
      ruler.style.cssText = 'position: fixed; visibility: hidden; height: 1px';
      new ResizeObserver(() => {
        const box = document.querySelector('#tPlayer').getBoundingClientRect();
        for (const node of document.querySelectorAll('.toast')) {
          const r = node.getBoundingClientRect();
          if (box.height && box.top >= 0 && box.bottom <= innerHeight) __toast.beside++;
          if (box.height && r.left < box.right - 1 && r.right > box.left + 1 && r.top < box.bottom - 1 && r.bottom > box.top + 1) __toast.over++;
        }
      }).observe(ruler);
      let wide = 1;
      (function tick() { ruler.style.width = (wide = 3 - wide) + 'px'; requestAnimationFrame(tick); })();
    }`);
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await checkShown(`${name} Top 100`);
    await evaluate('__emit("onStateChange", 1)');
    await until('__toast.beside > 5');
    for (let y = 0; y <= 700; y += 100) await quietScroll(`scrollTo({ top: ${y}, behavior: "instant" })`);
    assert.equal(await evaluate('__toast.over'), 0, `${name}: no message over the player`);
    // The first card came from Top 100, and Roulette still starts a new visitor on Quick.
    await quietScroll('scrollTo({ top: 0, behavior: "instant" })');
    await click('#tab-roulette');
    assert.equal(await text('.tally'), '0 / 3', `${name}: a new visitor who starts on Top 100 gets the Quick round`);
    assert.equal(await evaluate('localStorage.getItem("bias-roulette.round")'), 'quick');
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });

    // Chart rows are below the player: it comes back from above, past the page header.
    await click('#tab-top100');
    await evaluate('document.querySelector("#chartBox").open = true');
    for (const [n, row] of [[2, 40], [3, 41]]) {
      await click(`#chart li:nth-child(${row}) .row`);
      await until(`__yt.length === ${n} && __yt.at(-1).plays === 1`);
      await checkShown(`${name} chart row ${row}`);
      await evaluate('__emit("onStateChange", 1)');
      await delay(700);
    }
    let covered = 0;
    for (let i = 0; i < 24; i++) {
      await quietScroll('scrollBy({ top: 25, behavior: "instant" })');
      covered = Math.max(covered, await evaluate('__view(document.querySelector("#tPlayer")).covered'));
    }
    assert.ok(covered < 1, `${name}: the page header lies ${covered} px over a video scrolled past it`);
    await quietScroll('document.querySelector("#chart li:nth-child(60)").scrollIntoView({ block: "center", behavior: "instant" })');
    assert.equal(await evaluate('Math.round(document.querySelector(".top").getBoundingClientRect().top)'), 0, `${name}: past the video the header is back`);
    // The keyboard goes back to the header while the video is under its place, just past it, or further away.
    for (const bottom of [50, 1, -10, -60, -200, -400]) {
      await quietScroll(`document.activeElement.blur(); scrollBy({ top: document.querySelector('#tPlayer').getBoundingClientRect().bottom - ${bottom}, behavior: 'instant' })`);
      await quietScroll('document.querySelector(".brand").focus({ focusVisible: true })');
      await delay(60);
      const { seen, over } = await evaluate(`(() => { const r = document.activeElement.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { seen: document.activeElement.contains(hit), over: __view(document.querySelector('#tPlayer')).covered }; })()`);
      assert.ok(seen && over < 1, `${name}: the focused header can be seen, and not over the video (${bottom}, ${over})`);
    }
  },
}));

const collection = SIZES.map((at) => ({
  name: `collection: last song, keyboard scrolling ${at.join('x')}`,
  seconds: 40,
  async run({ evaluate, until, navigate, click, motion, size, key, quietScroll, checkShown }) {
    const name = at.join('x');
    await size(at);
    await motion('no-preference');
    await navigate('kpop/?before#roulette');
    await until('document.querySelector(".spin")');
    // The Collection: the last song of the longest list, far below the player.
    await evaluate(`(async () => {
      const { artists } = await (await fetch('/kpop/data/data.json')).json();
      const star = artists.filter((a) => a.main).sort((a, b) => b.songs.length - a.songs.length)[0];
      localStorage.setItem('kpop.collection.v1', JSON.stringify({ a: [star.name], s: star.songs }));
    })()`);
    await navigate(`kpop/?list=${at[0]}#roulette`);
    await until('document.querySelector(".spin")');
    await click('#openBinder');
    await click('#binderOwned');
    await click('#binderGrid .card-open');
    assert.ok(await evaluate('document.querySelectorAll("#binderSongs .row").length') > 20);
    await click('#binderSongs li:last-child .row');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await checkShown(`${name} last song in the Collection`);
    let covered = 0;
    for (let y = 0; y <= 400; y += 25) {
      await quietScroll(`document.querySelector('#binderBody').scrollTop = ${y}`);
      covered = Math.max(covered, await evaluate('__view(document.querySelector("#binderPlayer")).covered'));
    }
    assert.ok(covered < 1, `${name}: the Collection header lies ${covered} px over the video`);
    await click('#closeBinder');
    await until('document.querySelector("#binderItem").hidden');

    // The Collection scrolls from the keyboard, wherever the focus is. It opens with the focus in the header.
    const place = 'document.querySelector("#binderBody").scrollTop';
    // It gets there, and then stays: no movement during 15 frames. On a busy computer a scroll can begin late and stand still on its way.
    const settled = async (there) => {
      await until(`((top) => ${there})(${place})`).catch(() => {}); // the place it stays at says what went wrong
      return evaluate(`(async () => { let last, same = 0; while (same < 15) { await new Promise(requestAnimationFrame); same = last === ${place} ? same + 1 : 0; last = ${place}; } return last; })()`);
    };
    const scrolls = async (what) => {
      await quietScroll(`${place} = 0`);
      // Cards that were not on screen yet have an estimated height, so the end is where it is when the scroll gets there.
      const end = '(b => b.scrollHeight - b.clientHeight)(document.querySelector("#binderBody"))';
      const max = await evaluate(end), view = await evaluate('document.querySelector("#binderBody").clientHeight');
      assert.ok(max > 0, `${name}, ${what}: there is something to scroll`);
      const seen = {}, near = (a, b) => Math.abs(a - b) < 2;
      const page = Math.min(max, view * .875), line = Math.min(max, 40);
      for (const [press, there] of Object.entries({ PageDown: `Math.abs(top - ${page}) < 2`, PageUp: 'top === 0', ArrowDown: `Math.abs(top - ${line}) < 2`,
        ArrowUp: 'top === 0', End: `top >= ${end} - 2`, Home: 'top === 0' })) {
        await key(press);
        seen[press] = await settled(there);
        if (press === 'End') seen.last = await evaluate(end);
      }
      assert.ok(near(seen.PageDown, page) && near(seen.ArrowDown, line) && seen.last > 0 && near(seen.End, seen.last)
        && !seen.PageUp && !seen.ArrowUp && !seen.Home, `${name}, ${what}: ${JSON.stringify({ max, view, ...seen })}`);
    };
    await evaluate('document.querySelector("#openBinder").focus()');
    await key('Enter');
    await evaluate('document.querySelector("#binderOwned[aria-pressed=true]")?.click()');
    assert.equal(await evaluate('!!document.activeElement.closest(".binder-head")'), true, `${name}: the Collection opens with the focus in its header`);
    await scrolls('focus as it opens');
    await evaluate('document.querySelector("[data-bt=s]").focus()');
    await key('Enter');
    await scrolls('focus on Songs');
    await evaluate('document.querySelector("#binderSearch").focus()');
    await key('PageDown');
    assert.ok(await settled('top > 100') > 100, `${name}: Page Down scrolls from the search field`);
    await click('#binderTitle');
    await scrolls('after a press on the title');
    await click('[data-bt=a]');
    await click('#binderGrid .card-open');
    assert.equal(await evaluate('document.activeElement.id'), 'binderBack');
    await scrolls('the songs of an artist');
    await key('Escape'); await key('Escape');
    assert.equal(await evaluate('document.querySelector("#binder").open'), false);
  },
}));

export default [...cover, ...collection];
