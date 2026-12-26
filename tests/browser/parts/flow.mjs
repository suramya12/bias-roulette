import assert from 'node:assert/strict';
import { SIDES } from '../harness.mjs';

// One shared flow, run against every side: the engine and the features are identical, only the colour differs.

const links = (mode, current) => SIDES.map(({ id, label }) => `${label}|${id === current ? '#' : `../${id}/#${mode}`}|${id === current}`);

export default SIDES.map((side) => ({
  name: `flow: ${side.id}`,
  seconds: 15,
  async run({ evaluate, until, navigate, click, text, consoleErrors }) {
    const count = async (selector) => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
    await navigate(`${side.id}/#roulette`);
    await until('document.querySelector(".hint")?.textContent');
    assert.equal(await text('h1'), `${side.label} Spin`, `${side.id}: heading`);
    assert.match(await text('.name'), new RegExp(`^\\d+ ${side.noun}s$`));
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".sides a")].map(a => a.textContent + "|" + a.getAttribute("href") + "|" + a.hasAttribute("aria-current"))'),
      links('roulette', side.id), `${side.id}: the music sheet links all four sides`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".top [role=tab]")].map(tab => tab.textContent)'), ['Spin', 'Cup', 'Top 100', 'Collection']);
    // Before the first spin: the music, the four places as one, Settings, the dial and the hub.
    assert.ok(await evaluate(`[...document.querySelectorAll('button, a, input, [role=slider]')].filter((n) => n.checkVisibility() && !n.closest('dialog, .toggle')).length`) <= 4, `${side.id}: at most five controls`);
    assert.equal(await evaluate('document.querySelector("#dailyDropBtn, #unseenBtn, #quickBtn, [data-deck]") === null && !/Today.s drop|Unseen pull|Just play one|Duplicate/.test(document.body.innerText)'), true, `${side.id}: no removed features`);
    // One press of Spin ends with a video. A few rounds on Anime, so single-song shows are met too.
    for (let round = 1; round <= (side.id === 'anime' ? 5 : 1); round++) {
      await click('#hub');
      await until(`__yt.length === ${round} && __yt[${round - 1}].plays > 0`);
      await evaluate('__emit("onStateChange", 1)');
      assert.deepEqual(await evaluate('[".watch", ".readout"].map((s) => document.querySelector("#roulette " + s).hidden)'), [false, true], `${side.id}: result shown`);
      assert.ok((await text('#roulette .watch h2')).length > 0 && (await text('#roulette .by')).length > 0);
      assert.equal(await text('#hubLabel'), 'Spin again');
    }
    const last = await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.last'))`);
    assert.ok(last.song && last.artist, `${side.id}: the home page can say what was last`);
    let videos = await evaluate('__yt.length');
    // Share: a picture of this result, and the video goes on.
    await evaluate(`HTMLAnchorElement.prototype.click = function () { window.savedAs = this.download; }`);
    await click('#roulette .share');
    await until('window.savedAs && !document.querySelector("#roulette .share").disabled');
    assert.equal(await evaluate('window.savedAs'), `bias-roulette-${side.id}.png`);
    assert.equal(await text('#roulette .said'), 'Picture saved.');
    assert.equal(await evaluate('__yt.length'), videos, `${side.id}: Share leaves the video alone`);
    // Another song of the same artist, never the same one again.
    if (await evaluate('!document.querySelector(".another").hidden')) {
      await click('.another');
      await until(`__yt.length === ${++videos} && __yt.at(-1).plays > 0`);
      assert.equal(await evaluate('__yt.at(-1).videoId !== __yt.at(-2).videoId'), true);
    }
    // An artist chosen by hand: the choice is not won, the song that is drawn is.
    await click('#hub');
    await until(`__yt.length === ${++videos}`);
    // The Collection: what is won, page by page.
    await evaluate(`(async () => {
      const { songs } = await (await fetch('/${side.id}/data/data.json')).json(), key = '${side.storage}.collection.v1';
      const saved = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ a: saved.a, s: songs.slice(0, 150).map((s) => s.id) }));
      dispatchEvent(new StorageEvent('storage', { key }));
    })()`);
    await click('#tab-collection');
    assert.equal(await text('h1'), `${side.label} Collection`);
    assert.ok(await count('#colWon > li') > 0, `${side.id}: what was won is there`);
    assert.ok((await text('#colMissing')).length > 200, `${side.id}: and the names still missing`);
    await click('[data-show="s"]');
    await until('document.querySelector("#colWon .card-open")?.dataset.open.length === 11 && document.querySelectorAll("#colWon > li").length > 24'); // the songs came, and the rest of the first page
    assert.equal(await count('#colWon > li'), 60);
    await click('#colMore');
    assert.equal(await count('#colWon > li'), 120);
    // Top 100: the hub reaches the video, the numbers and Next.
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    assert.equal(await text('h1'), `${side.label} Top 100`, `${side.id}: Top 100 heading`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".sides a")].map(a => a.getAttribute("href"))'),
      links('top100', side.id).map((entry) => entry.split('|')[1]), `${side.id}: the music sheet keeps the mode`);
    assert.equal(await evaluate('[...document.querySelectorAll("#top100 .range button")].map(b => b.textContent).join()'), 'Top 10,Top 50,Top 100');
    await click('#r10');
    assert.equal(await evaluate(`localStorage.getItem("${side.storage}.range") + document.querySelector("#r10").getAttribute("aria-pressed")`), '10true');
    await click('#hub');
    await until(`__yt.length === ${++videos} && __yt.at(-1).plays > 0`);
    await evaluate('__emit("onStateChange", 1)');
    assert.equal(await evaluate('document.querySelector("#tResult").hidden'), false);
    assert.equal(await evaluate('+document.querySelector("#chart li.playing .row-rank").textContent <= 10'), true, `${side.id}: a pick from Top 10 stays in the top 10`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#tStats dt")].map(dt => dt.textContent)'), side.stats, `${side.id}: the numbers`);
    assert.equal(await count('#chart li.playing'), 1, `${side.id}: playing row marked`);
    assert.match(await text('#topAnnounce'), /^No\. \d+, .+ by /);
    assert.equal(await text('#hubLabel'), 'Pick another');
    await click('#tNext');
    await until(`__yt.length === ${++videos}`);
    assert.equal(await count('#chart li.playing'), 1);
    await click('#hub');
    await until(`__yt.length === ${++videos}`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${side.id}: no phone overflow`);
    await click('#r100');
    assert.deepEqual(await evaluate('__csp'), [], `${side.id}: CSP violations`);
    assert.deepEqual(consoleErrors, [], `${side.id}: console errors`);
  },
}));
