import assert from 'node:assert/strict';
import { SIDES, delay } from '../harness.mjs';

// Everything a screen says fits on it: the lines under a video, photo credits, finalists, messages.
// Each is tried with every name in the data, so it does not depend on what a spin happens to draw.

const label = 'document.querySelector("#hubLabel").textContent';
const pointer = 'document.querySelector("#tuner").getAttribute("aria-valuetext")';
const open = async ({ navigate, until }, address) => {
  await navigate(address);
  await until(`location.href.endsWith(${JSON.stringify(address)}) && document.querySelector('.name')?.textContent`);
};

/** What of the lines under the video is out of the box, for the song on screen. */
const outside = `(() => {
  const section = document.querySelector('#roulette'), box = section.getBoundingClientRect();
  return [...document.querySelectorAll('.watch :is(.whose, h2, .by, .new, .another, .share, .mark, .which)')].filter((node) => node.checkVisibility())
    .filter((node) => { const r = node.getBoundingClientRect(); return r.bottom > Math.min(box.bottom, innerHeight) + 1 || r.right > box.right + 1 || node.scrollWidth > node.clientWidth + 1; })
    .map((node) => node.textContent);
})()`;
const WINDOWS = [[320, 568], [320, 640], [360, 640], [375, 548], [390, 664], [412, 732], [390, 844], [568, 320], [667, 375], [844, 390], [1280, 720]];

const under = SIDES.map(({ id: side, noun }) => ({
  name: `room: every line under the video ${side}`,
  seconds: 25,
  async run(page) {
    const { evaluate, until, click, size } = page, spins = [];
    await open(page, `${side}/?room#roulette`);
    for (const at of WINDOWS) {
      const name = `${side} ${at.join('x')}`;
      await size(at);
      const from = await evaluate('__yt.length');
      await click('#hub');
      await until(`__yt.length === ${from + 1} && ${label} === 'Spin again' && __yt.at(-1).plays === 1`);
      await page.checkShown(name);
      assert.deepEqual(await evaluate(outside), [], `${name}: after a spin`);
      // Every line there is, written by the page's own code, for the songs with the longest texts and every tenth of the others.
      const wrong = await evaluate(`(async () => {
        const [{ writeWatch, fitWatch }, data] = await Promise.all([import('/pop/src/watch.js'), fetch('data/data.json').then((r) => r.json())]);
        const section = document.querySelector('#roulette'), songs = new Map(data.songs.map((song) => [song.id, song])), wrong = [];
        document.querySelector('.watch .which span').textContent = 'All ${noun}s, unfinished'; // the longest it can say
        // Of all who have the song, the two whose names make the longest lines: a song of a group is on many wheels.
        const bare = (name) => name.replace(/\\s+\\([^()]+\\)$/, ''), stars = new Map();
        for (const artist of data.artists) for (const id of artist.songs) if (songs.has(id)) {
          const [long, short] = stars.get(id) ?? [];
          stars.set(id, [!long || bare(artist.name).length > bare(long.name).length ? artist : long, artist.name.length <= 16 && !(short?.name.length >= artist.name.length) ? artist : short]);
        }
        const longest = new Set(['t', 'by', 'film', 'show', 'singers'].flatMap((field) => { const size = (song) => String(song[field] ?? '').length; return data.songs.filter(size).sort((a, b) => size(b) - size(a)).slice(0, 400); }).map((song) => song.id));
        for (const [id, who] of [...stars].filter(([id], i) => longest.has(id) || i % 10 === 0)) for (const artist of new Set(who.filter(Boolean))) {
          const song = songs.get(id);
          const model = { title: song.t, ...(song.film ? { by: song.film + ' · ' + song.year, detail: song.singers.join(' · ') } : { by: song.by, detail: song.show && song.show + ' · ' + song.use }) };
          writeWatch(section, { song, model, isNew: true, star: bare(artist.name), another: artist.name.length > 16 ? 'Another of their songs' : 'Another ' + artist.name + ' song' });
          fitWatch(section);
          const out = ${outside};
          if (out.length) wrong.push(song.t + ': ' + out.join(' | '));
        }
        return wrong;
      })()`);
      assert.equal(await evaluate('document.querySelector(".watch .which").checkVisibility()'), true, `${name}: the way to the wheel`);
      assert.deepEqual(wrong.slice(0, 5), [], `${name}: ${wrong.length} songs with a line out of sight`);
      spins.push(await evaluate('document.querySelector(".player").getBoundingClientRect().toJSON().height'));
    }
    assert.ok(spins.every((height) => height >= 200), `the player keeps its size: ${spins}`);
  },
}));

export default [...under, {
  name: 'room: a window that is too low shows that it scrolls',
  seconds: 5,
  async run(page) {
    const { evaluate, until, click, size, quietScroll } = page;
    await size([320, 440]);
    await open(page, 'bollywood/?low#roulette');
    await click('#hub');
    await until(`__yt.length === 1 && ${label} === 'Spin again'`);
    const fade = 'getComputedStyle(document.querySelector(".watch-text"), "::after").content !== "none"';
    assert.equal(await evaluate(fade), true, 'the last line in sight fades');
    await quietScroll('document.querySelector("#roulette").scrollTop = 9999');
    await until(`!(${fade})`);
    assert.equal(await evaluate('document.querySelector(".another").getBoundingClientRect().bottom <= document.querySelector("#roulette").getBoundingClientRect().bottom + 1'), true, 'at the end everything can be read');
  },
}, {
  name: 'room: every photo credit is whole',
  seconds: 15,
  async run(page) {
    const { evaluate, until, size, click } = page;
    for (const at of [[320, 640], [390, 844], [667, 375], [844, 390], [1024, 768]]) {
      await size(at);
      // Whose photo it is does not matter, every credit is tried under it. But it has to come before the first video: a light one (data/photo-weights.json).
      for (const [side, artist] of [['kpop', 'Kazuha'], ['pop', 'Adele'], ['bollywood', 'Malaika Arora']]) {
        await open(page, `${side}/?credits=${at[0]}#roulette`);
        await evaluate(`(() => { const tuner = document.querySelector('#tuner'); for (let i = 0; i < +tuner.getAttribute('aria-valuemax') && ${pointer} !== ${JSON.stringify(artist)}; i++) tuner.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`);
        // The photo stands there for a second. The page has the credits ready before that, and looks in that second.
        await evaluate(`(async () => {
          const [{ creditLine }, portraits] = await Promise.all([import('/pop/src/cards.js'), fetch('data/portraits.json').then((r) => r.json())]);
          const there = () => ${label} === 'Skip' && document.querySelector('figcaption')?.checkVisibility();
          window.__credits = new Promise((done) => { const look = () => (there() ? done(measure()) : requestAnimationFrame(look)); requestAnimationFrame(look); });
          function measure() {
            const caption = document.querySelector('figcaption'), photo = document.querySelector('.picture-box'), section = document.querySelector('#roulette').getBoundingClientRect(), wrong = [];
            const all = Object.entries(portraits).filter(([, portrait]) => portrait.img && !portrait.mv);
            for (const [name, portrait] of all) {
              caption.replaceChildren(...creditLine(portrait).childNodes);
              const r = caption.getBoundingClientRect(), p = photo.getBoundingClientRect();
              if (caption.scrollWidth > caption.clientWidth + 1 || caption.scrollHeight > caption.clientHeight + 1 || r.right > section.right + 1 || r.bottom > innerHeight || p.top < section.top - 1 || p.height < 100) wrong.push(name);
            }
            return { tried: all.length, wrong };
          }
          return 0;
        })()`);
        await click('.take');
        const { tried, wrong } = await evaluate('__credits');
        assert.ok(tried > 80);
        assert.deepEqual(wrong, [], `${side} ${at.join('x')}: the credit is cut, or the photo has no room beside it`);
      }
    }
  },
}, {
  name: 'room: long finalists are whole, and the longest leave room for the rest',
  seconds: 15,
  async run(page) {
    const { evaluate, until, size, click } = page;
    await open(page, 'anime/?first#roulette');
    await evaluate('localStorage.setItem("bias-roulette.spin", "full")');
    for (const at of [[320, 640], [390, 844], [667, 375], [844, 390], [1440, 900]]) {
      await size(at);
      await open(page, `anime/?finalists=${at[0]}#roulette`);
      for (let i = 1; i <= 5; i++) {
        await click('#hub');
        await until(`${label} === 'Spin' && document.querySelectorAll('.finalists li:not(.empty)').length === ${i}`);
        await delay(60);
      }
      // The five longest names of 60 letters or less are whole. Then the five longest there are: they may end with dots.
      for (const most of [60, Infinity]) {
        const { list, head, buttons, name, cut } = await evaluate(`(async () => {
          const [{ bare }, { artists }] = await Promise.all([import('/pop/src/type.js'), fetch('data/data.json').then((r) => r.json())]);
          const longest = artists.map((artist) => bare(artist.name)).filter((name) => name.length <= ${most}).sort((a, b) => b.length - a.length), rows = [...document.querySelectorAll('.finalists b')];
          rows.forEach((row, i) => { row.textContent = longest[i]; row.className = 'long'; });
          dispatchEvent(new Event('resize')); // the large name takes the room that is left
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
          return { list: box('.finalists'), head: box('.top'), buttons: box('.aside'), name: box('.name'),
            cut: rows.filter((row) => row.scrollWidth > row.clientWidth + 1 || row.scrollHeight > row.clientHeight + 2).map((row) => row.textContent) };
        })()`);
        if (most === 60) assert.deepEqual(cut, [], `${at.join('x')}: a name in the list is cut`);
        assert.ok(list.top >= head.bottom - 1 && list.bottom <= at[1], `${at.join('x')}: the list is below the header and in the window: ${list.top} ${head.bottom} ${list.bottom}`);
        const beside = list.right <= name.left;
        assert.ok(beside || (list.bottom <= buttons.top + 1 && buttons.bottom <= name.top + 1), `${at.join('x')}: list, buttons and name do not touch: ${list.bottom} ${buttons.top} ${buttons.bottom} ${name.top}`);
        assert.ok(name.right <= at[0] && name.left >= 0, `${at.join('x')}: the large name is in the window`);
      }
    }
  },
}, {
  name: 'room: a message leaves the word on the hub and the lines under the video free',
  seconds: 8,
  async run(page) {
    const { evaluate, until, size, click } = page;
    for (const at of [[320, 640], [375, 548], [390, 844], [844, 390], [1280, 720]]) {
      await size(at);
      await open(page, `kpop/?message=${at[0]}#roulette`);
      for (const screen of ['at rest', 'a video']) {
        if (screen === 'a video') { await click('#hub'); await until(`__yt.length === 1 && ${label} === 'Spin again'`); }
        await evaluate('document.querySelectorAll(".toast").forEach((node) => { node.style.visibility = "hidden"; }); 0');
        // A message is there for three seconds, and an answer can take longer: the page itself waits for it and looks.
        const over = await evaluate(`(async () => {
          const over = [], began = performance.now(), { showToast } = await import('/src/toast.js');
          showToast('Set complete: BLACKPINK in your area');
          const there = () => [...document.querySelectorAll('.toast')].some((node) => node.style.visibility !== 'hidden');
          while (!there()) { if (performance.now() - began > 10000) return ['no place for it']; await new Promise(requestAnimationFrame); }
          await new Promise((done) => setTimeout(done, 80));
          for (const toast of document.querySelectorAll('.toast')) for (const node of document.querySelectorAll('#hubLabel, .watch-text, .player')) {
            const a = toast.getBoundingClientRect(), b = node.getBoundingClientRect();
            if (a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) over.push(node.id || node.className);
          }
          return over;
        })()`);
        assert.deepEqual(over, [], `${at.join('x')}, ${screen}`);
      }
    }
  },
}, {
  name: 'room: messages that do not fit together are read one after the other',
  seconds: 20,
  async run(page) {
    const { evaluate, until, size, click } = page;
    await size([375, 548]);
    await open(page, 'kpop/?messages#roulette');
    await click('#hub');
    await until(`__yt.length === 1 && ${label} === 'Spin again'`);
    const names = ['BLACKPINK in your area', 'Songs of the summer', 'Debut year', 'Solo stages'].map((name) => `Set complete: ${name}`);
    // The page itself looks: a message is there for three seconds, and an answer can take longer.
    const { read, over } = await evaluate(`(async () => {
      const { showToast } = await import('/src/toast.js'), read = new Set(), over = new Set(), began = performance.now();
      for (const name of ${JSON.stringify(names)}) showToast(name);
      while (read.size < ${names.length} && performance.now() - began < 20000) {
        await new Promise(requestAnimationFrame);
        for (const toast of document.querySelectorAll('.toast')) {
          read.add(toast.textContent);
          const a = toast.getBoundingClientRect();
          for (const node of document.querySelectorAll('#hubLabel, .watch-text, .player')) {
            const b = node.getBoundingClientRect();
            if (a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) over.add(node.id || node.className);
          }
        }
      }
      return { read: [...read], over: [...over] };
    })()`);
    assert.deepEqual(read, names);
    assert.deepEqual(over, []);
  },
}, {
  name: 'room: Back in the browser finds no sheet open',
  seconds: 5,
  async run(page) {
    const { evaluate, until, click } = page;
    await open(page, 'kpop/?back#roulette');
    await evaluate('window.__same = true');
    await click('#musicOpen');
    await click('.sides [data-side=pop]');
    await until('location.pathname === "/pop/" && document.querySelector(".name")?.textContent');
    await evaluate('history.back()');
    await until('location.pathname === "/kpop/" && document.querySelector(".name")?.textContent');
    assert.equal(await evaluate('window.__same'), true, 'the browser kept the page: else this check says nothing');
    assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'), 0);
  },
}];
