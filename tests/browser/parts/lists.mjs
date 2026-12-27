import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible, ownerOf } from '../../../pop/src/deck.js';
import { top100 } from '../../../pop/src/game.js';
import { bare } from '../../../pop/src/type.js';
import { SIDES, SIZES, delay } from '../harness.mjs';
import { atMost } from '../../slack.mjs';

// The Top 100 and the Collection: the dial and the list are one thing, every page has an address, a name leads to Spin.
// Counts come from the data, so more artists and songs change nothing here.

const { sets } = JSON.parse(await readFile(new URL('../../../data/sets.json', import.meta.url), 'utf8'));
const label = 'document.querySelector("#hubLabel").textContent', pointer = 'document.querySelector("#tuner").getAttribute("aria-valuetext")';
const chartReady = 'document.querySelectorAll("#chart .row").length >= 90';
/** A side with these cards, then a page of it. The query makes it a new page load. */
let load = 0;
async function open({ evaluate, navigate, until }, side, hash, cards, round = 'one') {
  const first = `?lists${++load}`, second = `?lists${++load}`; // the parts run side by side
  await navigate(first);
  await until(`location.search === '${first}' && document.readyState === 'complete'`);
  await evaluate(`localStorage.clear(); ${cards ? `localStorage.setItem('${side.storage}.collection.v1', ${JSON.stringify(JSON.stringify(cards))});` : ''} localStorage.setItem('bias-roulette.spin', '${round}'); 0`);
  await navigate(`${side.id}/${second}${hash}`);
  await until(`location.search === '${second}' && document.querySelector('#hub') && ${hash === '#roulette' ? 'document.querySelector(".hint")?.textContent' : hash.startsWith('#top') ? chartReady : '(document.querySelector("#colMissing")?.childElementCount + document.querySelector("#colSets")?.childElementCount > 0 || document.querySelector("#colItem")?.hidden === false)'}`);
}
const data = async (side) => JSON.parse(await readFile(new URL(`../../../${side.id}/data/data.json`, import.meta.url), 'utf8'));
const [kpop] = SIDES;
const { artists, songs } = await data(kpop), star = artists.filter((a) => a.main).sort((a, b) => b.songs.length - a.songs.length)[0];
const some = { a: [star.name, ...artists.filter((a) => a.main && a !== star).slice(0, 40).map((a) => a.name)], s: star.songs.slice(0, 5) };
const state = `[document.querySelector('#colItem').hidden, location.hash]`;
/** The row whose middle is nearest to the height of the pointer. */
const byPointer = `(() => { const p = document.querySelector('#top100').getBoundingClientRect(), all = [...document.querySelectorAll('#chart li')].filter((li) => li.checkVisibility());
  const t = document.querySelector('#tuner').getAttribute('aria-valuenow'); return { now: +t, last: all.length, rows: all.filter((li) => { const r = li.getBoundingClientRect(); return r.bottom > p.top && r.top < Math.min(p.bottom, innerHeight); }).map((li) => +li.querySelector('.row-rank').textContent) }; })()`;

/** The longest task of each step, in ms. */
const LONGEST = `(async () => {
  let most = 0;
  const seen = new PerformanceObserver((list) => { for (const e of list.getEntries()) most = Math.max(most, e.duration); });
  seen.observe({ type: 'longtask' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (s) => document.querySelector(s), out = {};
  const step = async (name, act) => { most = 0; await act(); await wait(400); out[name] = Math.round(most); };
  await step('open', () => $('#tab-collection').click());
  await step('songs', () => $('[data-show=s]').click());
  await step('scroll', async () => { for (let i = 0; i < 12; i++) { $('#collection').scrollTop += 900; await wait(60); } $('#collection').scrollTop = 1e6; await wait(200); $('#collection').scrollTop = 1e6; });
  await step('sets', () => $('[data-show=t]').click());
  await step('chart', () => $('#tab-top100').click());
  await step('chart scroll', async () => { for (let i = 0; i < 12; i++) { $('#top100').scrollTop += 700; await wait(60); } });
  seen.disconnect();
  return out;
})()`;

export default [...SIZES.map((at) => ({
  name: `lists: the dial runs along the Top 100 ${at.join('x')}`, seconds: 12,
  async run(page) {
    const { evaluate, until, size, key, click } = page;
    await size(at);
    await open(page, kpop, '#top100');
    // The list scrolls: the dial shows a rank that is in sight.
    for (const share of [0.3, 0.7, 1, 0]) {
      await evaluate(`{ const box = document.querySelector('#top100'); box.scrollTo({ top: (box.scrollHeight - box.clientHeight) * ${share}, behavior: 'instant' }); }`);
      await delay(500);
      const seen = await evaluate(byPointer);
      if (share === 0) assert.equal(await evaluate(pointer).then((t) => /^1\b|No\. 1\b/.test(t) || seen.now <= 1), true, `at the top the dial is on the first: ${JSON.stringify(seen)}`);
      assert.ok(seen.rows.some((rank) => Math.abs(rank - 1 - seen.now) <= 1), `${at.join('x')}, ${share}: ${JSON.stringify(seen)}`);
    }
    // The dial turns: the list goes there.
    await evaluate('document.querySelector("#tuner").focus()');
    for (let i = 0; i < 3; i++) await key('PageDown');
    await delay(700);
    const turned = await evaluate(byPointer);
    assert.ok(turned.now >= 5, JSON.stringify(turned));
    assert.ok(turned.rows.some((rank) => Math.abs(rank - 1 - turned.now) <= 1), `the row is in sight: ${JSON.stringify(turned)}`);
    // Top 10: the dial has ten.
    await click('#r10');
    await until(`+document.querySelector('#tuner').getAttribute('aria-valuemax') <= 10`);
    assert.equal((await evaluate(byPointer)).last, 10);
  },
})), {
  name: 'lists: a scroll before all rows of the Top 100 are drawn', seconds: 3,
  async run(page) {
    const { evaluate, size } = page;
    await size([390, 844]);
    await open(page, kpop, '#roulette');
    // Whichever moment the visitor scrolls: the rows keep their places, and the dial stands on one that is in sight.
    const drawn = await evaluate(`(async () => {
      const box = document.querySelector('#top100'), frame = () => new Promise(requestAnimationFrame), drawn = [];
      document.querySelector('#tab-top100').click();
      for (let i = 0; i < 4; i++) { await frame(); drawn.push([document.querySelectorAll('#chart .row').length, Math.round(box.scrollHeight / 100)]); box.scrollTop = 2400 + i * 9; }
      await new Promise((done) => setTimeout(done, 700));
      return [...drawn, [document.querySelectorAll('#chart .row').length, Math.round(box.scrollHeight / 100)]];
    })()`);
    assert.ok(drawn[0][0] < 100, 'the first rows come first');
    for (const [, height] of drawn) assert.ok(Math.abs(height - drawn.at(-1)[1]) <= 6, `rows drawn, height of the list in hundreds of pixels: ${JSON.stringify(drawn)}`);
    const seen = await evaluate(byPointer);
    assert.ok(seen.rows.some((rank) => Math.abs(rank - 1 - seen.now) <= 1), JSON.stringify(seen));
  },
}, {
  name: 'lists: a tab answers as soon as a side can be spun, however long the browser looks in its cache', seconds: 3,
  async run(page) {
    const { evaluate, until, cdp } = page;
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'if (globalThis.caches) caches.match = () => new Promise(() => {});' });
    await open(page, kpop, '#roulette');
    await evaluate('document.querySelector("#tab-top100").click()');
    await until(chartReady, 3000);
    assert.equal(await evaluate('document.querySelector("#top100").checkVisibility()'), true);
  },
}, {
  name: 'lists: Back returns to the same place of the Collection', seconds: 12,
  async run(page) {
    const { evaluate, until, click, key, size } = page;
    await size([390, 844]);
    await open(page, kpop, '#collection', some);
    const box = 'document.querySelector("#collection")', last = some.a.at(-1);
    await evaluate(`document.querySelector('[data-open="${last}"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await delay(100);
    const height = `document.querySelector('[data-open="${last}"]').getBoundingClientRect().top`, place = await evaluate(height);
    assert.ok(await evaluate(`${box}.scrollTop`) > 100);
    await click(`[data-open="${last}"]`);
    await until('!document.querySelector("#colItem").hidden');
    assert.deepEqual(await evaluate(state), [false, `#collection=${encodeURIComponent(`a.${last}`)}`]);
    assert.equal(await evaluate(`${box}.scrollTop`), 0);
    const same = async (how) => {
      await until(`document.querySelector('#colItem').hidden`);
      await delay(100);
      const now = await evaluate(height);
      assert.ok(Math.abs(now - place) < 3, `${how}: ${now}, was ${place}. ${JSON.stringify(await evaluate(`[${box}.scrollTop, [...document.querySelectorAll('#colWon li')].slice(0, 45).filter((_, i) => i % 3 === 0).map((li) => Math.round(li.getBoundingClientRect().height))]`))}`);
      assert.deepEqual(await evaluate('[document.activeElement.dataset.open, location.hash]'), [last, '#collection'], how);
    };
    await evaluate('history.back()');
    await same('Back in the browser');
    await evaluate('history.forward()');
    await until(`!document.querySelector('#colItem').hidden`);
    await click('#colBack');
    await same('the button');
    await key('Enter');
    await until(`!document.querySelector('#colItem').hidden`);
    await key('Escape');
    await same('Escape');
    // Another mode and back: the page of the artist is still there.
    await click(`[data-open="${last}"]`);
    await click('#tab-top100');
    await click('#tab-collection');
    assert.deepEqual(await evaluate(state), [false, `#collection=${encodeURIComponent(`a.${last}`)}`]);
    // An address of a name that is not there shows the list.
    await open(page, kpop, '#collection=a.Nobody', some);
    assert.equal(await evaluate('document.querySelector("#colItem").hidden'), true);
  },
}, ...SIDES.map((side) => ({
  name: `lists: from the Collection to Spin ${side.id}`, seconds: 15,
  async run(page) {
    const { evaluate, until, click, text, checkShown } = page, all = await data(side);
    // Nothing won yet: one line, every name, and the hub leads to Spin.
    await open(page, side, '#collection');
    assert.equal(await text('#colCount'), '0');
    assert.ok(await text('#colNote'));
    assert.equal(await evaluate(label), 'Spin');
    assert.equal(await evaluate('document.querySelector("#colPicture").checkVisibility()'), false, 'no picture of nothing');
    await click('#hub');
    await until('!document.querySelector("#roulette").hidden');
    // A name that is not won: the dial of Spin stands on it, nothing is won by that.
    await click('#tab-collection');
    const name = (await text('#colMissing .name-btn:nth-of-type(3)')).trim();
    await evaluate('document.querySelector("#colMissing .name-btn:nth-of-type(3)").click()');
    await until(`!document.querySelector('#roulette').hidden && ${pointer}?.includes(${JSON.stringify(name)})`);
    assert.ok([`Choose ${name}`, 'Choose this one'].includes(await text('.take')), await text('.take')); // a long name does not fit there
    assert.equal(await evaluate('location.hash'), '#roulette');
    assert.equal(await evaluate(`localStorage.getItem('${side.storage}.collection.v1')`), null);
    // A song: the dial stands on the artist, and the line names the song.
    await click('#tab-collection');
    await click('[data-show=s]');
    await until('document.querySelector("#colMissing .name-btn")');
    const song = await evaluate('document.querySelector("#colMissing .name-btn").firstChild.textContent.trim()');
    await evaluate('document.querySelector("#colMissing .name-btn").click()');
    await until('!document.querySelector("#roulette").hidden || !document.querySelector("#top100").hidden');
    if (!await evaluate('document.querySelector("#roulette").hidden')) assert.ok((await text('#roulette .hint')).includes(song), `${side.id}: ${await text('#roulette .hint')}`);
    // "Spin for one of theirs" draws one of the songs of that artist.
    const own = all.artists.filter((a) => a.songs.length > 3 && (a.main ?? true))[0];
    await open(page, side, '#collection', { a: [own.name], s: [] });
    await click('#colWon .card-open');
    await until('!document.querySelector("#colItem").hidden');
    assert.match(await text('#colItem .by'), /^None of (their|its) \d+ songs yet$/);
    assert.equal(await evaluate('document.querySelectorAll("#colRest .name-btn").length > 1'), true);
    for (const at of [[320, 640], [844, 390], [1440, 900], [390, 844]]) {
      await page.size(at);
      await delay(100);
      assert.ok(await evaluate('(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(document.querySelector("#collection"))'), `${at.join('x')}: nothing is wider than the page`);
    }
    assert.match(await evaluate(label), /^Spin for one of (theirs|its songs)$/);
    await click('#hub');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.ok(own.songs.includes(await evaluate('__yt[0].videoId')), 'the song is one of theirs');
    await checkShown(`${side.id}: a spin for one of theirs`);
    assert.deepEqual(await evaluate('__csp'), []);
  },
})), ...[[390, 844], [320, 640], [844, 390], [1440, 900]].map((at) => ({
  name: `lists: a name from the Collection never drops a round unasked ${at.join('x')}`, seconds: 15,
  async run(page) {
    const { evaluate, until, click, text, key, size } = page, spinShown = '!document.querySelector("#roulette").hidden';
    const asked = '!!document.querySelector("#roulette dialog")?.open', finalists = '((list) => [list.checkVisibility(), list.innerText, list.querySelectorAll(".on").length].join())(document.querySelector(".finalists"))';
    /** Press a name of the Collection that is not won: an artist. */
    const pressName = async () => {
      await click('#tab-collection');
      const name = (await text('#colMissing .name-btn:nth-of-type(3)')).trim();
      await evaluate('document.querySelector("#colMissing .name-btn:nth-of-type(3)").click()');
      await until(`${spinShown} && location.hash === '#roulette'`);
      return name;
    };
    await size(at);
    await open(page, kpop, '#roulette', null, 'full');
    // Halfway through a showdown: all five finalists, and one hit.
    for (let spin = 1; spin <= 6; spin++) {
      await click('#hub');
      await until(`document.querySelectorAll('.finalists li:not(.empty)').length === ${Math.min(spin, 5)} && document.querySelectorAll('.finalists .on').length === ${Math.max(0, spin - 5)} && ${label} === 'Spin'`);
    }
    const before = await evaluate(finalists), on = await evaluate(pointer);
    const kept = async (how) => {
      assert.equal(await evaluate(asked), false, how);
      assert.equal(await evaluate(finalists), before, `${how}: the finalists are still there`);
      assert.equal(await evaluate(pointer), on, `${how}: and the dial stands where it stood`);
      assert.equal(await evaluate(`document.querySelector('.finalists').checkVisibility() && ${label}`), 'Spin', how);
    };
    let name = await pressName();
    await delay(100);
    assert.equal(await evaluate(finalists), before, 'nothing is dropped before the visitor says so');
    await until(asked, 2000);
    assert.ok((await text('#roulette dialog')).includes(name), await text('#roulette dialog'));
    assert.deepEqual(await evaluate('__targets()'), [], 'a thumb reaches both answers');
    // In a window as low as a phone on its side the sheet may lie over the last ones.
    if (at[1] > 400) assert.ok(await evaluate('document.querySelector("#roulette dialog").getBoundingClientRect().top > document.querySelector(".finalists").getBoundingClientRect().bottom'), 'the finalists are in sight above it');
    assert.equal(await evaluate('(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(document.querySelector("#roulette dialog"))'), true);
    await page.shot(`asked-${at.join('x')}`);
    assert.equal(await evaluate('document.activeElement.hasAttribute("data-close")'), true, 'Enter drops nothing');
    await key('Enter');
    await until(`!${asked}`);
    await kept('the first answer');
    assert.equal(await evaluate('document.activeElement.id'), 'hub', 'the keyboard goes on at the hub');
    await pressName();
    await until(asked, 2000);
    await key('Escape');
    await until(`!${asked}`);
    await kept('Escape');
    // Back in the browser, with the question still open.
    await pressName();
    await until(asked, 2000);
    await evaluate('history.back()');
    await until('!document.querySelector("#collection").hidden && !document.querySelector("dialog[open]")');
    await click('#tab-roulette');
    await kept('Back');
    // A spin for one artist asks as well.
    await evaluate(`location.hash = 'roulette=' + encodeURIComponent(${JSON.stringify(`spin.${star.name}`)})`);
    await until(asked, 2000);
    await click('#roulette dialog [data-close]');
    await kept('a spin for one artist');
    // It goes on: the next hit counts.
    await click('#hub');
    await until(`document.querySelectorAll('.finalists .on').length === 2 && ${label} === 'Spin'`);
    // And with a yes the dial stands on the name.
    name = await pressName();
    await until(asked, 2000);
    await click('#roulette dialog .yes');
    await until(`${pointer} === ${JSON.stringify(name)}`);
    assert.deepEqual(await evaluate(`[document.querySelector('.finalists').hidden, document.querySelector('.take').hidden, document.activeElement.id]`), [true, false, 'hub']);
    // A video stays too, the same one, until the visitor says so.
    await evaluate(`document.querySelector('#settings [value=one]').click()`);
    await click('#hub');
    await until(`__yt.length === 1 && ${label} === 'Spin again'`);
    const title = await text('#roulette .watch h2'), there = `!__yt[0].destroyed && __yt[0].frame.checkVisibility()`;
    name = await pressName();
    await until(asked, 2000);
    await page.shot(`asked-video-${at.join('x')}`);
    await click('#roulette dialog [data-close]');
    assert.deepEqual([await evaluate(there), await text('#roulette .watch h2'), await evaluate('__yt.length')], [true, title, 1], 'the same video is there');
    await pressName();
    await until(asked, 2000);
    await click('#roulette dialog .yes');
    await until(`__yt[0].destroyed && ${pointer} === ${JSON.stringify(name)}`);
    // Nothing is under way any more, so nothing is asked.
    await pressName();
    assert.equal(await evaluate(asked), false);
    assert.deepEqual(await evaluate('__csp'), []);
  },
})), ...[[390, 844], [844, 390], [1440, 900]].map((at) => ({
  name: `lists: a song of nobody on the dial is shown in the Top 100 ${at.join('x')}`, seconds: 15,
  async run(page) {
    const { evaluate, until, click, text, size } = page;
    await size(at);
    const nobodys = ({ songs, artists }) => songs.filter((s) => !ownerOf(s, artists));
    const sides = await Promise.all(SIDES.map(async (side) => { const all = await data(side); return { side, all, none: nobodys(collectible(all, DECKS[side.id].pool)) }; }));
    // Whether there are such songs is up to the data. When there are none, No. 50 of K-pop loses its artists, in the page as well.
    if (!sides.some(({ none }) => none.length)) {
      const [first] = sides, song = top100(first.all.songs)[49];
      for (const artist of first.all.artists) artist.songs = artist.songs.filter((id) => id !== song.id);
      first.none = nobodys(collectible(first.all, DECKS[first.side.id].pool));
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{ const real = fetch; window.fetch = async (address, ...rest) => {
        const answer = await real(address, ...rest);
        if (!/\\/kpop\\/data\\/(start\\.|data\\.json)/.test(answer.url)) return answer;
        const data = await answer.json(), id = ${JSON.stringify(song.id)};
        for (const one of data.top ?? []) if (one.id === id) one.of = [];
        for (const artist of data.artists) if (artist.songs) artist.songs = artist.songs.filter((other) => other !== id);
        return new Response(JSON.stringify(data));
      }; }` });
    }
    let met = 0;
    for (const { side, all, none } of sides) {
      if (!none.length) continue;
      met++;
      const song = none.at(-1), smallest = [10, 50, 100].find((n) => top100(all.songs).indexOf(song) < n);
      const there = async (how, range) => {
        await until(`!document.querySelector('#top100').hidden && ${chartReady}`);
        await delay(700); // the dial runs there
        const seen = await evaluate(`(() => { const li = document.querySelector('#chart li.at'), r = li.getBoundingClientRect(), box = document.querySelector('#top100').getBoundingClientRect();
          return { at: li.dataset.id, whole: r.top >= box.top - 1 && r.bottom <= box.bottom + 1, dial: ${pointer}, range: document.querySelector('#top100 .range [aria-pressed=true]').id, hash: location.hash, said: document.querySelector('#topAnnounce').textContent }; })()`);
        assert.deepEqual({ ...seen, said: seen.said.includes(song.t) }, { at: song.id, whole: true, dial: `No. ${song.o}, ${song.t} by ${song.by}`, range: `r${range}`, hash: '#top100', said: true }, `${side.id}, ${how}`);
      };
      const press = async () => {
        await click('#tab-collection');
        await click('[data-show=s]');
        await evaluate(`{ const n = document.querySelector('#colSearch'); n.value = ${JSON.stringify(song.t)}; n.dispatchEvent(new Event('input')); }`);
        const name = `[...document.querySelectorAll('#colMissing .name-btn')].find((n) => n.firstChild.textContent.trim() === ${JSON.stringify(bare(song.t))} && n.textContent.includes(${JSON.stringify(song.by)}))`;
        await until(`!!${name}`);
        await evaluate(`${name}.click()`);
      };
      await open(page, side, '#collection');
      await press();
      await there('the first visit', 100);
      await page.shot(`nobody-${side.id}-${at.join('x')}`);
      // A video that is there stays, and a shorter chart grows as far as it must.
      await click('#r10');
      await click('#hub');
      await until(`__yt.length === 1 && ${label} === 'Pick another'`);
      await press();
      await there('from a Top 10', smallest);
      assert.equal(await evaluate('!__yt[0].destroyed && !document.querySelector("#tResult").hidden && __yt.length'), 1, 'the video of before is there');
      assert.equal(await evaluate(`localStorage.getItem('${side.storage}.range')`), '10', 'what the visitor chose stays saved');
      // From another side, and from the page of the song when it is won.
      await evaluate(`location.hash = 'roulette=s.${song.id}'`);
      await there('an address of Spin', smallest);
      await open(page, side, `#collection=s.${song.id}`, { a: [], s: [song.id] });
      await until(`!document.querySelector('#colItem').hidden`);
      assert.equal(await evaluate(label), 'Top 100');
      await click('#hub');
      await there('its own page', 100);
    }
    assert.ok(met, 'there are such songs');
  },
})), ...[[390, 844]].map((at) => ({
  name: `lists: "Next" is the song that comes next ${at.join('x')}`, seconds: 5,
  async run(page) {
    const { evaluate, until, click, text, size } = page, top = top100(songs);
    await size(at);
    await open(page, kpop, '#top100');
    // The last one of a Top 10: next is the first. In a longer chart it is number 11.
    await click('#r10');
    await evaluate('document.querySelectorAll("#chart .row")[9].click()');
    await until('__yt.length === 1');
    assert.equal(await text('#tNext'), `Next: ${bare(top[0].t)}`);
    const wanted = async (at) => {
      assert.equal(await text('#tNext'), `Next: ${bare(top[at].t)}`);
      const from = await evaluate('__yt.length');
      await click('#tNext');
      await until(`__yt.length === ${from + 1}`);
      assert.equal(await evaluate('__yt.at(-1).videoId'), top[at].id);
    };
    await click('#r50');
    await wanted(10);
    await evaluate('document.querySelectorAll("#chart .row")[9].click()');
    await click('#r10');
    await wanted(0);
    await evaluate('document.querySelectorAll("#chart .row")[9].click()');
    await evaluate(`location.hash = 'top100=s.${top[70].id}'`);
    await until('document.querySelector("#r100").getAttribute("aria-pressed") === "true"');
    await wanted(10);
  },
})), ...[...SIZES, [320, 640]].map((at) => ({
  name: `lists: the keyboard stays in sight when a row plays ${at.join('x')}`, seconds: 10,
  async run(page) {
    const { evaluate, until, key, size } = page;
    const held = `(() => { const n = document.activeElement, r = n.getBoundingClientRect(), box = n.closest('.mode')?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
      return { on: n.id || n.className, seen: r.height > 0 && r.top >= box.top - 1 && r.bottom <= Math.min(box.bottom, innerHeight) + 1 }; })()`;
    await size(at);
    await open(page, kpop, '#top100');
    for (const row of [57, 100]) {
      await evaluate(`document.querySelectorAll('#chart .row')[${row - 1}].focus()`);
      await delay(100);
      const from = await evaluate('__yt.length');
      await key('Enter');
      await until(`__yt.length === ${from + 1} && __yt.at(-1).plays === 1`);
      const { on, seen } = await evaluate(held);
      assert.ok(seen && ['tNext', 'hub'].includes(on), `row ${row}: the focus is on ${on}, in sight: ${seen}`);
      await page.checkShown(`row ${row}`);
      assert.ok(await page.focusRing() > 40, 'and it is seen');
    }
    await page.shot(`row-played-${at.join('x')}`);
    // The same in the Collection: the last song of a long page.
    await open(page, kpop, `#collection=a.${encodeURIComponent(star.name)}`, { a: [star.name], s: star.songs });
    await until('document.querySelectorAll("#colSongs .row").length > 5');
    await evaluate('[...document.querySelectorAll("#colSongs .row")].at(-1).focus()');
    await delay(100);
    await key('Enter');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.deepEqual(await evaluate(held), { on: 'colBack', seen: true });
    await page.shot(`song-played-${at.join('x')}`);
  },
})), {
  name: 'lists: sets are in the Collection', seconds: 12,
  async run(page) {
    const { evaluate, until, click, text } = page, own = sets.filter((s) => s.side === 'kpop' || s.side === 'bridge'), done = sets.find((s) => s.side === 'kpop'), bridge = sets.find((s) => s.side === 'bridge' && s.items.some((i) => i.side !== 'kpop') && s.items.some((i) => i.side === 'kpop'));
    await open(page, kpop, '#collection=sets', { a: [], s: [...done.items.map((i) => i.id), bridge.items.find((i) => i.side === 'kpop').id] });
    await until('document.querySelectorAll("#colSets li").length > 1');
    assert.equal(await evaluate('document.querySelectorAll("#colSets li").length'), own.length);
    const row = (id) => `#colSets [data-open="${id}"]`;
    assert.equal(await text(`${row(done.id)} .set-count`), `${done.items.length} of ${done.items.length}`);
    assert.equal(await evaluate(`document.querySelector('${row(done.id)}').parentElement.className`), 'complete');
    assert.equal(await evaluate(`document.querySelectorAll('${row(done.id)} .hits .on').length`), done.items.length);
    await evaluate(`document.querySelector('${row(bridge.id)}').click()`);
    assert.equal((await text('#colItem h2')).trim(), bridge.name);
    // A song of another side says so, and leads there.
    const other = bridge.items.find((i) => i.side !== 'kpop');
    assert.ok((await text('#colRest')).includes(other.t), await text('#colRest'));
    await evaluate(`[...document.querySelectorAll('#colRest .name-btn')].find((n) => n.textContent.includes(${JSON.stringify(other.t)})).click()`);
    await until(`location.pathname.startsWith('/${other.side}/') && location.hash === '#roulette' && document.querySelector('.hint')?.textContent`);
    assert.ok((await text('#roulette .hint')).includes(other.t), await text('#roulette .hint'));
  },
}, {
  name: 'lists: one search finds artists and songs', seconds: 8,
  async run(page) {
    const { evaluate, until, text, key } = page;
    await open(page, kpop, '#collection', some);
    const type = async (words) => { await evaluate(`{ const n = document.querySelector('#colSearch'); n.focus(); n.value = ${JSON.stringify(words)}; n.dispatchEvent(new Event('input')); }`); await delay(250); };
    const missing = artists.find((a) => a.main && !some.a.includes(a.name)), song = songs.find((s) => !some.s.includes(s.id));
    await type(missing.name.toUpperCase());
    assert.ok((await text('#colMissing')).includes(missing.name));
    await type(song.t);
    await until('document.querySelector("#colMissing").childElementCount > 0');
    assert.ok((await text('#colMissing')).includes(song.t.replace(/ \(.*/, '')), await text('#colMissing'));
    await type(star.name);
    assert.equal(await evaluate(`!!document.querySelector('#colWon [data-open="${star.name}"]')`), true, 'and what is won');
    await type('xyzq');
    assert.match(await text('#colNote'), /xyzq/);
    await key('Escape');
    await until('document.querySelector("#colSearch").value === "" && document.querySelector("#colNote").hidden');
  },
}, {
  name: 'lists: the End key reaches the last name of a long list', seconds: 6,
  async run(page) {
    const { evaluate, until, key, click } = page, [, pop] = SIDES, box = 'document.querySelector("#collection")';
    await open(page, pop, '#collection', { a: ['Nobody'], s: [] });
    await click('[data-show=s]');
    await until('document.querySelector("#colMissing .name-btn")');
    const count = +(await page.text('#colOf')).replace(/\D/g, ''), names = 'document.querySelectorAll("#colMissing .name-btn").length';
    assert.ok(count > 500 && await evaluate(names) < 500, 'a long list begins with the first names');
    await delay(300); // the height is known with the next picture
    const full = await evaluate(`${box}.scrollHeight`);
    await evaluate('document.querySelector("[data-show=s]").focus()');
    await key('End');
    await until(`${names} === ${count} && ${box}.scrollHeight - ${box}.clientHeight - ${box}.scrollTop < 2`);
    const real = await evaluate(`${box}.scrollHeight`);
    assert.ok(Math.abs(full - real) < real * 0.15, `the scroll bar was right from the start: ${full} of ${real}`);
    assert.ok(await evaluate('document.querySelector("#colMissing > :last-child .name-btn:last-child, #colMissing > div:last-of-type .name-btn:last-child").getBoundingClientRect().bottom <= innerHeight'), 'the last name is in sight');
  },
}, {
  name: 'lists: the Passport as a picture', seconds: 8,
  async run(page) {
    const { evaluate, click, until } = page;
    await open(page, kpop, '#collection', { a: [star.name], s: [] });
    const size = await evaluate(`(async () => { const { dials, drawPassport } = await import('/src/passport-picture.js'), all = await dials(), bitmap = await createImageBitmap(await drawPassport());
      return { size: [bitmap.width, bitmap.height], won: all.map((side) => side.won.filter(Boolean).length), counts: all.every((side) => side.count > 50), names: all.map((side) => side.label) }; })()`);
    assert.deepEqual(size, { size: [1080, 1350], won: [1, 0, 0, 0], counts: true, names: SIDES.map((side) => side.label) });
    await evaluate(`window.__saved = null; HTMLAnchorElement.prototype.click = function () { window.__saved = this.download; }; 0`);
    await click('#colPicture');
    await until('window.__saved');
    assert.equal(await evaluate('window.__saved'), 'bias-roulette-passport.png');
    assert.deepEqual(await evaluate('__csp'), []);
  },
}, {
  name: 'lists: a long list opens and scrolls without a long wait on a slow phone', seconds: 60, alone: true,
  async run(page) {
    const { evaluate, size, cdp, until } = page;
    await size([390, 844]);
    const notes = [];
    for (const side of SIDES) {
      const all = await data(side), cards = { a: all.artists.map((a) => a.name), s: all.songs.map((s) => s.id) };
      for (const [what, mine] of [['nothing won', null], ['everything won', cards]]) {
        // Other programs use the same computer, so a wait has to come back in each of five runs to count.
        let longest = null;
        for (let run = 0; run < 5 && !(longest && Math.max(...Object.values(longest)) <= atMost(200)); run++) {
          await open(page, side, '#roulette', mine);
          await cdp('Emulation.setCPUThrottlingRate', { rate: 4 });
          const now = await evaluate(LONGEST);
          await cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
          longest = Object.fromEntries(Object.entries(now).map(([step, ms]) => [step, Math.min(ms, longest?.[step] ?? ms)]));
        }
        notes.push(`${side.id}, ${all.artists.length} artists, ${all.songs.length} songs, ${what}: ${JSON.stringify(longest)}`);
        const worst = Math.max(...Object.values(longest));
        assert.ok(worst <= atMost(200), `a task of ${worst} ms\n${notes.join('\n')}`);
      }
    }
    return notes.join('\n      ');
  },
}];
