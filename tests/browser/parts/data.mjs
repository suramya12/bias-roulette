import assert from 'node:assert/strict';
import { UNREAD } from '../../../scripts/pwa/slim.mjs';
import { SIDES } from '../harness.mjs';

// The published data leaves out what no page reads (scripts/pwa/slim.mjs). A page that begins to read one of those fields
// would work here and show nothing on the public site, so each of them notes who asks for it.

const WATCH = `(() => {
  window.__read = []; window.__watched = 0;
  const unread = ${JSON.stringify(UNREAD)}, json = Response.prototype.json;
  const watch = (kind, x, fields) => {
    for (const field of fields) {
      const value = x[field];
      Object.defineProperty(x, field, { enumerable: true, configurable: true, get() { __read.push(kind + '.' + field + new Error().stack.split('\\n')[2]); return value; } });
    }
    __watched++;
  };
  Response.prototype.json = async function () {
    const data = await json.call(this);
    // The plain file, or the parts of the built site: there the fields are missing, and a page that asks for one is found out too.
    if (/\\/data\\/(?:data|start\\.\\w+|songs\\.\\w+|artists\\/\\d+\\.\\w+)\\.json$/.test(new URL(this.url).pathname)) {
      for (const artist of data.artists ?? []) watch('artist', artist, unread.artists);
      for (const song of [...data.top ?? [], ...(Array.isArray(data) ? data : data.songs ?? [])].filter((x) => typeof x === 'object')) watch('song', song, song.o > 100 ? [...unread.songs, ...unread.songsOutsideTop100] : unread.songs);
    }
    return data;
  };
})()`;

export default SIDES.map((side) => ({
  name: `data: no page reads what the published copy leaves out ${side.id}`, seconds: 15,
  async run({ cdp, evaluate, until, navigate, click }) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
    const none = async (where) => assert.deepEqual(await evaluate('[...new Set(__read)]'), [], `${side.id}, ${where}: take the field off UNREAD in scripts/pwa/slim.mjs`);
    const ready = 'document.querySelector("#tab-collection")?.disabled === false';
    const play = async (count) => { await until(`__yt.length === ${count} && __yt.at(-1).plays > 0`); await evaluate('__emit("onStateChange", 1)'); };

    // Spin: one press for a video, then a whole showdown.
    await navigate(`${side.id}/#roulette`);
    await until(`${ready} && document.querySelector('.hint')?.textContent`);
    assert.ok(await evaluate('__watched') >= 200, 'the data of the side is watched');
    await click('#hub');
    await play(1);
    await none('one spin');
    await evaluate('localStorage.setItem("bias-roulette.spin", "quick")');
    await navigate(`${side.id}/?showdown#roulette`);
    await until(`location.search === '?showdown' && ${ready} && document.querySelector('.hint')?.textContent`);
    await click('#hub');
    await until('!document.querySelector(".aside").hidden && document.querySelector("#hubLabel").textContent === "Spin"');
    await click('.rest');
    await play(1);
    await none('Spin');

    // Top 100: every row, and a song that plays.
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart .row").length >= 90');
    await click('#hub');
    await play(2);
    await click('#tNext');
    await play(3);
    await none('Top 100');

    // Cup: songs, then artists.
    await click('#tab-cup');
    await until('document.querySelectorAll(".cup-pair .cup-sleeve").length === 2');
    if (await evaluate('!!document.querySelector(".cup-more")')) { // the new cup: what it is of is chosen in the sheet behind "Cups"
      await click('.cup-more');
      await until('document.querySelector(".cup-sheet").open');
      await click('.cup-sheet .choice-btn:nth-of-type(2)');
      await until('document.querySelector(".cup-sheet .choice-btn:nth-of-type(2)").getAttribute("aria-pressed") === "true"');
      await click('.cup-start');
      await until('!document.querySelector(".cup-sheet").open && document.querySelectorAll(".cup-pair .cup-sleeve").length === 2');
    } else {
      await click('.cup-chips[aria-label="Cup of what"] [aria-pressed=false]');
      await until('document.querySelector(\'.cup-chips[aria-label="Cup of what"] button:last-of-type\').getAttribute("aria-pressed") === "true"');
    }
    await click('#hub');
    await none('Cup');

    // Collection: names, pictures, search, the pages of an artist, a song and a set, and the Passport of all four sides.
    await evaluate(`(async () => {
      const { artists, songs } = JSON.parse(await (await fetch('data/data.json')).text()), wheel = artists.filter((a) => a.main ?? a.deck === 'stars');
      localStorage.setItem('${side.storage}.collection.v1', JSON.stringify({ a: wheel.slice(0, 30).map((a) => a.name), s: songs.filter((s) => wheel.some((a) => a.songs.includes(s.id))).slice(-200).map((s) => s.id) }));
    })()`);
    await navigate(`${side.id}/?data#collection`);
    await until(`location.search === '?data' && ${ready} && document.querySelectorAll('#colWon > li').length > 0`);
    for (const show of ['a', 's']) {
      await click(`[data-show="${show}"]`);
      await until('document.querySelector("#colWon .card-open")?.dataset.open.length === 11 || "' + show + '" === "a"');
      await click('#colWon .card-open');
      await until('!document.querySelector("#colItem").hidden');
      await click('#colBack');
      await until('document.querySelector("#colItem").hidden');
    }
    await click('[data-show="t"]');
    await until('document.querySelector("#colSets").childElementCount > 0');
    await click('#colSets .row');
    await until('!document.querySelector("#colItem").hidden');
    await none('a set');
    await click('#colBack');
    await evaluate(`{ const box = document.querySelector('#colSearch'); box.value = 'a'; box.dispatchEvent(new Event('input', { bubbles: true })); }`);
    await until('document.querySelector("#colMissing").childElementCount > 0');
    await evaluate(`import('/src/passport-picture.js').then((picture) => picture.drawPassport()).then(() => 0)`);
    await none('Collection');
  },
}));
