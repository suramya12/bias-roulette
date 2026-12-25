// The Bias Cup in a real Chrome: node tests/cup-browser.mjs
// Needs Chrome (CHROME_PATH when it is elsewhere) and nothing else. The server takes a free port and the
// browser a new profile, so several copies can run at once. YouTube and the pictures are stand-ins.
// AXE_PATH=<path to axe.min.js> adds the accessibility scan. CUP_SHOTS=<folder> saves a picture of each screen.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeCup, encodeCup } from '../pop/src/cup/link.js';
import { choose, createCup, isDone, result } from '../pop/src/cup/rules.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const printed = (child, pattern) => new Promise((resolve, reject) => {
  let out = '';
  const timer = setTimeout(() => reject(new Error(`No start: ${out.slice(-500)}`)), 30000);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { out += data; const m = out.match(pattern); if (m) { clearTimeout(timer); resolve(m); } });
});

const YOUTUBE = `window.__players=[];window.YT={Player:class{constructor(mount,o){Object.assign(this,{o,id:o.videoId,host:mount.parentElement,playing:false});__players.push(this);queueMicrotask(()=>o.events.onReady({target:this}))}
state(data){this.playing=data===1;this.o.events.onStateChange({target:this,data})}playVideo(){const r=this.host.getBoundingClientRect();this.at={w:r.width,h:r.height};setTimeout(()=>this.destroyed||this.state(1),20)}pauseVideo(){this.state(2)}
loadVideoById(v){this.id=v.videoId??v;this.playVideo()}cueVideoById(v){this.id=v.videoId??v}stopVideo(){}mute(){}unMute(){}setVolume(){}getPlayerState(){return this.playing?1:2}destroy(){this.destroyed=true;this.playing=false}}};window.onYouTubeIframeAPIReady?.();`;
const STILL = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#357"/></svg>';

const port = await freePort(), base = `http://localhost:${port}/`;
const server = spawn(process.execPath, ['scripts/serve.mjs'], { cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true });
const profile = await mkdtemp(path.join(os.tmpdir(), 'cup-check-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run',
  '--no-default-browser-check', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true });
const shots = process.env.CUP_SHOTS, axe = process.env.AXE_PATH ? await readFile(process.env.AXE_PATH, 'utf8') : null;
if (shots) await mkdir(shots, { recursive: true });
let failed = 0;

try {
  const [[, endpoint]] = await Promise.all([printed(chrome, /DevTools listening on (ws:\S+)/), printed(server, new RegExp(`localhost:${port}`))]);
  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const waiting = new Map(), pages = new Map();
  let serial = 0;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data), task = waiting.get(m.id);
    if (task) { waiting.delete(m.id); if (m.error) task.reject(new Error(m.error.message)); else task.resolve(m.result); } else pages.get(m.sessionId)?.(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++serial;
    waiting.set(id, { resolve, reject });
    setTimeout(() => { if (waiting.delete(id)) reject(new Error(`No answer: ${method}`)); }, 60000).unref();
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

  /** A tab in a clean profile. */
  async function open(address, { width = 390, height = 844, calm = true } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId), errors = [];
    pages.set(sessionId, ({ method, params: p }) => {
      if (method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(p.type)) errors.push(p.args.map((a) => a.description ?? a.value).join(' '));
      if (method === 'Log.entryAdded' && p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url ?? ''}`);
      if (method === 'Fetch.requestPaused') {
        const script = p.request.url.includes('youtube.com');
        cdp('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
          responseHeaders: [{ name: 'content-type', value: script ? 'text/javascript' : 'image/svg+xml' }, { name: 'access-control-allow-origin', value: '*' }],
          body: Buffer.from(script ? YOUTUBE : STILL).toString('base64') }).catch(() => {});
      }
    });
    for (const domain of ['Page', 'Runtime', 'Log']) await cdp(`${domain}.enable`);
    await cdp('Fetch.enable', { patterns: ['https://i.ytimg.com/*', 'https://*.wikimedia.org/*', 'https://www.youtube.com/*'].map((urlPattern) => ({ urlPattern })) });
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (calm) await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 900 });
    await size(width, height);
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__songs=[];document.addEventListener('bias:songs',e=>__songs.push(e.detail.ids));
      window.$=(s)=>document.querySelector(s);window.$$=(s)=>[...document.querySelectorAll(s)];window.__shown=(n)=>!!n&&n.getClientRects().length>0;` });
    const ev = async (expression) => {
      const { result: value, exceptionDetails } = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  in ${expression}`);
      return value.value;
    };
    const until = async (expression, what = expression) => {
      for (const end = Date.now() + 25000; Date.now() < end; await sleep(40)) if (await ev(expression).catch(() => false)) return;
      throw new Error(`Did not happen: ${what}`);
    };
    const press = async (key, { repeat = false } = {}) => {
      const [code, text] = { Tab: [9], Enter: [13, '\r'], ArrowLeft: [37], ArrowRight: [39], Space: [32, ' '] }[key];
      const event = { key: key === 'Space' ? ' ' : key, code: key, windowsVirtualKeyCode: code };
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...(text ? { text } : {}), autoRepeat: repeat });
      if (!repeat) await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    };
    const page = {
      cdp, ev, until, press, size, errors,
      go: async (to) => { await cdp('Page.navigate', { url: 'about:blank' }); await until('location.href==="about:blank"'); await cdp('Page.navigate', { url: base + to }); },
      ready: () => until(`__shown($('.cup-pair .cup-sleeve strong'))||__shown($('.cup-result h2'))`, 'the cup is on screen'),
      played: () => ev(`$$('.cup-stage .cup-rail .done').length`),
      pair: () => ev(`$$('.cup-pair .cup-sleeve strong').map(n=>n.textContent)`),
      tap: (selector, i = 0) => ev(`$$(${JSON.stringify(selector)})[${i}].click()`),
      saved: (side) => ev(`JSON.parse(localStorage.getItem(${JSON.stringify(`${side}.cup`)}))?.cups??[]`),
      shot: async (name) => { if (shots) await writeFile(path.join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); },
      close: () => send('Target.disposeBrowserContext', { browserContextId }),
      /** Choose a side and wait until the next match, or the result, takes a tap. */
      async choose(side) {
        const n = (await page.saved(page.store))[0].picks.length;
        await until(`(()=>{const c=()=>JSON.parse(localStorage.getItem('${page.store}.cup')).cups[0].picks.length;if(c()===${n})$$('.cup-pair .cup-sleeve')[${side}].click();return c()===${n + 1}})()`, `choice ${n + 1} counts`);
        await until(`!$('.won')||__shown($('.cup-result'))`, 'the next match');
      },
      async finish(side = () => 0) { while (!(await ev(`__shown($('.cup-result'))`))) await page.choose(side((await page.saved(page.store))[0].picks.length)); },
    };
    if (address !== undefined) await page.go(address);
    return page;
  }
  const STORE = { kpop: 'kpop', pop: 'encore', anime: 'anime', bollywood: 'bolly' };
  const cupOn = async (side, options, hash = '#cup') => { const page = await open(`${side}/${hash}`, options); page.store = STORE[side]; await page.ready(); return page; };
  const noOverflow = async (page, where) => assert.deepEqual(await page.ev(`(()=>{const w=document.documentElement.clientWidth;return [document.documentElement.scrollWidth>w,...$$('.cup *').filter(n=>!n.closest('.sr-only,.cup-pic,.cup-record,.lost,.won')&&n.getClientRects().length&&!n.matches('.cup-record')&&(n.getBoundingClientRect().right>w+1||n.getBoundingClientRect().left<-1)).map(n=>n.className||n.tagName)]})()`), [false], `${where}: nothing sticks out`);
  const noCutText = async (page, where) => {
    assert.deepEqual(await page.ev(`$$('.cup .cup-sleeve,.cup .cup-mini').filter(n=>n.getClientRects().length&&[...n.querySelectorAll('.cup-pic,.cup-text')].some(t=>t.getBoundingClientRect().bottom>n.getBoundingClientRect().bottom+1)).map(n=>n.textContent)`), [], `${where}: every text is inside its sleeve`);
    assert.deepEqual(await page.ev(`$$('.cup button:not(.cup-sleeve),.cup-text,.cup-text *,.cup h2,.cup h3,.cup p').filter(n=>n.getClientRects().length&&!n.closest('.sr-only')&&n.scrollWidth>n.clientWidth+1&&getComputedStyle(n).display!=='inline'&&getComputedStyle(n).clipPath==='none').map(n=>n.className+': '+n.textContent.slice(0,40))`), [], `${where}: no cut text`);
  };
  const clean = (page, where) => assert.deepEqual(page.errors, [], `${where}: no errors in the console`);
  async function scan(page, where) {
    if (!axe) return;
    await page.ev(`${axe};0`);
    const bad = await page.ev(`axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id+' '+v.nodes.map(n=>n.target.join(' ')).slice(0,3)))`);
    assert.deepEqual(bad, [], `${where}: axe finds nothing serious`);
  }

  const checks = {
    async 'two taps from the home page, 15 choices with the keyboard only, link, friend, comparison'() {
      const page = await open('');
      page.store = 'kpop';
      await page.until(`__shown($('a[href*="kpop"]'))`);
      await page.ev(`$('#start,.continue').click()`);
      await page.until(`location.pathname==='/kpop/'&&__shown($('[role=tab]:last-child'))`, 'one tap opens the genre');
      await page.until(`$$('[role=tab]').some(t=>t.getAttribute('aria-selected')==='true')`);
      // From here on only keys.
      await page.ev(`$('[role=tab][aria-selected=true]').focus()`);
      for (let i = 0; i < 6 && !(await page.ev(`document.activeElement.textContent==='Bias Cup'`)); i++) await page.press('ArrowRight');
      await page.press('Enter');
      await page.ready();
      assert.equal(await page.ev(`$('.cup-round').textContent`), 'Round of 16');
      for (let i = 0; i < 9 && !(await page.ev(`document.activeElement.matches('.cup-sleeve')`)); i++) await page.press('Tab');
      assert.ok(await page.ev(`document.activeElement.matches('.cup-sleeve:focus-visible')&&getComputedStyle(document.activeElement).outlineStyle!=='none'`), 'the focus is on a sleeve and can be seen');
      const blank = decodeCup((await page.saved('kpop'))[0].cup).cup;
      const first = [];
      let cup = blank;
      for (let i = 0; i < 15; i++) {
        const side = [0, 1, 1, 0, 1][i % 5];
        if (i < 8) first.push(await page.pair());
        await sleep(20);
        await page.press(side ? 'ArrowRight' : 'ArrowLeft');
        await page.until(`(()=>{const n=JSON.parse(localStorage.getItem('kpop.cup')).cups[0].picks.length;return n===${i}&&!$('.won')})()`);
        await sleep(260); // the guard against a double tap
        await page.press('Enter');
        await page.press('Enter', { repeat: true });
        await page.until(`JSON.parse(localStorage.getItem('kpop.cup')).cups[0].picks.length===${i + 1}`, `choice ${i + 1} by keyboard`);
        cup = choose(cup, side);
        if (i < 14) { await page.until(`!$('.won')`); assert.ok(await page.ev(`document.activeElement.matches('.cup-sleeve')`), 'the focus stays on the sleeves'); }
      }
      await page.until(`__shown($('.cup-result'))`);
      const mine = encodeCup('song', cup);
      assert.ok(isDone(cup));
      assert.equal(await page.ev('location.hash'), `#cup=${mine}`, 'the address is the link');
      const link = await page.ev(`$('.cup-link').value`);
      assert.ok(link.endsWith(`/kpop/#cup=${mine}`) && !link.includes('localhost'), link);
      assert.ok(await page.ev(`document.activeElement.matches('.cup-result h2')`), 'the focus goes to the champion');
      assert.ok(await page.ev(`[$('.cup-link'),$('.cup-actions .pull')].every(n=>{const r=n.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})`), 'result and link are on the first screen of a phone');
      assert.equal((await page.ev('__songs')).length, 1);
      assert.equal(new Set((await page.ev('__songs'))[0]).size, 16);
      const champion = await page.ev(`$('.cup-result h2 span').textContent`);
      const owned = await page.ev(`localStorage.getItem('kpop.collection.v1')`);
      assert.ok(owned.includes((await page.ev('__songs'))[0][0]), 'the champion is in the collection');
      await scan(page, 'result');
      await noOverflow(page, 'result 390'); await noCutText(page, 'result 390');
      await page.shot('result-390');
      clean(page, 'keyboard cup');

      const friend = await cupOn('kpop', {}, `#cup=${mine}`);
      assert.match(await friend.ev(`$('.cup-note').textContent`), /A friend sent you this cup/);
      assert.ok(!(await friend.ev(`$('.cup-note').textContent`)).includes(champion), 'the friend is not told who won');
      const theirs = [];
      let own = blank;
      const plan = (i) => (i % 3 === 0 ? 1 : 0);
      for (let i = 0; i < 15; i++) { if (i < 8) theirs.push(await friend.pair()); await friend.choose(plan(i)); own = choose(own, plan(i)); }
      assert.deepEqual(theirs, first, 'the same eight pairs in the same order');
      // Counted by hand: mine 0 1 1 0 1 0 1 1, the friend's 1 0 0 1 0 0 1 0. Equal at the sixth and the seventh.
      assert.equal(await friend.ev(`$('.cup-score b').textContent`), '2 of 8');
      const champions = await friend.ev(`$$('.cup-two li strong').map(n=>n.textContent)`);
      assert.equal(champions[1], champion);
      assert.equal(champions[0], await friend.ev(`$('.cup-result h2 span').textContent`));
      assert.notEqual(result(own).champion, undefined);
      await scan(friend, 'comparison');
      for (const [w, h] of [[320, 640], [768, 1024], [1440, 900]]) { await friend.size(w, h); await noOverflow(friend, `comparison ${w}`); await noCutText(friend, `comparison ${w}`); await friend.shot(`comparison-${w}`); }
      clean(friend, 'friend');
      // The same link again: compared at once, nothing to play twice.
      await friend.go(`kpop/#cup=${mine}`); await friend.ready();
      assert.equal(await friend.ev(`$('.cup-score b').textContent`), '2 of 8');
      const peek = await cupOn('kpop', {}, `#cup=${mine}`);
      await peek.tap('.cup-note button');
      assert.equal(await peek.ev(`$('.cup-result h2 span').textContent`), champion);
      assert.equal(await peek.ev(`localStorage.getItem('kpop.collection.v1')`), null, 'looking at a result wins nothing');
      assert.deepEqual(await peek.ev('__songs'), []);
      await peek.tap('.cup-actions .pull');
      assert.deepEqual(await peek.pair(), first[0], 'and it can still be played');
    },

    async 'a cup survives reload, mode switch, another cup and another tab; undo goes back'() {
      const page = await cupOn('pop', { width: 1440, height: 900 });
      const start = await page.pair();
      for (const side of [1, 0, 1]) await page.choose(side);
      const at = await page.pair();
      await page.go('pop/#cup'); await page.ready();
      assert.deepEqual([await page.pair(), await page.played()], [at, 3], 'after a reload');
      await page.ev(`location.hash='#top100'`);
      await page.until(`!__shown($('.cup-pair'))`);
      await page.ev(`location.hash='#cup'`); await page.ready();
      assert.deepEqual([await page.pair(), await page.played()], [at, 3], 'after another mode');
      await page.tap('.cup-chips .chip-btn', 0);
      await page.until(`$('.cup-round').textContent==='Quarter-final'`);
      assert.match(await page.ev(`$('.cup-note').textContent`), /still open, at match 4 of 15/);
      await page.tap('.cup-note button');
      assert.deepEqual([await page.pair(), await page.played()], [at, 3], 'the interrupted cup comes back');
      for (let i = 0; i < 3; i++) await page.tap('.cup-undo');
      assert.deepEqual([await page.pair(), await page.played()], [start, 0], 'three times undo');
      await page.tap('.cup-undo');
      assert.equal(await page.played(), 0);
      await sleep(300);
      await page.finish((i) => i % 2);
      await page.ev(`$$('.cup-after button')[1].click()`);
      assert.equal(await page.ev(`$('.cup-round').textContent`), 'Final', 'the final can be taken back');
      assert.equal(await page.ev('location.hash'), '#cup', 'and the address gives no result away');
      clean(page, 'survival');
    },

    async 'the wheel for "Can\'t choose": lands, stops early, gives way to a tap, chooses nothing off screen'() {
      const page = await cupOn('kpop', { width: 1440, height: 900, calm: false });
      const picks = async () => (await page.saved('kpop'))[0].picks;
      await sleep(400);
      await page.tap('.cup-hub');
      await page.until(`$('.rolling')&&$('.lit')`);
      assert.equal(await page.ev(`$('.cup-hub').textContent`), 'Stop');
      await page.shot('wheel-1440');
      await page.until(`$('.won')`, 'the wheel lands');
      assert.match(await page.ev(`$('.cup-ask').textContent`), /^The wheel says /);
      const side = Number((await picks())[0]);
      assert.ok(await page.ev(`$$('.cup-side')[${side}].classList.contains('won')`));
      const angle = await page.ev(`(parseFloat($('.cup-platter').style.transform.slice(7))%360+360)%360`);
      // The pointer is at the top. A is the left half, so it is under the pointer when the record has turned by 0 to 180 degrees.
      assert.equal(side, angle < 180 ? 0 : 1, `the record shows what was chosen (${angle})`);
      await page.until(`!$('.won')&&!$('.lit')`); await sleep(400);
      const before = Date.now();
      await page.tap('.cup-hub'); await page.until(`$('.rolling')`); await sleep(150); await page.tap('.cup-hub');
      await page.until(`$('.won')`); assert.ok(Date.now() - before < 2600, 'a second press stops it early');
      await page.until(`!$('.won')`); await sleep(400);
      await page.tap('.cup-hub'); await page.until(`$('.rolling')`);
      await page.tap('.cup-pair .cup-sleeve', 1);
      assert.equal((await picks())[2], '1', 'a tap on a sleeve is stronger than the wheel');
      assert.equal(await page.ev(`$('.rolling')`), null);
      await page.until(`!$('.won')`); await sleep(400);
      await page.tap('.cup-hub'); await page.until(`$('.rolling')`);
      await page.ev(`location.hash='#top100'`);
      await page.until(`!__shown($('.cup-pair'))`); await sleep(3400);
      assert.equal((await picks()).length, 3, 'nothing is chosen behind the visitor\'s back');
      clean(page, 'wheel');
    },

    async 'one player for a match, large enough and in view, gone after the match'() {
      for (const [w, h] of [[390, 844], [844, 390], [1440, 900], [320, 640], [768, 1024]]) {
        const page = await cupOn('anime', { width: w, height: h });
        await page.ev(`scrollTo(0,0)`);
        await noOverflow(page, `match ${w}`); await noCutText(page, `match ${w}`);
        await page.shot(`match-${w}`);
        assert.equal(await page.ev(`window.__players?.length??0`), 0, 'no player before a tap');
        await page.tap('.cup-play', 0);
        await page.until(`__players[0]?.playing`); await sleep(200);
        const seen = await page.ev(`(()=>{const r=$('.cup .player').getBoundingClientRect(),top=$('.top').getBoundingClientRect().bottom;
          const points=[.1,.3,.5,.7,.9].flatMap(x=>[.1,.3,.5,.7,.9].map(y=>[r.left+r.width*x,r.top+r.height*y])).filter(([x,y])=>y>top&&y<innerHeight&&x>0&&x<innerWidth);
          return {w:r.width,h:r.height,free:points.filter(([x,y])=>document.elementFromPoint(x,y)?.closest('.player')).length/25}})()`);
        assert.ok(seen.w >= 200 && seen.h >= 200 && seen.free > 0.5, `${w}x${h}: ${JSON.stringify(seen)}`);
        await noOverflow(page, `playing ${w}`);
        await page.shot(`playing-${w}`);
        await page.tap('.cup-play', 1);
        await page.until(`__players.length===1||__players.filter(p=>!p.destroyed).length===1`);
        assert.equal(await page.ev(`$$('.cup .player').length`), 1);
        await page.ev(`location.hash='#top100'`); await sleep(150);
        assert.equal(await page.ev(`__players.filter(p=>p.playing&&p.host.closest('.cup')).length`), 0, 'silent in another mode');
        await page.ev(`location.hash='#cup'`); await page.ready();
        await page.choose(0);
        assert.deepEqual(await page.ev(`[__players.every(p=>p.destroyed),$$('.cup .player').length]`), [true, 0], 'released after the match');
        clean(page, `player ${w}`);
        await page.close();
      }
    },

    async 'damaged, foreign and oversized links give a sentence and a cup to play'() {
      const page = await cupOn('kpop');
      const links = ['1.s.abc', 'x'.repeat(20000), '%3Cimg%20src=x%20onerror=window.__bad=1%3E', '<img src=x onerror=window.__bad=1>', '7.s.AAAAA', encodeCup('song', createCup(Array.from({ length: 8 }, (_, i) => `AAAA${i}`)))];
      const was = await page.pair();
      for (const link of links) {
        await page.ev(`location.hash='#cup='+${JSON.stringify(link)}`);
        await page.until(`$('.cup-note').textContent.length>20`, `a sentence for ${link.slice(0, 30)}`);
        const text = await page.ev(`$('.cup-note').textContent`);
        assert.match(text, /^[A-Z].*\.$/);
        assert.deepEqual(await page.ev(`[$('.cup-note img,.cup-note script'),window.__bad??null,location.hash]`), [null, null, '#cup']);
        assert.deepEqual(await page.pair(), was, 'the cup that was open is still there');
        await page.go('kpop/#cup'); await page.ready();
      }
      await page.go(`kpop/#cup=${links[0]}`); await page.ready();
      assert.match(await page.ev(`$('.cup-note').textContent`), /cut off/, 'also when the page starts with it');
      clean(page, 'links');
      // One entrant left the deck since the link was made.
      const known = decodeCup((await page.saved('kpop'))[0].cup).cup.entrants;
      const cup = createCup(['AAAAA', ...known.slice(1, 8)], [1, 0, 0, 0, 0, 0, 0]);
      const late = await cupOn('kpop', {}, `#cup=${encodeCup('song', cup)}`);
      assert.equal((await late.pair())[0], 'No longer in the deck');
      await sleep(300);
      await late.tap('.cup-pair .cup-sleeve', 0);
      assert.equal((await late.saved('kpop'))[0].picks, '', 'what is gone cannot win while the other one is there');
      assert.equal(await late.ev(`$('.cup-hub').getAttribute('aria-disabled')`), 'true');
      await late.finish((i) => (i === 0 ? 1 : 0));
      assert.equal(await late.ev(`$('.cup-score b').textContent`), '3 of 3');
      assert.equal((await late.ev('__songs'))[0].length, 7);
      clean(late, 'gone');
    },

    async 'the result can be saved as a picture and copied as a link'() {
      const page = await cupOn('pop', { width: 1440, height: 900 });
      await page.finish((i) => i % 2);
      await page.ev(`(()=>{const make=URL.createObjectURL;URL.createObjectURL=(b)=>{window.__picture=b;return make.call(URL,b)};HTMLAnchorElement.prototype.click=function(){window.__saved=this.download};
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t)=>{window.__copied=t}}});Object.defineProperty(navigator,'share',{value:undefined})})()`);
      await page.ev(`$$('.cup-actions button').find(b=>/Save picture/.test(b.textContent)).click()`);
      await page.until(`$('.cup-said').textContent==='Picture saved.'`, 'the picture is saved');
      assert.deepEqual(await page.ev(`createImageBitmap(__picture).then(i=>[i.width,i.height,__picture.type,__saved])`), [1080, 1350, 'image/png', 'bias-cup-pop.png']);
      // The still is drawn whole: its colour stands in all four corners of the picture on the sleeve.
      assert.deepEqual(await page.ev(`createImageBitmap(__picture).then(i=>{const c=new OffscreenCanvas(1080,1350).getContext('2d');c.drawImage(i,0,0);return [[125,200],[755,200],[125,555],[755,555]].map(([x,y])=>[...c.getImageData(x,y,1,1).data].slice(0,3).join())})`), Array(4).fill('51,85,119'));
      await page.tap('.cup-actions .pull');
      await page.until(`window.__copied`);
      assert.equal(await page.ev(`__copied`), await page.ev(`$('.cup-link').value`));
      clean(page, 'picture');
    },

    async 'less motion means no motion'() {
      const page = await cupOn('kpop', { width: 1440, height: 900 });
      await sleep(300);
      const moving = () => page.ev(`document.getAnimations().filter(a=>a.effect.target?.closest('.cup')&&!(a instanceof CSSTransition)&&a.effect.getComputedTiming().duration>1).length`);
      assert.equal(await moving(), 0);
      await page.tap('.cup-hub');
      await page.until(`$('.won')`);
      assert.equal(await moving(), 0, 'the wheel gives its answer without turning');
      await page.until(`!$('.won')`); await scan(page, 'match');
      await page.finish();
      assert.equal(await moving(), 0);
      assert.equal(await page.ev(`$('#fx')?.childElementCount??0`), 0, 'no confetti');
      clean(page, 'less motion');
    },
  };
  for (const side of Object.keys(STORE)) {
    checks[`${side}: a cup of songs and a cup of ${side === 'anime' ? 'titles' : 'artists'} run to the end`] = async () => {
      const page = await cupOn(side, { width: 390, height: 844 });
      await page.finish((i) => i % 2);
      await scan(page, `${side} result`);
      await page.tap('.cup-after button', 0);
      await page.until(`__shown($('.cup-pair'))`);
      await page.tap('.cup-chips .chip-btn', 3 + 1);
      await page.until(`!/song/i.test($$('.cup-chips .chip-btn[aria-pressed=true]')[1].textContent)`);
      await page.tap('.cup-chips .chip-btn', 2);
      await page.until(`$('.cup-round').textContent==='Round of 32'`);
      if (side !== 'anime') {
        await page.until(`$('.cup-pair .photo')`, 'photos');
        await page.until(`$('.cup-under .credit a')`, 'a credit under a photo');
      }
      await noOverflow(page, `${side} artists`); await noCutText(page, `${side} artists`);
      await page.ev(`$('.cup-tree').open=true`); await page.until(`$$('.cup-tree li').length===63`, 'the bracket');
      await scan(page, `${side} match`);
      await page.size(320, 640); await noOverflow(page, `${side} bracket 320`); await noCutText(page, `${side} artists 320`);
      await page.shot(`${side}-artists`);
      await page.finish((i) => i % 3 % 2);
      await noOverflow(page, `${side} artist result 320`);
      assert.equal((await page.ev('__songs')).length, 1, 'only a cup of songs tells its songs');
      await page.shot(`${side}-artist-result`);
      clean(page, side);
      await page.close();
    };
  }

  const only = process.argv[2], queue = Object.entries(checks).filter(([name]) => !only || name.includes(only));
  const worker = async () => {
    for (let next; (next = queue.shift());) {
      const [name, run] = next, began = Date.now();
      try { await run(); console.log(`ok   ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`); }
      catch (error) { failed++; console.log(`FAIL ${name}\n     ${error.stack.split('\n').slice(0, 24).join('\n     ')}`); }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  if (!axe) console.log('(no accessibility scan: AXE_PATH is not set)');
  await send('Browser.close').catch(() => {});
} finally {
  chrome.kill(); server.kill();
  await sleep(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
console.log(failed ? `${failed} failed` : 'All cup checks passed');
process.exit(failed ? 1 : 0);
