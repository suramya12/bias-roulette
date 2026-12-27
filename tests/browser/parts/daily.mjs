import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { codeOf, encodeCup } from '../../../pop/src/cup/link.js';
import { createCup } from '../../../pop/src/cup/rules.js';
import { dayOf, sideOf } from '../../../src/daily.js';
import { cupsOf } from '../choices.mjs';
import { SIDES, delay } from '../harness.mjs';

// Today's cup from the home page to the result and back, your ranking, and the sets: with whatever songs there are today.

const storageOf = Object.fromEntries(SIDES.map(({ id, storage }) => [id, storage])), labelOf = Object.fromEntries(SIDES.map(({ id, label }) => [id, label]));
const data = Object.fromEntries(await Promise.all(SIDES.map(async ({ id }) => [id, collectible(JSON.parse(await readFile(new URL(`../../../${id}/data/data.json`, import.meta.url), 'utf8')), DECKS[id].pool)])));
const { sets } = JSON.parse(await readFile(new URL('../../../data/sets.json', import.meta.url), 'utf8'));

/** The pages loaded from now on believe that it is this time. */
async function clock(page, text) {
  if (page.clock) await page.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: page.clock });
  const shift = Date.parse(text) - Date.now();
  page.clock = (await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{ const Real = Date; window.__shift = ${shift}; window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + window.__shift); } static now() { return Real.now() + window.__shift; } }; }` })).identifier;
}
let load = 0;
async function go({ navigate, until }, address, ready) {
  const [path, hash = ''] = address.split('#'), mark = `?daily${++load}`;
  await navigate(`${path}${mark}${hash && `#${hash}`}`);
  await until(`(location.search === '${mark}' || ${JSON.stringify(ready)}.includes('pathname')) && (${ready})`);
}
const link = 'document.querySelector("#today a")', home = `document.querySelectorAll('.band small > span').length > 4 && !!${link}`;
const pair = '[...document.querySelectorAll(".cup-pair .cup-sleeve strong")].filter((node) => node.getClientRects().length).map((node) => node.textContent)';
const inCup = (side) => `location.pathname === '/${side}/' && ${pair}.length === 2`, over = '!!document.querySelector(".cup-result h2")?.getClientRects().length';
const cupsIn = (side) => `(JSON.parse(localStorage.getItem('${storageOf[side]}.cup'))?.cups ?? [])`;
/** From the match on screen to the result: always the first song. -> every pair of names, in the order they were asked */
async function play({ evaluate, until }, side) {
  const asked = [];
  for (let from = await evaluate(`${cupsIn(side)}[0]?.picks.length ?? 0`); from < 7; from++) {
    await until(`${pair}.length === 2 && !document.querySelector('.won')`);
    asked.push(await evaluate(pair));
    await until(`(() => { const n = () => ${cupsIn(side)}[0].picks.length; if (n() === ${from}) document.querySelector('.cup-pair .cup-sleeve').click(); return n() === ${from + 1}; })()`);
  }
  await until(over);
  return asked;
}

export default [{
  name: "daily: the same eight songs for two visitors, others the next day, and a text that names none", seconds: 25,
  async run(page) {
    const { evaluate, until, click } = page, seen = [];
    const day = '2027-03-10', next = '2027-03-11', side = sideOf(day);
    for (const at of [`${day}T08:00:00`, `${day}T21:30:00`]) {
      await clock(page, at);
      await go(page, '', home);
      await evaluate('localStorage.clear()'); // somebody who was never here
      await go(page, '', home);
      assert.equal(await evaluate(`${link}.textContent`), `Today’s cup: ${labelOf[side]}`);
      await click('#today a');
      await until(inCup(side));
      const [entry] = await evaluate(cupsIn(side));
      seen.push([entry.cup, await play(page, side)]);
    }
    assert.deepEqual(seen[0], seen[1], 'the same songs in the same order');
    const codes = new Map(data[side].songs.map((song) => [codeOf(song.id), song])), eight = seen[0][0].split('.')[2].match(/.{5}/g).map((code) => codes.get(code));
    assert.equal(new Set(eight).size, 8);
    assert.ok(eight.every((song) => song.o <= 100));

    assert.match(await evaluate('document.querySelector(".cup-over").textContent'), /^Today’s champion$/, 'one day is no row');
    await evaluate(`window.__copied = null; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.__copied = text; } } }); 0`);
    await click('.cup-actions .pull');
    await until('window.__copied');
    const text = await evaluate('window.__copied'), [words, address] = text.split('\n');
    assert.ok(words.includes(labelOf[side]) && words.includes('10 March'), words);
    for (const { t } of eight) assert.ok(!words.includes(t), `"${t}" is in: ${words}`);
    assert.ok(address.includes(`/${side}/#cup=${seen[0][0]}`), `the link leads to the same cup: ${address}`);
    // The device has a share sheet: the same words, and the link beside them.
    await evaluate(`Object.defineProperty(navigator, 'share', { configurable: true, value: async (what) => { window.__shared = what; } }); 0`);
    await evaluate(`document.querySelector('.cup-actions .pull').click()`);
    await delay(200);
    const shared = await evaluate('window.__shared ?? null');
    if (shared) assert.equal(shared.text, words);
    // The picture on a device with a share sheet: what is written beside it names no song either.
    await evaluate(`{ const media = window.matchMedia; window.matchMedia = (query) => (query === '(pointer: coarse)' ? { matches: true } : media.call(window, query)); window.__shared = null; Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true }); document.querySelector('.cup-save').click(); }`);
    await until('window.__shared');
    const { title, count } = await evaluate('({ title: window.__shared.title, count: window.__shared.files.length })');
    assert.equal(count, 1);
    assert.ok(title.includes(labelOf[side]) && title.includes('10 March'), title);
    for (const { t } of eight) assert.ok(!title.includes(t), `"${t}" is in: ${title}`);

    // The day after, yesterday's cup is still there and says whose champion that is: on a page that stayed open, and on a new one.
    const line = 'document.querySelector(".cup-over").textContent';
    await evaluate('window.__shift += 864e5; document.dispatchEvent(new Event("visibilitychange"))');
    assert.equal(await evaluate(line), 'Champion of 10 March');
    await clock(page, `${next}T00:05:00`);
    await go(page, `${side}/#cup`, over);
    assert.equal(await evaluate(line), 'Champion of 10 March');
    // Three days later the text to send still names none.
    await clock(page, '2027-03-13T12:00:00');
    await go(page, `${side}/#cup`, over);
    assert.equal(await evaluate(line), 'Champion of 10 March');
    await evaluate(`Object.defineProperty(navigator, 'share', { configurable: true, value: async (what) => { window.__shared = what; } }); document.querySelector('.cup-actions .pull').click()`);
    await until('window.__shared');
    assert.equal(await evaluate('window.__shared.text'), words);

    // The page of the side comes from the past day: the link of the home page leads to the new cup, on another side.
    await clock(page, `${next}T00:10:00`);
    await go(page, '', home);
    assert.equal(await evaluate(`${link}.textContent`), `Today’s cup: ${labelOf[sideOf(next)]}`);
    await click('#today a');
    await until(inCup(sideOf(next)));
    assert.notEqual((await evaluate(cupsIn(sideOf(next))))[0].cup, seen[0][0]);
    await play(page, sideOf(next));
    assert.equal(await evaluate('document.querySelector(".cup-over").textContent'), 'Today’s champion. 2 days in a row');
    await evaluate('window.__shift += 864e5; document.dispatchEvent(new Event("visibilitychange"))');
    assert.equal(await evaluate(line), 'Champion of 11 March', 'the days in a row are for the champion of today');
    const champion = await evaluate('document.querySelector(".cup-large").textContent');
    await go(page, '', home);
    assert.deepEqual(await evaluate('[...document.querySelector("#today").children].map((node) => node.textContent)'), [`Today’s cup: ${champion}`, '2 days in a row']);
    // Played: the link leads to the result, not to the cup from the beginning.
    await click('#today a');
    await until(`location.pathname === '/${sideOf(next)}/' && ${over}`);
  },
}, {
  name: 'daily: another side sends the visitor on, and a home page that stayed open knows the new day', seconds: 8,
  async run(page) {
    const { evaluate, until } = page, day = '2027-03-10', other = SIDES.map(({ id }) => id).find((id) => id !== sideOf(day));
    await clock(page, `${day}T23:59:00`);
    await go(page, `${other}/#cup=today`, inCup(sideOf(day)));
    assert.equal(await evaluate('location.hash'), '#cup', 'the address is not one that means something else tomorrow');
    await go(page, '', home);
    await evaluate('window.__shift += 5 * 60000; document.dispatchEvent(new Event("visibilitychange"))');
    await until(`${link}.textContent === ${JSON.stringify(`Today’s cup: ${labelOf[sideOf('2027-03-11')]}`)}`);
    assert.equal(await evaluate(`${link}.getAttribute('href')`), `${sideOf('2027-03-11')}/#cup=today`);
  },
}, {
  name: 'daily: on the home page it moves nothing and stays in the window, before and after it was played', seconds: 6,
  async run(page) {
    const { evaluate, size } = page, today = dayOf(), side = sideOf(today), before = new Date();
    const back = (n) => dayOf(new Date(before.getFullYear(), before.getMonth(), before.getDate() - n, 12));
    const places = () => evaluate(`[...document.querySelectorAll('h1, .home-text p, #surprise, .band b')].map((node) => { const { x, y, width, height } = node.getBoundingClientRect(); return [node.textContent, x, y, width, height].join(' '); })`);
    const sizes = [[320, 640], [390, 844], [390, 740], [375, 667], [320, 568], [844, 390], [667, 375], [568, 320], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]];
    await go(page, '', home);
    const were = [];
    for (const at of sizes) { await size(at); were.push(await places()); assert.ok(await evaluate(`${link}.scrollWidth <= ${link}.clientWidth || getComputedStyle(document.querySelector('#today .whose')).position === 'absolute'`), `${at}: the side is whole`); }
    const cup = encodeCup('song', createCup(data[side].songs.slice(0, 8).map((song) => codeOf(song.id))));
    await evaluate(`localStorage.setItem('bias-roulette.daily.v1', ${JSON.stringify(JSON.stringify({ v: 1, done: [today, back(1), back(2)], cups: { [today]: { side, cup, champion: 'A song with a name that nobody will ever get onto one line of a phone' } } }))}); 0`);
    await go(page, '', home);
    let rows = 0;
    for (const [i, at] of sizes.entries()) {
      await size(at);
      assert.deepEqual(await places(), were[i], `${at}: nothing moved`);
      const seen = await evaluate(`(() => { const box = (node) => { const { left, right, top, bottom, height } = node.getBoundingClientRect(); return { left, right, top, bottom, height }; }, row = document.querySelector('#today small'), whose = document.querySelector('#today .whose');
        return { link: box(${link}), row: row.classList.contains('sr-only') ? null : box(row), under: document.querySelector('#today').classList.contains('under') ? box(whose) : null, pointer: box(document.querySelector('.band i')), side: document.documentElement.classList.contains('side') }; })()`);
      assert.ok(seen.link.right <= at[0] - 12 && seen.link.height >= 44, `${at}: ${JSON.stringify(seen)}`);
      if (seen.side) assert.ok(seen.link.right <= seen.pointer.left, `${at}: before the first ring: ${JSON.stringify(seen)}`);
      if (seen.row) { rows++; assert.ok(seen.side ? seen.row.bottom <= at[1] : seen.row.bottom <= seen.pointer.top, `${at}: ${JSON.stringify(seen)}`); }
      if (seen.row && seen.under) assert.ok(seen.row.top >= seen.under.bottom - 3, `${at}: ${JSON.stringify(seen)}`);
    }
    assert.ok(rows >= 6, `the days in a row are in sight in ${rows} of ${sizes.length} windows`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  },
}, {
  name: 'daily: on the home page the champion is whole and the days in a row are in sight, on small phones too', seconds: 5,
  async run(page) {
    const { evaluate, size } = page, now = new Date(), days = [0, 1, 2].map((n) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12)));
    // Short ones and the longest of the four lists, as they were in December 2026.
    const names = ['IU', 'Gangnam Style', 'Save Your Tears', 'This Is What You Came For', "There's Nothing Holdin' Me Back", 'Waka Waka (This Time for Africa)', 'Teri Baaton Mein Aisa Uljha Jiya', 'I Really Want to Stay at Your House', 'Dakara Boku wa Ongaku wo Yameta'];
    await go(page, '', home);
    for (const champion of names) {
      await evaluate(`localStorage.setItem('bias-roulette.daily.v1', ${JSON.stringify(JSON.stringify({ v: 1, done: days, cups: { [days[0]]: { side: sideOf(days[0]), cup: `1.s.${'A'.repeat(40)}`, champion } } }))}); 0`);
      await go(page, '', home);
      await evaluate('document.fonts.ready.then(() => 0)');
      for (const at of [[320, 640], [360, 640], [375, 667], [390, 844], [320, 568], [375, 553], [844, 390], [667, 375], [740, 360], [800, 360], [768, 1024], [1024, 768], [1440, 900]]) {
        await size(at);
        const seen = await evaluate(`(() => {
          const today = document.querySelector('#today'), under = today.classList.contains('under'), name = today.querySelector('.whose'), row = today.querySelector('small'), box = (under ? name : today.querySelector('a')), press = document.querySelector('#surprise');
          const words = (node) => { const range = document.createRange(); range.selectNodeContents(node); const { left, right, top, bottom } = range.getBoundingClientRect(); return { left, right, top, bottom }; };
          const p = press.getBoundingClientRect(), hit = document.elementFromPoint(p.right - 4, p.bottom - 3);
          return { whole: box.scrollWidth <= box.clientWidth, name: words(name), row: row.classList.contains('sr-only') ? null : words(row), press: hit === press, pointer: document.querySelector('.band i').getBoundingClientRect().top, side: document.documentElement.classList.contains('side') };
        })()`), what = `${champion}, ${at}: ${JSON.stringify(seen)}`;
        assert.ok(seen.whole && seen.name.left >= 24 && seen.name.right <= at[0] - 12, what);
        assert.ok(seen.press, `"Surprise me" keeps its place: ${what}`);
        // 375 x 553 has room for one more line only: the champion's, when it needs one.
        if (at[1] !== 553 || champion.length < 16) assert.ok(seen.row, `the days in a row: ${what}`);
        for (const { bottom } of [seen.name, seen.row ?? seen.name]) assert.ok(bottom <= (seen.side ? at[1] : seen.pointer), what);
      }
    }
  },
}, {
  name: 'ranking: the cup remembers which match the dial decided', seconds: 4,
  async run(page) {
    const { evaluate, until, click } = page, side = sideOf(dayOf()), first = `(({ picks, dial }) => [picks.length, dial])(${cupsIn(side)}[0])`;
    await go(page, `${side}/#cup=today`, inCup(side));
    await click('#hub'); // Can't choose
    await until(`${cupsIn(side)}[0].picks.length === 1`);
    assert.deepEqual(await evaluate(first), [1, '1']);
    await until(`${pair}.length === 2 && !document.querySelector('.won')`);
    await until(`(() => { if (${cupsIn(side)}[0].picks.length === 1) document.querySelector('.cup-pair .cup-sleeve').click(); return ${cupsIn(side)}[0].picks.length === 2; })()`);
    assert.deepEqual(await evaluate(first), [2, '10'], 'the second one was the visitor');
  },
}, {
  name: 'ranking: a fourth word when there are enough choices, and a press plays the song', seconds: 10,
  async run(page) {
    const { evaluate, until, size, click, key } = page, side = SIDES[1], songs = data.pop.songs.filter((song) => song.o <= 100).slice(0, 24);
    const listed = '!!document.querySelector("#colMissing")?.childElementCount', word = 'document.querySelector("[data-show=r]")';
    const start = async (n, hash) => { await go(page, '', home); await evaluate(`localStorage.setItem('${side.storage}.cup', ${JSON.stringify(cupsOf(songs, n))}); 0`); await go(page, `pop/#collection${hash}`, n > 1 && hash ? 'document.querySelectorAll("#colRanking li").length > 4' : listed); };
    await size([320, 640]);
    await start(1, '=ranking');
    await delay(300);
    assert.deepEqual(await evaluate(`[${word}.hidden, document.querySelector('[data-show=a]').getAttribute('aria-pressed')]`), [true, 'true'], 'one cup says too little');
    await start(4, '');
    await until(`!${word}.hidden`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'four words fit in 320 pixels');
    await evaluate(`${word}.focus()`);
    await key('Enter');
    await until('document.querySelectorAll("#colRanking li").length > 4');
    assert.equal(await evaluate('location.hash'), '#collection=ranking');
    const { note, places, names } = await evaluate(`({ note: document.querySelector('#colNote').textContent, places: [...document.querySelectorAll('#colRanking .row-rank')].map((n) => +n.textContent), names: [...document.querySelectorAll('#colRanking b')].map((n) => n.textContent) })`);
    assert.match(note, /^Made from your 60 choices in cups/);
    assert.equal(places[0], 1);
    assert.equal(await evaluate('document.querySelector(".col-dial p").textContent'), `${places.length} ranked songs`, 'the large number says what it counts');
    await click('[data-show=s]');
    await until('/^0 of [\\d,]+ songs$/.test(document.querySelector(".col-dial p").textContent)'); // none of them is won
    await click('[data-show=r]');
    places.forEach((place, i) => assert.ok(!i || place === places[i - 1] || place === i + 1, `the numbers count on after equal ones: ${places}`));
    assert.equal(note.includes('same number'), new Set(places).size < places.length);
    assert.deepEqual(await evaluate('window.__targets()'), []);
    // The same choices, another visit: the same list.
    await start(4, '=ranking');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#colRanking b')].map((n) => n.textContent)`), names);
    await click('#colRanking li:nth-child(3) .row');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    await evaluate('history.back()');
    await until('document.querySelector("#colItem").hidden');
    assert.equal(await evaluate('document.activeElement.querySelector("b").textContent'), names[2], 'back at the row it came from');
  },
}, {
  name: 'collection: what the visitor chose last is there again, and a long word does not widen the page', seconds: 10,
  async run(page) {
    const { evaluate, until, size, click } = page, side = SIDES[0], listed = '!!(document.querySelector("#colMissing")?.childElementCount || document.querySelector("#colSets")?.childElementCount)';
    await size([320, 640]);
    await go(page, `${side.id}/#collection=sets`, listed);
    const pressed = 'document.querySelector("[data-show][aria-pressed=true]")?.dataset.show';
    /** To Spin with a name that is not won yet, and Back. */
    const thereAndBack = async () => {
      await until('!!document.querySelector("#colMissing .name-btn")'); // on the built site the songs come now
      await click('#colMissing .name-btn');
      await until('document.querySelector("section#collection").hidden');
      await evaluate('history.back()');
      await until('!document.querySelector("section#collection").hidden');
    };
    await click('[data-show=s]');
    assert.equal(await evaluate('location.hash'), '#collection=songs', 'the address goes with the choice');
    await thereAndBack();
    assert.equal(await evaluate(pressed), 's', 'not the sets of the address the visitor came with');
    await click('[data-show=a]');
    assert.equal(await evaluate('location.hash'), '#collection');
    await thereAndBack();
    assert.equal(await evaluate(pressed), 'a');
    const type = (text) => evaluate(`{ const field = document.querySelector('#colSearch'); field.value = ${JSON.stringify(text)}; field.dispatchEvent(new Event('input')); }`);
    await type('x'.repeat(120));
    await until('document.querySelector("#colNote").textContent.includes("xxx")');
    assert.deepEqual(await evaluate(`['html', 'section#collection', '#colNote'].map((s) => document.querySelector(s)).map((n) => n.scrollWidth <= n.clientWidth)`), [true, true, true]);
  },
}, {
  name: 'collection: "Save as a picture" is there as soon as one side has a card', seconds: 6,
  async run(page) {
    const { evaluate } = page, listed = '!!document.querySelector("#colMissing")?.childElementCount', hidden = 'document.querySelector("#colPicture").hidden';
    await go(page, 'anime/#collection', listed);
    assert.equal(await evaluate(hidden), true, 'nothing is won anywhere');
    await evaluate(`localStorage.setItem('kpop.collection.v1', ${JSON.stringify(JSON.stringify({ a: [data.kpop.artists[0].name], s: [] }))}); 0`);
    await go(page, 'kpop/#collection', listed);
    assert.equal(await evaluate(hidden), false);
    await go(page, 'anime/#collection', listed);
    assert.equal(await evaluate(hidden), false, 'the picture shows all four sides');
  },
}, ...SIDES.map((side) => ({
  name: `sets: every missing song has its name and a way to go ${side.id}`, seconds: 8,
  async run(page) {
    const { evaluate } = page, own = sets.filter((set) => set.side === side.id || set.side === 'bridge');
    await go(page, `${side.id}/#collection=sets`, 'document.querySelectorAll("#colSets li").length > 0');
    const seen = await evaluate(`(async () => {
      const out = {};
      for (const id of ${JSON.stringify(own.map((set) => set.id))}) {
        const page = document.querySelector('#colItem'), turned = async (hidden) => { while (page.hidden !== hidden) await new Promise((done) => setTimeout(done, 20)); }; // the first set waits for its songs
        document.querySelector('#colSets [data-open="' + id + '"]').click();
        await turned(false);
        out[id] = [...document.querySelectorAll('#colRest .name-btn')].map((node) => node.textContent.trim());
        document.querySelector('#colBack').click();
        await turned(true);
        await new Promise((done) => setTimeout(done, 60));
      }
      return out;
    })()`);
    const titles = (item) => data[item.side].songs.find((song) => song.id === item.id).t;
    for (const set of own) {
      assert.equal(seen[set.id].length, set.items.length, `${set.name}: ${seen[set.id].join(' | ')}`);
      assert.ok(seen[set.id].every((name) => name && !/^(A song|undefined|null)/.test(name)), `${set.name}: ${seen[set.id].join(' | ')}`);
      const [first] = titles(set.items[0]).split(' ');
      assert.ok(seen[set.id].some((name) => name.includes(first)), `${set.name}: ${first}`);
    }
  },
})), {
  name: 'sets: a set that is pressed while Back is still under way opens, and stays', seconds: 4,
  async run(page) {
    const { evaluate, until } = page, name = 'document.querySelector("#colItem h2").textContent', open = '!document.querySelector("#colItem").hidden';
    await go(page, 'pop/#collection=sets', 'document.querySelectorAll("#colSets li").length > 1');
    await evaluate('{ const back = history.back; history.back = () => setTimeout(() => back.call(history), 300); } 0'); // a busy phone
    const [first, second] = await evaluate('[...document.querySelectorAll("#colSets [data-open]")].slice(0, 2).map((node) => [node.dataset.open, node.querySelector("b").textContent])');
    await evaluate(`document.querySelector('[data-open="${first[0]}"]').click()`);
    await until(open);
    await evaluate(`document.querySelector('#colBack').click(); document.querySelector('[data-open="${second[0]}"]').click()`);
    assert.equal(await page.later(900, `${open} && ${name}`), second[1]);
    assert.equal(await evaluate('decodeURIComponent(location.hash)'), `#collection=t.${second[0]}`);
    await evaluate('history.back()');
    await until(`document.querySelector('#colItem').hidden && location.hash === '#collection=sets'`);
  },
}, {
  name: 'home: a third word in the header does not lie over a ring', seconds: 3,
  async run(page) {
    const { evaluate, size } = page;
    await go(page, '', home);
    for (const at of [[844, 390], [932, 430], [740, 360], [667, 375], [1024, 768], [1440, 900]]) {
      await size(at);
      const wrong = await evaluate(`(() => {
        const header = document.querySelector('header'), more = Object.assign(document.createElement('button'), { className: 'settings-open', textContent: 'Saved songs 120' });
        header.append(more);
        const ring = document.querySelector('.band').getBoundingClientRect(), R = ring.width / 2, inside = (x, y) => Math.hypot(x - ring.x - R, y - ring.y - R) < R, title = document.querySelector('h1').getBoundingClientRect();
        const wrong = [...header.children].filter((node) => { const r = node.getBoundingClientRect(); return document.documentElement.classList.contains('side') && (inside(r.right, r.top + 12) || inside(r.right, r.bottom - 12) || r.bottom > title.top + title.height * .2 && r.right > title.left); }).map((node) => node.textContent);
        more.remove();
        return wrong;
      })()`);
      assert.deepEqual(wrong, [], `${at}`);
    }
  },
}, {
  name: "home: a short singer's name has its place on every upright window", seconds: 3,
  async run(page) {
    const { evaluate, size } = page, long = 'Demon Slayer: Kimetsu no Yaiba Entertainment District Arc';
    await go(page, '', home);
    await evaluate(`for (const [side, artist] of [['kpop', 'Karina'], ['encore', 'Adele'], ['anime', ${JSON.stringify(long)}], ['bolly', 'Asin']]) localStorage.setItem(side + '.last', JSON.stringify({ song: 'Hello', artist })); 0`);
    await go(page, '', `${home} && document.querySelector('.band .song')`);
    for (const at of [[320, 640], [360, 640], [375, 667], [390, 740], [390, 844], [768, 1024], [860, 780]]) {
      await size(at);
      const seen = await evaluate(`[...document.querySelectorAll('.band .by')].map((node) => { const { width, bottom } = node.getBoundingClientRect(), next = node.closest('.band').nextElementSibling?.querySelector('i').getBoundingClientRect().top ?? innerHeight; return [width > 1 && getComputedStyle(node).clipPath === 'none', bottom <= next]; })`);
      assert.deepEqual(seen.map(([shown]) => shown), [true, true, false, true], `${at}: the long one is left out`);
      assert.ok(seen.every(([, clear]) => clear), `${at}: clear of the next pointer`);
    }
    assert.ok(await evaluate('document.querySelectorAll("#guide p").length') <= 4);
  },
}];
