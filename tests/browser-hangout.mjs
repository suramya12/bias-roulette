// Optional dependency-free Chromium acceptance check: node tests/browser-hangout.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = path.join(root, '.cache', 'hangout-check');
await mkdir(cache, { recursive: true });
const shots = process.env.HANGOUT_SHOTS_DIR;
const liveBollywood = process.argv.includes('--live-bollywood');
if (shots) await mkdir(shots, { recursive: true });
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const server = spawn(process.execPath, ['scripts/serve.mjs'], { cwd: root, env: { ...process.env, PORT: '5174' }, windowsHide: true });
let browser, socket, browserLog = '';
const pending = new Map(); let serial = 0;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function outputMatch(child, pattern) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`Startup timeout: ${output.slice(-800)}`)), 15000);
    const read = (data) => { output += data; const match = output.match(pattern); if (match) { clearTimeout(timeout); resolve(match); } };
    child.stdout?.on('data', read); child.stderr?.on('data', read);
    child.on('error', (error) => { clearTimeout(timeout); reject(error); });
    child.on('exit', (code) => { clearTimeout(timeout); reject(new Error(`Exited ${code}: ${output.slice(-800)}`)); });
  });
}
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++serial;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}\n${browserLog.slice(-3000)}`)); }, 10000);
    pending.set(id, { resolve: (value) => { clearTimeout(timeout); resolve(value); }, reject: (error) => { clearTimeout(timeout); reject(error); } });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}
try {
  await outputMatch(server, /http:\/\/localhost:5174/);
  browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${path.join(cache, 'profile')}`, 'about:blank'], { windowsHide: true });
  browser.stderr.on('data', (data) => { browserLog += data; });
  const [, endpoint] = await outputMatch(browser, /DevTools listening on (ws:\/\/[^\s]+)/);
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject); });
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data), task = pending.get(msg.id);
    if (!task) return;
    pending.delete(msg.id);
    if (msg.error) task.reject(new Error(JSON.stringify(msg.error))); else task.resolve(msg.result);
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Page.bringToFront');
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Network.enable');
  await cdp('Log.enable');
  console.log('Chromium ready');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const errors = [], consoleErrors = [], badResponses = [], localAssets = new Set();
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') consoleErrors.push(msg.params.entry);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push({ text: msg.params.args.map((arg) => arg.description ?? arg.value).join(' ') });
    }
    if (msg.method === 'Network.responseReceived') {
      const { status, url } = msg.params.response;
      if (status >= 400) badResponses.push([status, url]);
      if (url.startsWith('http://localhost:5174/')) localAssets.add(url);
    }
  });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    if (location.origin !== 'http://localhost:5174') return;
    localStorage.setItem('bias-roulette.chart.auto','off'); localStorage.setItem('encore.chartAuto','off'); localStorage.setItem('bolly.chartAuto','off');
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (event) => __csp.push([event.effectiveDirective, event.blockedURI]));
    // A player: its size, the part of it on screen, and how many pixels a header lies over it.
    window.__view = (host) => {
      const r = host.getBoundingClientRect(), dialog = host.closest('dialog');
      let top = 0, bottom = innerHeight;
      for (let n = host.parentElement; n && n !== document.body; n = n.parentElement) {
        if (getComputedStyle(n).overflowY === 'visible') continue;
        const clip = n.getBoundingClientRect(); // a scroller cuts the player off at its edges
        top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);
      }
      top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
      const header = document.querySelector(dialog ? '.binder-head' : '.top').getBoundingClientRect();
      const covered = Math.max(0, Math.min(bottom, header.bottom) - Math.max(top, header.top));
      return { width: r.width, height: r.height, part: (bottom - top - covered) / r.height, covered };
    };
    window.__yt = []; window.__advances = new Map();
    const timeout = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window);
    let serial = -1;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms === 1200 || ms === 4000) { const id = serial--; __advances.set(id, { fn, ms }); return id; }
      return timeout(fn, ms, ...args);
    };
    window.clearTimeout = (id) => { __advances.delete(id); clear(id); };
    window.__due = () => { const pending = [...__advances.values()]; __advances.clear(); pending.forEach(({fn}) => fn()); };
    window.YT = { Player: class {
      constructor(mount, options) { this.events = options.events; this.videoId = options.videoId; this.plays = 0; this.pauses = 0; this.state = -1; this.host = mount.parentElement; __yt.push(this); queueMicrotask(() => this.events.onReady({target:this})); }
      // What the visitor sees of the player when playback is asked for, below the sticky header.
      playVideo() { this.plays++; this.shown = { ...__view(this.host), hidden: document.hidden }; }
      pauseVideo() { this.pauses++; this.state = 2; this.events.onStateChange({target:this,data:2}); }
      stopVideo() {} destroy() { this.destroyed = true; }
      getPlayerState() { return this.state; }
    }};
    window.__tab = (hidden) => { Object.defineProperty(document,'hidden',{configurable:true,value:hidden}); document.dispatchEvent(new Event('visibilitychange')); };
    window.__emit = (name, data) => { const p = __yt.at(-1); if (name === 'onStateChange') p.state = data; p.events[name]({target:p,data}); };
    const scenario = new URLSearchParams(location.search).get('scenario');
    if (scenario === 'network-check' || scenario === 'live-youtube') delete window.YT;
    if (scenario === 'live-youtube') {
      window.__playing = new Set();
      addEventListener('message', (event) => {
        if (event.origin !== 'https://www.youtube.com' || typeof event.data !== 'string') return;
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (!(message.event === 'onStateChange' && message.info === 1) &&
            !(message.event === 'infoDelivery' && message.info?.playerState === 1)) return;
        const frame = [...document.querySelectorAll('iframe')].find((iframe) => iframe.contentWindow === event.source);
        if (frame) __playing.add(frame.src);
      });
    }
    if (scenario === 'data-retry') {
      const realFetch = window.fetch.bind(window);
      const failOnce = new Set(['/pop/data/data.json', '/kpop/data/data.json', '/anime/data/data.json', '/bollywood/data/data.json']);
      window.fetch = (url, options) => {
        const path = new URL(url, location.href).pathname;
        if (failOnce.delete(path)) return Promise.resolve(new Response('{}', { status: 503 }));
        if (path === '/pop/data/portraits.json') return new Promise((resolve) => {
          window.__releasePortraits = () => resolve(realFetch(url, options));
        });
        return realFetch(url, options);
      };
    }
    if (scenario === 'api-retry') {
      window.__workingYT = window.YT;
      delete window.YT;
      const append = Element.prototype.append;
      Element.prototype.append = function(...items) {
        append.call(this, ...items.filter((item) => item.src !== 'https://www.youtube.com/iframe_api'));
      };
      const setTimer = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => ms === 8000
        ? (window.__apiTimeout = fn, -8000)
        : setTimer(fn, ms, ...args);
    }
  })();` });
  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async function until(expression, timeout = 8000) {
    const end = Date.now() + timeout;
    do { if (await evaluate(expression)) return; await delay(40); } while (Date.now() < end);
    throw new Error(`Timed out: ${expression}\n${JSON.stringify(errors)}\n${await evaluate("JSON.stringify({url:location.href,state:document.readyState,text:document.body?.innerText.slice(0,1800)})")}`);
  }
  async function shot(name) {
    const result = await cdp('Page.captureScreenshot', { format: 'png' });
    const image = Buffer.from(result.data, 'base64');
    await writeFile(path.join(cache, `${name}.png`), image);
    if (shots && /^(landing|bolly)-(desktop|phone)$/.test(name)) {
      await writeFile(path.join(shots, `${name}.png`), image);
    }
  }
  const origin = 'http://localhost:5174/';
  // Each acceptance run starts with a clean collection and Auto settings in this isolated test profile.
  await cdp('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
  const navigate = (page) => cdp('Page.navigate', { url: origin + page });
  const desktop = (height) => cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height, deviceScaleFactor: 1, mobile: false });
  const phone = () => cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const noScroll = 'document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight';
  const landingBoxes = () => evaluate(`[...document.querySelectorAll('.stage-card')].map(card => {
    const { x, y, width, height, right, bottom } = card.getBoundingClientRect();
    return { x, y, width, height, right, bottom };
  })`);
  const click = async (selector) => {
    const { x, y } = await evaluate(`(async () => {
      const node = document.querySelector(${JSON.stringify(selector)});
      node.scrollIntoView({ block: 'center' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = node.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x, y });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x, y });
  };
  const press = (selector, key) => evaluate('(() => { const tab = document.querySelector(' + JSON.stringify(selector)
    + '); tab.focus(); tab.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: ' + JSON.stringify(key) + ' })); })()');
  const checkHitAreas = async (selector) => {
    const missed = await evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).flatMap(node => {'
      + 'node.scrollIntoView({ block: "center" });'
      + 'const { x, y, width, height } = node.getBoundingClientRect();'
      + 'return [[0,-19.5],[0,19.5],[-19.5,0],[19.5,0]].flatMap(([dx,dy]) => {'
      + 'const hit = document.elementFromPoint(x + width/2 + dx, y + height/2 + dy);'
      + 'return node.contains(hit) ? [] : [{ label: node.textContent.trim(), dx, dy, x, y, width, height,'
      + 'hit: hit?.outerHTML.slice(0, 180), innerHeight, innerWidth }]; }); })');
    assert.deepEqual(missed, [], '40px tap targets for ' + selector);
  };

  for (const [page, ready, targetSelector] of [
    ['', 'document.querySelectorAll(".stat:not([hidden])").length === 4', '.continue'],
    ['kpop/', 'document.querySelector("#deck-idols .spin")', '.top [role=tab]'],
    ['pop/', 'document.querySelector("#deck-all .spin")', '.top [role=tab]'],
    ['anime/', 'document.querySelector("#deck-shows .spin")', '.top [role=tab]'],
    ['bollywood/', 'document.querySelector("#deck-stars .spin")', '.top [role=tab]'],
  ]) {
    await navigate(page + '?scenario=network-check' + (page ? '#roulette' : ''));
    await until(ready);
    await evaluate('document.fonts.ready.then(() => true)');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, page + ' phone overflow');
    if (!page) {
      await click('.stage-card[data-side="pop"]');
      assert.equal(await evaluate("document.querySelector('.charts').href"), origin + 'pop/#top100');
      await press('.stage-card[data-side="pop"]', 'ArrowRight');
      assert.equal(await evaluate("document.querySelector('#genre').textContent"), 'Anime');
      await click('#help');
      assert.equal(await evaluate("document.querySelector('#guide').open"), true);
      await click('#guide button');
      const json = await evaluate('performance.getEntriesByType("resource").filter(x => x.name.endsWith(".json")).map(x => new URL(x.name).pathname)');
      assert.deepEqual(json.sort(), ['/data/landing.json']);
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".stage-card")].map(card => card.dataset.side)'), ['kpop', 'pop', 'anime', 'bollywood']);
      await until('[...document.querySelectorAll(".card-face img")].filter(image => image.complete && image.naturalWidth).length >= 6');
      await evaluate('localStorage.setItem("bias-roulette.lastSide","bollywood"); dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}))');
      assert.equal(await evaluate('document.querySelector(".continue").href'), origin + 'bollywood/#roulette');
      assert.equal(await evaluate(noScroll), true, 'landing fits 390 × 844');
      const boxes = await landingBoxes();
      assert.ok(boxes.every(({ width, height, bottom }) => width >= 168 && height >= 100 && height < 152 && bottom < 844), 'two-column genre covers');
      assert.equal(new Set(boxes.map(({ y }) => y)).size, 2, 'two rows on phones');
    }
    await until('document.querySelector(' + JSON.stringify(targetSelector) + ')?.getBoundingClientRect().height > 0');
    await checkHitAreas(targetSelector);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, page + ' small phone overflow');
    await checkHitAreas(targetSelector);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const smallText = await evaluate(`[...document.querySelectorAll("body *")].filter(node => {
      if (node.closest("[hidden], [aria-hidden=true], .sr-only, .tcg-back-mark") || !node.offsetWidth || !node.offsetHeight) return false;
      return [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim())
        && parseFloat(getComputedStyle(node).fontSize) < 12;
    }).slice(0, 10).map(node => [node.className, node.textContent.trim().slice(0,50)])`);
    assert.deepEqual(smallText, [], page + ' visitor text below 12px');
    assert.deepEqual(await evaluate('__csp'), [], page + ' CSP violations');
    if (!page || page === 'anime/' || page === 'bollywood/') {
      await evaluate('scrollTo(0, 0)');
      const name = !page ? 'landing' : page === 'anime/' ? 'anime' : 'bolly';
      await shot(name + '-phone');
      if (page !== 'anime/') {
        await desktop(720);
        await until('innerWidth === 1280 && innerHeight === 720');
        if (!page) {
          assert.equal(await evaluate(noScroll), true, 'landing fits 1280 × 720');
          const boxes = await landingBoxes();
          assert.equal(new Set(boxes.map(({ y }) => y)).size, 1, 'landing desktop cards share a row');
          assert.ok(boxes.every(({ width, height, right, bottom }) => width > 240 && height > 135 && width > height && right < 1280 && bottom < 720), 'four landscape genre covers');
        }
        await shot(name + '-desktop');
        await phone();
      }
    }
  }
  assert.deepEqual(badResponses, [], 'startup HTTP errors');
  assert.deepEqual(consoleErrors.map(({ text, url }) => ({ text, url })), [], 'startup console errors');
  console.log('Five pages started cleanly, ' + localAssets.size + ' distinct local URLs loaded');

  // One shared flow, run against every side: the engine and the features are identical, only the look differs.
  const SIDES = [
    { id: 'kpop', storage: 'kpop', deck: 'idols', label: 'K-pop', stats: ['Spotify streams', 'MV views', 'Score'] },
    { id: 'pop', storage: 'encore', deck: 'all', label: 'Pop & Latin', stats: ['Spotify streams', 'MV views', 'Score'] },
    { id: 'anime', storage: 'anime', deck: 'shows', label: 'Anime', stats: ['MV views', 'Year'] },
    { id: 'bollywood', storage: 'bolly', deck: 'stars', label: 'Bollywood', stats: ['MV views'] },
  ];
  const menu = (mode, current) => SIDES.map(({ id, label }) => `${label}|${id === current ? '#' : `../${id}/#${mode}`}|${id === current}`);
  const text = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  for (const side of SIDES) {
    const before = consoleErrors.length;
    const deck = `#deck-${side.deck}`;
    await navigate(`${side.id}/#roulette`);
    await until(`document.querySelector("${deck} .spin")`);
    assert.equal(await text('h1'), `${side.label} Roulette`, `${side.id}: Roulette heading`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".genre-menu a")].map(a => a.textContent + "|" + a.getAttribute("href") + "|" + a.hasAttribute("aria-current"))'),
      menu('roulette', side.id), `${side.id}: genre menu links all four sides`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".top [role=tab]")].map(tab => tab.textContent)'), ['Roulette', 'Top 100', 'Bias Cup']);
    assert.equal(await evaluate('document.querySelector("#openBinder").getAttribute("aria-label")'), 'Collection 0 cards');
    assert.equal(await evaluate('document.querySelector("#dailyDropBtn, #unseenBtn, #quickBtn, [data-deck]") === null && !/Today.s drop|Unseen pull|Just play one|Duplicate/.test(document.body.innerText)'), true, `${side.id}: no removed features`);
    // Roulette: Choose for me runs the whole round and ends with the MV playing. A few rounds on Anime, so single-song shows are met too.
    for (let round = 1; round <= (side.id === 'anime' ? 5 : 1); round++) {
      if (round > 1) await click(`${deck} .spin`); // AGAIN
      await click(`${deck} .auto`);
      await until(`__yt.length === ${round} && __yt[${round - 1}].plays > 0`);
      await evaluate('__emit("onStateChange", 1)');
      assert.equal(await evaluate(`document.querySelector("${deck} .result").hidden`), false, `${side.id}: result shown`);
      assert.match(await text(`${deck} .now`), /Now playing:/);
      assert.equal(await evaluate(`document.querySelector("${deck} .big-slot .card") !== null && document.querySelector("${deck} .player-slot").hidden`), false);
    }
    const rounds = await evaluate('__yt.length');
    await click('#openBinder');
    assert.equal(await evaluate('document.querySelector("#binder").open && document.querySelector("#binderGrid").childElementCount > 0'), true, `${side.id}: collection opens`);
    await click('[data-bt="s"]');
    assert.equal(await evaluate("document.querySelector('#binderGrid').childElementCount"), 60);
    await click('#moreCards');
    assert.equal(await evaluate("document.querySelector('#binderGrid').childElementCount"), 120);
    await click('#closeBinder');
    // Top 100: Pull reaches the card, the player, the stats strip and the three result buttons.
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
    assert.equal(await text('h1'), `${side.label} Top 100`, `${side.id}: Top 100 heading`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".genre-menu a")].map(a => a.getAttribute("href"))'),
      menu('top100', side.id).map((entry) => entry.split('|')[1]), `${side.id}: menu keeps the mode`);
    assert.equal(await evaluate('document.querySelector("#chartBox").open'), false, `${side.id}: chart starts collapsed`);
    assert.equal(await text('#chartName'), `The all-time ${side.label} Top 100`);
    assert.equal(await evaluate('[...document.querySelectorAll(".range button")].map(b => b.textContent).join()'), 'Top 10,Top 50,Top 100');
    await click('#r10');
    assert.equal(await evaluate(`localStorage.getItem("${side.storage}.range") + document.querySelector("#r10").getAttribute("aria-pressed")`), '10true');
    await click('#pull');
    await until(`__yt.length === ${rounds + 1} && __yt[${rounds}].plays > 0`);
    await evaluate('__emit("onStateChange", 1)');
    assert.equal(await evaluate('document.querySelector("#tResult").hidden'), false);
    assert.equal(await evaluate('document.querySelector("#tCard .card") !== null && document.querySelector("#tPlayer").childElementCount > 0'), true, `${side.id}: card and player`);
    assert.equal(await evaluate('+document.querySelector("#tCard .stamp").textContent.match(/#(\\d+)/)[1] <= 10'), true, `${side.id}: Top 10 pull stays in the top 10`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#tStats dt")].map(dt => dt.textContent)'), side.stats, `${side.id}: stats strip`);
    assert.equal(await evaluate('document.querySelectorAll("#chart li.playing").length'), 1, `${side.id}: playing row highlighted`);
    assert.match(await text('#topAnnounce'), /^Now playing #\d+: /);
    assert.deepEqual(await evaluate('["#tAgain", "#tNext", "#tJump"].map(s => document.querySelector(s).textContent.replace(/#\\d+ .*/, "#"))'), ['Pull again', 'Next: #', 'Full chart']);
    await click('#tNext');
    await until(`__yt.length === ${rounds + 2}`);
    assert.equal(await evaluate('document.querySelectorAll("#chart li.playing").length'), 1);
    await click('#tAgain');
    await until(`__yt.length === ${rounds + 3}`);
    await click('#tJump');
    assert.equal(await evaluate('document.querySelector("#chartBox").open'), true);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${side.id}: no phone overflow`);
    await click('#r100');
    assert.deepEqual(await evaluate('__csp'), [], `${side.id}: CSP violations`);
    assert.deepEqual(consoleErrors.slice(before).map(({ text, url }) => ({ text, url })), [], `${side.id}: console errors`);
    console.log(`${side.label}: genre menu, Choose for me, collection, Top 100 pull, stats strip, Next, Full chart passed`);
  }

  await navigate('kpop/#surprise');
  await until('__yt.length === 1 && location.hash === "#top100"');
  await navigate('pop/#roulette');
  await until('document.querySelector(".spin")');
  assert.equal(await evaluate('document.querySelector("#ring").childElementCount'), 0);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 185, y: 275});
  await until('document.querySelector(".wheel-peek:not([hidden])")?.textContent.length > 0');
  await evaluate('document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: 18, clientY: 200 }))');
  assert.equal(await evaluate('!!document.querySelector(".sound-wave")'), true);
  await click('.spin');
  await until('document.querySelector(".spin").textContent === "STOP"');
  await delay(3100);
  assert.equal(await evaluate('document.querySelector(".wheel-wrap").classList.contains("rolling")'), true);
  assert.equal(await evaluate('document.querySelectorAll(".hand .card").length'), 0);
  await until('document.querySelector(".tally").textContent === "1 / 3"');
  await until('document.querySelector(".spin").textContent === "SPIN"');
  assert.equal(await evaluate('document.querySelector(".readout").textContent === document.querySelector(".hand .name").textContent'), true);
  assert.equal(await evaluate('document.querySelectorAll(".sound-wave, .spark-note").length'), 0);
  await click('.spin');
  await until('document.querySelector(".spin").textContent === "STOP"');
  await click('.spin');
  await until('document.querySelector(".tally").textContent === "2 / 3"', 2500);
  assert.equal(await evaluate('document.querySelectorAll(".hand .card").length'), 2);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await cdp('Network.setBlockedURLs', { urls: ['https://*'] });

  for (const side of SIDES.filter((x) => x.id !== 'pop')) { // Pop's own retry, tabs and credits follow
    await navigate(`${side.id}/?scenario=data-retry#roulette`);
    await until('document.querySelector("main button")?.textContent === "Retry"');
    assert.equal(await evaluate('[...document.querySelectorAll(".top [role=tab], #openBinder")].every(button => button.disabled)'), true, `${side.id}: disabled while data is missing`);
    await evaluate('document.querySelector("main button").click()');
    await until(`document.querySelector("#deck-${side.deck} .spin") && !document.querySelector("#openBinder").disabled`);
  }
  await navigate('pop/?scenario=data-retry#roulette');
  await until('document.querySelector("main button")?.textContent === "Retry"');
  assert.equal(await evaluate('[...document.querySelectorAll(".top [role=tab], #openBinder")].every(button => button.disabled)'), true);
  await evaluate('document.querySelector("main button").click()');
  await until('document.querySelector("#deck-all .spin") && !document.querySelector("#openBinder").disabled');
  await press('#tab-roulette', 'ArrowRight');
  await until('document.activeElement.id === "tab-top100" && !document.querySelector("#top100").hidden');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".top [role=tab]")].map(tab => tab.tabIndex)'), [-1, 0, -1]);
  await press('#tab-top100', 'Home');
  assert.equal(await evaluate('document.activeElement.id'), 'tab-roulette');
  await press('#tab-roulette', 'ArrowLeft');
  assert.equal(await evaluate('document.activeElement.id'), 'tab-cup');
  await press('#tab-cup', 'Home');
  await press('#tab-roulette', 'End');
  assert.equal(await evaluate('document.activeElement.id'), 'tab-cup');
  await press('#tab-cup', 'ArrowLeft');
  assert.equal(await evaluate('document.activeElement.id'), 'tab-top100');
  await evaluate('document.querySelector("#credits").open = true; __releasePortraits()');
  await until('document.querySelector("#creditList").children.length > 0');

  console.log('Catalog retries, delayed portraits, tabs and reduced motion passed');

  // Auto, on every side: startup, blocked start, manual Skip race, three strikes and Resume, hidden tab waits, mode-away/back.
  for (const side of SIDES) {
    const name = side.id;
    await cdp('Page.navigate', { url: `http://localhost:5174/${name}/#top100` });
    await until(`document.querySelector('#chartAuto') && !document.querySelector('#chartAuto').disabled && document.querySelectorAll('#chart li').length >= 90`);
    assert.equal(await evaluate('__yt.length'), 0, `${name}: restored mode is silent`);
    await evaluate(`document.querySelector('#chartAuto').click()`);
    await until('__yt.length === 1');
    assert.equal(await evaluate(`document.querySelector('#tCard .stamp') !== null`), false, `${name}: short has no stamp`);
    await evaluate(`__emit('onAutoplayBlocked')`);
    assert.equal(await evaluate(`document.querySelector('#tPlayer + .tap-to-play').hidden`), false);
    await evaluate(`document.querySelector('#tPlayer + .tap-to-play').click(); __emit('onStateChange',1); __emit('onStateChange',0);`);
    assert.equal(await evaluate('__advances.size'), 1);
    // A manual Skip must beat the old ended callback and retain the full ceremony.
    await evaluate(`window.__staleAdvance = [...__advances.values()][0].fn; document.querySelector('#pull').click(); __staleAdvance();`);
    await until('__yt.length === 2');
    assert.equal(await evaluate(`document.querySelector('#tCard .stamp') !== null`), true, `${name}: manual stamp remains`);
    // Three distinct attempts fail; duplicate error events cannot add strikes.
    for (let i = 0; i < 3; i++) {
      await evaluate(`__emit('onError',101); __emit('onError',101);`);
      if (i < 2) { await evaluate('__due()'); await until(`__yt.length === ${i + 3}`); }
    }
    assert.equal(await evaluate('__advances.size'), 0);
    assert.equal(await evaluate(`document.body.innerText.includes("3 videos in a row wouldn't play here. Auto paused.")`), true);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Resume').focus()`);
    assert.equal(await evaluate('document.activeElement.textContent'), 'Resume');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await until('__yt.length === 5');
    // YouTube allows no new video in a hidden tab: Auto waits, and goes on when the visitor returns.
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); __tab(true); window.__scrolls = 0; const scroll = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function(...args) { __scrolls++; return scroll.apply(this, args); }; __due();`);
    await delay(300);
    assert.equal(await evaluate('__yt.length'), 5, name + ': no new video in a hidden tab');
    assert.equal(await evaluate('__scrolls'), 0, name + ': a hidden tab does not scroll');
    await evaluate('__tab(false)');
    await until('__yt.length === 6 && __yt[5].plays > 0');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); window.__awayAdvance=[...__advances.values()][0].fn; document.querySelector('[data-mode="roulette"]').click(); document.querySelector('[data-mode="top100"]').click(); __awayAdvance();`);
    await delay(450);
    assert.equal(await evaluate('__yt.length'), 6, `${name}: returning mode does not revive pending advance`);
    await evaluate(`document.querySelector('#chartAuto').scrollIntoView({block:'center'})`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${name}: no phone overflow`);
    await shot(`${name}-phone`);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await shot(`${name}-desktop`);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    // Exercise the real Roulette wiring as well as Top 100.
    await evaluate(`document.querySelector('[data-mode="roulette"]').click()`);
    const autoSelector = `#deck-${side.deck} .autoplay input[data-auto="on"]`;
    assert.equal(await evaluate(`!document.querySelector('${autoSelector}').closest('[hidden]')`), true, `${name}: Roulette Auto is available from the first screen`);
    await evaluate(`document.querySelector('${autoSelector}').checked=false; document.querySelector('${autoSelector}').dispatchEvent(new Event('change')); document.querySelector('${autoSelector}').click();`);
    await until('__yt.length === 7');
    for (let i = 0; i < 3; i++) {
      await evaluate(`__emit('onError',101); __emit('onError',101);`);
      if (i < 2) { await evaluate('__due()'); await until(`__yt.length === ${i + 8}`); }
    }
    assert.equal(await evaluate(`document.body.innerText.includes("3 videos in a row wouldn't play here. Auto paused.")`), true, `${name}: Roulette strike pause`);
    assert.equal(await evaluate('__advances.size'), 0);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Resume' && !b.closest('[hidden]')).click()`);
    await until('__yt.length === 10');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); __tab(true); __due();`);
    await delay(300);
    assert.equal(await evaluate('__yt.length'), 10, name + ': Roulette starts nothing in a hidden tab');
    await evaluate('__tab(false)');
    await until('__yt.length === 11 && __yt[10].plays > 0');
    await evaluate(`__emit('onStateChange',0); window.__rouletteStale=[...__advances.values()][0].fn; document.querySelector('[data-mode="top100"]').click(); document.querySelector('[data-mode="roulette"]').click(); __rouletteStale();`);
    await delay(450); assert.equal(await evaluate('__yt.length'), 11);
    await evaluate(`document.querySelector('[data-mode="top100"]').click(); document.querySelector('#chart .row').click();`);
    await until('__yt.length === 12');
    await evaluate(`__emit('onStateChange',1); __emit('onStateChange',0); window.__genreStale=[...__advances.values()][0].fn; dispatchEvent(new PageTransitionEvent('pagehide')); dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); __genreStale();`);
    await delay(450); assert.equal(await evaluate('__yt.length'), 12, `${name}: genre navigation cancels advances across page cache restore`);
    console.log(`${name}: Auto startup, blocked start, manual Skip race, three strikes/Resume, hidden tab waits, mode-away/back, Roulette Auto and responsive layout passed`);
  }

  // ---------- the player rules, and a round that survives a mode switch ----------
  const LANDSCAPE = [844, 390], SIZES = [[1440, 900], [390, 844], LANDSCAPE];
  const size = ([width, height]) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: height !== 900 });
  const motion = (value) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const key = async (name) => {
    const [code, text] = { Tab: [9], Enter: [13, '\r'], Escape: [27], ' ': [32, ' '], PageUp: [33], PageDown: [34], End: [35], Home: [36], ArrowUp: [38], ArrowDown: [40] }[name];
    const params = { key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: code };
    await cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...params });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  };
  /** How many pixels in and around the focused element change when it loses the focus. */
  const focusRing = async () => {
    const clip = await evaluate(`(async () => {
      await new Promise(done => setTimeout(done, 200));
      const r = document.activeElement.getBoundingClientRect();
      return { x: r.x + scrollX - 8, y: r.y + scrollY - 8, width: r.width + 16, height: r.height + 16, scale: 1 };
    })()`);
    const picture = async () => (await cdp('Page.captureScreenshot', { format: 'png', clip })).data;
    const on = await picture();
    await evaluate('window.__focused = document.activeElement; __focused.blur()');
    const off = await picture();
    await evaluate('__focused.focus({ focusVisible: true })');
    // Compared in an empty page: the game's own content policy allows no data: requests.
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const { result } = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
      const [a, b] = await Promise.all(${JSON.stringify([on, off])}.map(async (data) => {
        const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      }));
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90) changed++;
      return changed;
    })()` }, sessionId);
    await send('Target.closeTarget', { targetId });
    await cdp('Page.bringToFront');
    return result.value;
  };
  const checkShown = async (name) => {
    const shown = await evaluate('__yt.at(-1).shown');
    assert.ok(shown.width >= 200 && shown.height >= 200, `${name}: player at least 200 x 200, got ${JSON.stringify(shown)}`);
    assert.ok(shown.part > 0.5 && !shown.hidden, `${name}: more than half of the player visible, got ${JSON.stringify(shown)}`);
    assert.ok(shown.covered < 1, `${name}: no header over the player, got ${JSON.stringify(shown)}`);
  };
  /** Text, buttons, light or confetti in front of the player. */
  const inFront = (host) => evaluate(`(() => {
    const box = document.querySelector('${host}').getBoundingClientRect(), over = [];
    const hits = (r) => r.width > 0 && r.left < box.right - 1 && r.right > box.left + 1 && r.top < box.bottom - 1 && r.bottom > box.top + 1;
    for (const layer of document.querySelectorAll('#fx, .feedback')) {
      if (!layer.childElementCount || getComputedStyle(layer).display === 'none') continue;
      const hole = getComputedStyle(layer).clipPath.match(/Z ?M ?([\\d.-]+) ([\\d.-]+)/);
      const z = layer.currentCSSZoom || 1;
      if (!hole || Math.abs(hole[1] * z - box.left) > 5 || Math.abs(hole[2] * z - box.top) > 5) over.push([layer.id || layer.className, getComputedStyle(layer).clipPath, box.left, box.top].join(' '));
    }
    for (const node of document.querySelectorAll('.toast, .tap-to-play, .auto-paused, .pointer-glow')) if (hits(node.getBoundingClientRect())) over.push(node.className);
    // The card's own sparks, flare and stamp may pass the player, behind it.
    const slot = document.querySelector('${host}').closest('.player-slot'), card = slot.previousElementSibling;
    if (getComputedStyle(slot).zIndex !== '1' || getComputedStyle(card).isolation !== 'isolate') over.push('card effects');
    return over;
  })()`);
  for (const side of SIDES) {
    const deck = `#deck-${side.deck}`;
    const first = side === SIDES[0];
    for (const at of SIZES) {
      const name = `${side.id} ${at.join('x')}`;
      await size(at);
      // Real spins, smooth scrolling and effects on one side; the others share its code and check the rules.
      await motion(first ? 'no-preference' : 'reduce');
      await navigate(`${side.id}/?rules=${at[0]}#roulette`);
      await until(`document.querySelector("${deck} .spin")`);
      const spin = await evaluate(`(() => { const r = document.querySelector('.spin').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()`);
      assert.ok(spin[0] > 0 && spin[1] <= spin[2], `${name}: SPIN is on the first screen`);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${name}: no overflow`);
      await evaluate(`document.querySelector('${deck} .auto').focus()`);
      await key('Enter');
      await until('__yt.length === 1 && __yt[0].plays === 1', 30000);
      await checkShown(`${name} Roulette`);
      assert.equal(await evaluate('document.activeElement.className'), 'result', `${name}: the keyboard is on the result, not on the page`);
      assert.match(await text(`${deck} .hint`), / by .+(wins and joins your collection|You already have this card)/, `${name}: the result is announced`);
      await evaluate('__emit("onStateChange", 1)');
      if (first && at[0] === 1440) {
        const { x, y } = await evaluate(`(() => { const r = document.querySelector('.result .player').getBoundingClientRect(); return { x: r.left - 12, y: r.top + 80 }; })()`);
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 5, y });
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await delay(120);
        await evaluate(`document.querySelector('.result').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: ${x}, clientY: ${y} }))`);
        await delay(120);
        assert.equal(await evaluate('document.querySelectorAll(".spark-note").length > 0'), true, 'sparks fly beside the player');
      }
      assert.deepEqual(await inFront(`${deck} .player`), [], `${name}: nothing in front of the Roulette player`);
      // Mode switch: the video is paused and still there.
      await click('#tab-top100');
      assert.deepEqual(await evaluate('[__yt[0].pauses, !!__yt[0].destroyed]'), [1, false], `${name}: leaving pauses and keeps the video`);
      await until('document.querySelector("#ring").childElementCount > 0');
      await click('#pull');
      await until('__yt.length === 2 && __yt[1].plays === 1');
      await checkShown(`${name} Top 100`);
      assert.deepEqual(await inFront('#tPlayer'), [], `${name}: nothing in front of the Top 100 player`);
      await click('#tab-roulette');
      assert.deepEqual(await evaluate(`[__yt[0].plays, !!__yt[0].destroyed, document.querySelector('${deck} .result').hidden]`), [1, false, false], `${name}: back, with the same video, quiet`);
      assert.equal(await evaluate('__yt[1].pauses'), 1);
    }
    if (!first) continue;
    await size([390, 844]);
    // Halfway through a round: the finalists stay, and so does the one still on the wheel.
    await click(`${deck} .spin`);
    await until(`document.querySelector('${deck} .spin').textContent === 'SPIN'`);
    await click(`${deck} .spin`);
    await until(`document.querySelector('${deck} .spin').textContent === 'STOP'`);
    await click('#tab-top100');
    await click('#tab-roulette');
    await until(`document.querySelector('${deck} .tally').textContent === '1 / 3' && document.querySelector('${deck} .spin').textContent === 'SPIN'`);
    const drawn = await evaluate(`document.querySelector('${deck} .hand .name').textContent`);
    // The same during "Choose for me": it ends after the spin on the wheel and waits.
    await click(`${deck} .auto`);
    await until(`document.querySelectorAll('${deck} .hand .card').length === 2`);
    await click('#tab-top100');
    await delay(1500);
    await click('#tab-roulette');
    const kept = await evaluate(`[...document.querySelectorAll('${deck} .hand .name')].map(n => n.textContent)`);
    assert.equal(kept[0], drawn, `${side.id}: the finalists are still there`);
    assert.ok(kept.length >= 2);
    assert.equal(await evaluate(`[document.querySelector('${deck} .spin').textContent, __yt.length].join()`), 'SPIN,2', `${side.id}: nothing went on behind the other mode`);
  }
  console.log('Player rules at three sizes and a mode switch passed on all four sides, half a round on one');

  // ---------- nothing slides over a video that plays ----------
  const quietScroll = (expression) => evaluate(`(async () => { ${expression}; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
  for (const at of SIZES) {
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
    covered = 0;
    for (let y = 0; y <= 400; y += 25) {
      await quietScroll(`document.querySelector('#binderBody').scrollTop = ${y}`);
      covered = Math.max(covered, await evaluate('__view(document.querySelector("#binderPlayer")).covered'));
    }
    assert.ok(covered < 1, `${name}: the Collection header lies ${covered} px over the video`);
    await click('#closeBinder');
    await until('document.querySelector("#binderItem").hidden');

    // The Collection scrolls from the keyboard, wherever the focus is. It opens with the focus in the header.
    const place = 'document.querySelector("#binderBody").scrollTop';
    const settled = () => evaluate(`(async () => { let last, same = 0; while (same < 3) { await new Promise(done => setTimeout(done, 80)); same = last === ${place} ? same + 1 : 0; last = ${place}; } return last; })()`);
    const scrolls = async (what) => {
      await quietScroll(`${place} = 0`);
      const [max, view] = await evaluate('(b => [b.scrollHeight - b.clientHeight, b.clientHeight])(document.querySelector("#binderBody"))');
      assert.ok(max > 0, `${name}, ${what}: there is something to scroll`);
      const seen = {};
      for (const press of ['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'End', 'Home']) { await key(press); seen[press] = await settled(); }
      const near = (a, b) => Math.abs(a - b) < 2;
      assert.ok(near(seen.PageDown, Math.min(max, view * .875)) && near(seen.ArrowDown, Math.min(max, 40)) && seen.End >= max - 2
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
    assert.ok(await settled() > 100, `${name}: Page Down scrolls from the search field`);
    await click('#binderTitle');
    await scrolls('after a press on the title');
    await click('[data-bt=a]');
    await click('#binderGrid .card-open');
    assert.equal(await evaluate('document.activeElement.id'), 'binderBack');
    await scrolls('the songs of an artist');
    await key('Escape'); await key('Escape');
    assert.equal(await evaluate('document.querySelector("#binder").open'), false);
  }
  console.log('Headers and messages stay off a playing video at three sizes; a first card from Top 100 keeps Quick; the Collection scrolls from the keyboard');

  // Cards from another tab or a restored backup are kept when this page wins one.
  await motion('reduce');
  await navigate('kpop/?tabs#top100');
  await until('document.querySelectorAll("#chart li").length >= 90');
  await evaluate('localStorage.setItem("kpop.collection.v1", JSON.stringify({ a: ["IU"], s: ["AAAAAAAAAAA"] }))');
  await click('#pull');
  await until('__yt.length === 1');
  const both = await evaluate('JSON.parse(localStorage.getItem("kpop.collection.v1"))');
  assert.ok(both.a.includes('IU') && both.s.includes('AAAAAAAAAAA') && both.s.includes(await evaluate('__yt[0].videoId')), 'cards stored since the page loaded are kept: ' + JSON.stringify(both));
  assert.equal(await evaluate('(p => p.owned.kpop === +document.querySelector("#binderCount").textContent && p.ids.kpop.includes("AAAAAAAAAAA"))(JSON.parse(localStorage.getItem("bias-roulette.passport.v1")))'), true, 'the Passport counts them');

  // The wheel face: a double click starts one spin and does not stop it.
  await size([1440, 900]);
  await motion('no-preference');
  await navigate('pop/?face#roulette');
  await until('document.querySelector("#deck-all .spin")');
  const face = await evaluate(`(() => { const r = document.querySelector('.wheel-canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * .8 }; })()`);
  for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, button: 'left', clickCount, ...face });
  await delay(1800);
  assert.equal(await text('.spin'), 'STOP', 'a double click on the wheel does not brake it');
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...face });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...face });
  await until('document.querySelector(".tally").textContent === "1 / 3" && document.querySelector(".spin").textContent === "SPIN"', 2500);
  assert.match(await evaluate('document.querySelector(".wheel-canvas").getAttribute("aria-label")'), /^Wheel with 24 of \d+ artists$/);
  // Round length: Full waits for the next draw when one is on the table.
  await click('[data-round=full]');
  assert.equal(await text('.tally'), '1 / 3');
  assert.match(await text('.hint'), /Full round: 5 finalists, first to 3 hits\. It starts with the next draw\./);
  await navigate('pop/?round#roulette');
  await until('document.querySelector(".tally")?.textContent === "0 / 5"');
  await click('[data-round=quick]');
  assert.equal(await text('.tally'), '0 / 3', 'before the first draw it counts at once');
  // The genre you are on closes the menu and stays in the mode.
  await click('#tab-top100');
  await click('#genreSummary');
  await click('.genre-menu [aria-current]');
  assert.deepEqual(await evaluate('[document.querySelector("#genre").open, location.hash, document.querySelector("#top100").hidden]'), [false, '#top100', false]);

  // ---------- a visitor of 1.2.0 returns, and uses only the keyboard ----------
  const old = JSON.parse(await readFile(new URL('./fixtures/storage-1.2.0.json', import.meta.url), 'utf8'));
  const oldKeys = old.keys ?? old;
  await motion('reduce');
  await navigate('?restore');
  await until('document.readyState === "complete"');
  await evaluate(`localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(oldKeys)})) localStorage.setItem(k, v)`);
  for (const side of SIDES) {
    const deck = `#deck-${side.deck}`;
    await size([390, 844]);
    await navigate(`${side.id}/#roulette`);
    await until(`document.querySelector("${deck} .spin")`);
    const saved = JSON.parse(oldKeys[`${side.storage}.collection.v1`]);
    assert.equal(await text('#binderCount'), String(saved.a.length + saved.s.length), `${side.id}: same card count`);
    assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('${side.storage}.collection.v1'))`), saved, `${side.id}: same cards`);
    assert.equal(await text(`${deck} .tally`), '0 / 5', `${side.id}: keeps Full rounds`);
    assert.equal(await evaluate('document.querySelector("#sound").dataset.on'), String(oldKeys[`${side.storage}.sound`] !== 'off'), `${side.id}: sound setting`);
    // A collected song opens with the keyboard, plays, and Escape goes back to it.
    await evaluate('document.querySelector("#openBinder").focus()');
    await key('Enter');
    assert.equal(await evaluate('[...document.querySelectorAll("#binderGrid > .face-down")].every(card => card.getAttribute("aria-hidden") === "true")'), true, `${side.id}: backs are not read out`);
    await evaluate('document.querySelector("[data-bt=s]").focus()'); await key(' ');
    await evaluate('document.querySelector("#binderOwned").focus()'); await key(' ');
    assert.equal(await evaluate('document.querySelectorAll("#binderGrid .card-open").length'), saved.s.length, `${side.id}: every song is there`);
    await key('Tab');
    const opened = await evaluate('document.activeElement.dataset.open');
    const ring = await focusRing();
    assert.ok(ring > 400, `${side.id}: the focus on a collected card can be seen, ${ring} pixels change`);
    await key('Enter');
    await until('__yt.length === 1 && __yt[0].plays === 1');
    assert.equal(await evaluate('__yt[0].videoId'), opened, `${side.id}: the card plays its song`);
    await checkShown(`${side.id} Collection`);
    await key('Escape');
    assert.deepEqual(await evaluate('[document.querySelector("#binder").open, document.activeElement.dataset.open, !!__yt[0].destroyed]'), [true, opened, true], `${side.id}: Escape goes back to the card`);
    await evaluate('document.querySelector("[data-bt=a]").focus()'); await key(' ');
    await click('#binderGrid .card-open');
    assert.match(await text('#binderNote'), /songs? collected|No songs by/);
    await key('Escape'); await key('Escape');
    assert.equal(await evaluate('document.querySelector("#binder").open'), false);
    // A whole round with Space and Enter only.
    await evaluate(`document.querySelector('${deck} .spin').focus()`);
    for (let n = 0; n < 60 && await text(`${deck} .spin`) !== 'AGAIN'; n++) {
      await key(n % 2 ? 'Enter' : ' ');
      await until(`document.querySelector('${deck} .spin').getAttribute('aria-disabled') !== 'true' && ['SPIN', 'AGAIN'].includes(document.querySelector('${deck} .spin').textContent)`);
      await delay(260);
      assert.equal(await evaluate('document.activeElement.className'), 'spin', `${side.id}: the keyboard stays on Spin`);
    }
    await until('__yt.length === 2 && __yt[1].plays === 1');
    assert.ok(await evaluate('+document.querySelector("#binderCount").textContent') >= saved.a.length + saved.s.length);
    await click('#tab-top100');
    assert.equal(await evaluate(`document.querySelector('.range [aria-pressed=true]').id`), 'r' + (oldKeys[`${side.storage}.range`] ?? 100), `${side.id}: chart range`);
    // Top 100 Auto is switched off by this script's own page setup, so it is not compared here.
  }
  console.log('Returning visitor: cards, counts and settings of 1.2.0 kept on all four sides; Collection and a full round by keyboard passed');

  if (liveBollywood) {
    await cdp('Network.setBlockedURLs', { urls: [] });
    const liveErrors = consoleErrors.length;
    await desktop(720);
    await navigate('bollywood/?scenario=live-youtube#roulette');
    await until('document.querySelector("#deck-stars .auto:not(:disabled)")');
    const playLive = async (button, host) => {
      await click(button);
      const frame = `document.querySelector('${host} iframe')`;
      const tap = `${host} + .tap-to-play`;
      const playing = `${frame} && __playing.has(${frame}.src)`;
      await until(`(${playing}) || document.querySelector('${tap}') || document.querySelector('${host} .fallback')`, 30000);
      if (await evaluate(`document.querySelector('${tap}') !== null`)) await click(tap);
      assert.equal(await evaluate(`document.querySelector('${host} .fallback') === null`), true, host + ' live YouTube failed');
      await until(playing, 30000);
    };
    await playLive('#deck-stars .auto', '#deck-stars .player');
    await click('#tab-top100');
    await until('document.querySelectorAll("#chart li").length >= 90 && !document.querySelector("#pull").disabled');
    await playLive('#pull', '#tPlayer');
    assert.deepEqual(await evaluate('__csp'), [], 'live Bollywood CSP violations');
    assert.deepEqual(consoleErrors.slice(liveErrors).map(({ text, url }) => ({ text, url })), [], 'live Bollywood console errors');
    console.log('Bollywood: live YouTube reported PLAYING in Roulette and Top 100. Zero CSP and console errors.');
  }
  assert.deepEqual(errors, [], 'browser exceptions');
  await writeFile(path.join(cache, 'assets.txt'), 'Generated by tests/browser-hangout.mjs: landing-phone.png, landing-desktop.png, bolly-phone.png, bolly-desktop.png, anime-phone.png, kpop-phone.png, kpop-desktop.png, pop-phone.png, pop-desktop.png; profile/ is the isolated Chromium profile.\n');
  console.log('Browser acceptance: all five pages passed; 0 exceptions. Screenshots: .cache/hangout-check/');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) await Promise.race([send('Browser.close'), delay(500)]); } catch {}
  socket?.close(); browser?.kill(); server.kill();
}
