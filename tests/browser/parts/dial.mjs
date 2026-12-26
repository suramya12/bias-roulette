import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DECKS, collectible } from '../../../pop/src/deck.js';
import { atMost } from '../../slack.mjs';

// The dial with its real motion, the hub, a hand on the dial, and the choices in the two sheets.

const label = 'document.querySelector("#hubLabel").textContent';
const pointer = 'document.querySelector("#tuner").getAttribute("aria-valuetext")';

/** From a press during a spin to the result, in ms, on the page's own clock. */
const brakes = async ({ evaluate }, press) => {
  await evaluate(`window.__took = new Promise((done) => document.addEventListener('click', (event) => {
    const from = event.timeStamp, hub = document.querySelector('#hubLabel');
    new MutationObserver((_, seen) => { if (hub.textContent !== 'Stop') { seen.disconnect(); done(performance.now() - from); } }).observe(hub, { childList: true, characterData: true, subtree: true });
  }, { once: true, capture: true })); 0`);
  await press();
  const took = await evaluate('__took');
  assert.ok(took > 0 && took <= atMost(1500), `a press during the spin stops it within about a second, got ${took}`);
};

export default [{
  name: 'dial: a spin, a stop, and the drawn result is the shown one',
  seconds: 30,
  async run(page) {
    const { evaluate, until, caught, later, navigate, click, text, motion } = page;
    await navigate('kpop/#surprise');
    await until('__yt.length === 1 && location.hash === "#top100"');
    await navigate('pop/#roulette');
    await until('document.querySelector(".name")?.textContent');
    assert.equal(await evaluate('document.querySelector("#top100").childElementCount > 0 && !document.querySelector("#chart").childElementCount'), true, 'a mode is built when it is opened');
    assert.match(await text('.name'), /^\d+ artists$/, 'at rest it says how many there are');
    assert.equal(await evaluate(label), 'Spin');
    await motion('no-preference');
    const names = await evaluate(`(async () => (await (await fetch('/pop/data/data.json')).json()).artists.map((a) => a.name))()`);
    for (const stop of [false, true]) {
      const had = await evaluate('JSON.parse(localStorage.getItem("encore.collection.v1")) ?? { a: [], s: [] }');
      await click('#hub');
      await until(`${label} === "Stop"`);
      if (stop) { await later(500, '0'); await brakes(page, () => click('#hub')); } // sooner it is the second half of a double click
      else assert.equal(await later(1500, label), 'Stop', 'it is still turning');
      const [shown, at, kept] = await caught(`${label} === "Skip"`, `[document.querySelector(".name").textContent, ${pointer}, JSON.parse(localStorage.getItem("encore.collection.v1"))]`);
      const fresh = (cards, kind) => cards[kind].filter((id) => !had[kind].includes(id)), [won = had.a.find((name) => name === at)] = fresh(kept, 'a'); // the same artist twice is possible, and no new card
      assert.equal(at, won, 'the name at the pointer is the one that was drawn');
      assert.equal(shown.replace(/\s/g, ''), won.replace(/\s/g, ''), 'and the one written large');
      assert.ok(names.includes(won));
      const before = await evaluate('__yt.length');
      await until(`__yt.length === ${before + 1} && __yt.at(-1).plays === 1`);
      assert.equal(await evaluate(label), 'Spin again');
      const plays = await evaluate('__yt.at(-1).videoId'), [song = had.s.find((id) => id === plays)] = fresh(await evaluate('JSON.parse(localStorage.getItem("encore.collection.v1"))'), 's');
      assert.equal(plays, song, 'the drawn song plays');
    }
  },
}, {
  name: 'dial: a hidden tab in the middle of a spin',
  seconds: 15,
  async run({ evaluate, until, navigate, click, motion }) {
    await motion('no-preference');
    await navigate('kpop/#roulette');
    await until('document.querySelector(".name")?.textContent');
    await click('#hub');
    await until(`${label} === "Stop"`);
    await evaluate('__tab(true)');
    await until('!document.querySelector(".watch").hidden');
    assert.equal(await evaluate('__yt.at(-1).plays'), 0, 'no video starts in a hidden tab');
    const [won] = await evaluate('JSON.parse(localStorage.getItem("kpop.collection.v1")).a');
    await evaluate('__tab(false)');
    await until('__yt.at(-1).plays === 1');
    assert.equal(await evaluate(pointer), won, 'the dial stands on the drawn artist');
  },
}, {
  name: 'dial: thrown and turned by hand',
  seconds: 25,
  async run({ evaluate, until, later, navigate, motion, cdp, text, key }) {
    await motion('no-preference');
    await navigate('kpop/#roulette');
    await until('document.querySelector(".name")?.textContent');
    const at = await evaluate('(() => { const r = document.querySelector("#tuner").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 + 24 }; })()');
    // A throw says when the hand made each move: a busy computer passes them on late, and it would become a slow turn.
    const drag = async (steps, by, pause) => {
      const start = Date.now() / 1000;
      const send = (type, i, more) => cdp('Input.dispatchMouseEvent', { type, button: 'left', x: at.x + i * by, y: at.y, ...(!pause && { timestamp: start + i * 0.012 }), ...more });
      await send('mousePressed', 0, { clickCount: 1 });
      for (let i = 1; i <= steps; i++) { await send('mouseMoved', i, { buttons: 1 }); if (pause) await later(pause, '0'); }
      await send('mouseReleased', steps, { clickCount: 1 });
    };
    // Slowly to a name: it can be chosen, and nothing was won.
    await drag(8, -12, 60);
    await until('!document.querySelector(".take").hidden');
    const name = await evaluate(pointer);
    const short = name.replace(/ \(.*\)$/, '');
    assert.equal(await text('.take'), short.length > 20 ? 'Choose this one' : `Choose ${short}`);
    assert.equal(await evaluate('localStorage.getItem("kpop.collection.v1")'), null);
    // By keys, one name at a time.
    await evaluate('document.querySelector("#tuner").focus()');
    await key('ArrowRight');
    await until(`${pointer} !== ${JSON.stringify(name)}`);
    await key('ArrowLeft');
    await until(`${pointer} === ${JSON.stringify(name)}`);
    // Thrown: that is a spin, with a draw of its own.
    await drag(6, -40, 0);
    await until(`${label} === "Stop"`);
    // The name stands there for a second, and then the dial goes on to the song: the page itself looks, in that second.
    const [landed, won] = await evaluate(`new Promise((done) => { const look = () => (${label} === 'Skip' ? done([${pointer}, JSON.parse(localStorage.getItem('kpop.collection.v1')).a[0]]) : requestAnimationFrame(look)); look(); })`);
    assert.equal(landed, won, 'a thrown dial lands on what was drawn');
  },
}, {
  name: 'dial: double press, a showdown, the music sheet',
  seconds: 25,
  async run(page) {
    const { evaluate, until, later, navigate, click, text, motion, size, mouse, doubleClick } = page;
    // A double click starts one spin and does not stop it.
    await size([1440, 900]);
    await motion('no-preference');
    await navigate('pop/?face#roulette');
    await until('document.querySelector(".name")?.textContent');
    const hub = await evaluate(`(() => { const r = document.querySelector('#hubLabel').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    // Also when the page is still busy with the first click while the second waits: what counts is when it was pressed.
    await evaluate(`document.addEventListener('click', () => { for (const end = performance.now() + 700; performance.now() < end;); }, { once: true })`);
    await doubleClick(hub);
    assert.equal(await later(1100, label), 'Stop', 'a double click does not stop the dial');
    await brakes(page, () => mouse(hub));
    // The length of a round. It counts for the next one, and at once when nothing has begun.
    await evaluate('localStorage.setItem("bias-roulette.round", "full")');
    await navigate('pop/?round#roulette');
    await until('location.search === "?round" && document.querySelector(".name")?.textContent');
    assert.equal(await evaluate('document.querySelector("#settings [name=round]:checked").value'), 'one', 'one spin for everybody, whatever an earlier version stored');
    await click('#settingsOpen');
    await click('#settings [name=round][value=quick]');
    await click('#settings [data-close]');
    assert.match(await text('.hint'), /^Three finalists\. The first to two wins/);
    assert.deepEqual(await evaluate('[localStorage.getItem("bias-roulette.spin"), localStorage.getItem("bias-roulette.round")]'), ['quick', 'full']);
    await motion('reduce');
    await click('#hub');
    await until(`document.querySelectorAll('.finalists li').length === 3 && document.querySelectorAll('.finalists li:not(.empty)').length === 1 && ${label} === "Spin"`);
    assert.equal((await text('.finalists li b')).length > 0, true);
    await click('.rest');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    // The music you are on closes the sheet and stays in the mode.
    await click('#tab-top100');
    await click('#musicOpen');
    await click('.sides [aria-current]');
    assert.deepEqual(await evaluate('[document.querySelector("#music").open, location.hash, document.querySelector("#top100").hidden]'), [false, '#top100', false]);
  },
}, {
  name: 'dial: a poster counts the songs of its artist',
  seconds: 6,
  async run({ evaluate, until, navigate, click }) {
    // Turn to an artist, choose it, and write down every poster on the way to the video.
    const posters = async (address, name) => {
      await navigate(address);
      await until('document.querySelector(".name")?.textContent');
      assert.equal(await evaluate(`(() => {
        const tuner = document.querySelector('#tuner');
        for (let i = 0; i < +tuner.getAttribute('aria-valuemax') && tuner.getAttribute('aria-valuetext') !== ${JSON.stringify(name)}; i++) tuner.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        window.__posters = [];
        new MutationObserver(() => { const list = document.querySelector('.picture .poster'); if (list) __posters.push({ songs: list.children.length, says: list.dataset.count ?? null }); })
          .observe(document.querySelector('.picture'), { childList: true, subtree: true });
        return tuner.getAttribute('aria-valuetext');
      })()`), name);
      await click('.take');
      await until('__yt.length === 1');
      return evaluate('__posters');
    };
    // From the data, because a show can get another song: the one with the most, and one with a single song. Its title is one
    // long word: that is one line, and leaves room on the poster for the count.
    const data = JSON.parse(await readFile(new URL('../../../anime/data/data.json', import.meta.url), 'utf8')), titles = new Map(data.songs.map((s) => [s.id, s.t]));
    const shows = collectible(data, DECKS.anime.pool).artists.map(({ name, songs }) => ({ name, own: [...new Set(songs)].map((id) => titles.get(id)).filter(Boolean) }));
    const most = shows.reduce((best, one) => (one.own.length > best.own.length ? one : best));
    const only = shows.filter(({ own }) => own.length === 1 && /^\w+$/.test(own[0])).reduce((best, one) => (one.own[0].length > best.own[0].length ? one : best));
    const several = await posters('anime/?several#roulette', most.name);
    assert.ok(several[0].songs > 1 && several.at(-1).songs === 1, JSON.stringify(several));
    assert.ok(several.every(({ says }) => says !== '1 song'), 'the picked song is not all there is: ' + JSON.stringify(several));
    const single = await posters('anime/?single#roulette', only.name);
    assert.ok(single.length && single.every(({ says }) => says === '1 song'), JSON.stringify(single));
  },
}, {
  name: 'collection: cards from another tab are kept',
  seconds: 5,
  async run({ evaluate, until, navigate, click, text }) {
    // Cards from another tab or a restored backup are kept when this page wins one.
    await navigate('kpop/?tabs#top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    await evaluate('localStorage.setItem("kpop.collection.v1", JSON.stringify({ a: ["IU"], s: ["AAAAAAAAAAA"] }))');
    await click('#hub');
    await until('__yt.length === 1');
    const both = await evaluate('JSON.parse(localStorage.getItem("kpop.collection.v1"))');
    assert.ok(both.a.includes('IU') && both.s.includes('AAAAAAAAAAA') && both.s.includes(await evaluate('__yt[0].videoId')), 'cards stored since the page loaded are kept: ' + JSON.stringify(both));
    // The unknown song stays saved and is not counted: one artist, one song.
    // The published page learns which songs there are once the first video was there.
    await evaluate('__emit("onStateChange", 1)');
    await until('(p => p.owned.kpop === 2 && p.ids.kpop.includes("AAAAAAAAAAA"))(JSON.parse(localStorage.getItem("bias-roulette.passport.v1")))');
    await click('#tab-collection');
    assert.equal(await text('#colCount'), '1');
    await click('[data-show=s]');
    assert.equal(await text('#colCount'), '1');
  },
}];
