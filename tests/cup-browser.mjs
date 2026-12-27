// The Bias Cup in a real Chrome: npm run test:cup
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
import { codeOf, decodeCup, encodeCup } from '../pop/src/cup/link.js';
import { choose, createCup, isDone, result } from '../pop/src/cup/rules.js';
import { DECKS, collectible } from '../pop/src/deck.js';
import { findChrome } from './browser/harness.mjs';
import { atMost } from './slack.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const printed = (child, pattern) => new Promise((resolve, reject) => {
  let out = '';
  const timer = setTimeout(() => reject(new Error(`No start: ${out.slice(-500)}`)), 30000);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { out += data; const m = out.match(pattern); if (m) { clearTimeout(timer); resolve(m); } });
});

// window.__block: the browser refuses the next start, as it does when it blocks autoplay.
const YOUTUBE = `window.__players=[];window.YT={Player:class{constructor(mount,o){Object.assign(this,{o,id:o.videoId,host:mount.parentElement,playing:false});__players.push(this);queueMicrotask(()=>o.events.onReady({target:this}))}
state(data){this.playing=data===1;this.o.events.onStateChange({target:this,data})}playVideo(){const r=this.host.getBoundingClientRect();this.at={w:r.width,h:r.height};this.asked=(this.asked??0)+1;setTimeout(()=>{if(this.destroyed)return;if(window.__block){window.__block=false;this.o.events.onAutoplayBlocked({target:this})}else this.state(1)},20)}pauseVideo(){this.state(2)}
loadVideoById(v){this.id=v.videoId??v;this.playVideo()}cueVideoById(v){this.id=v.videoId??v}stopVideo(){}mute(){}unMute(){}setVolume(){}getPlayerState(){return this.playing?1:2}destroy(){this.destroyed=true;this.playing=false}}};window.onYouTubeIframeAPIReady?.();`;
const STILL = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#357"/></svg>';

const port = await freePort(), base = `http://localhost:${port}/`;
const server = spawn(process.execPath, ['scripts/serve.mjs'], { cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true });
const profile = await mkdtemp(path.join(os.tmpdir(), 'cup-check-'));
const chrome = spawn(await findChrome(), ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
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
  async function open(address, { width = 390, height = 844, calm = true, beside = null, before = '' } = {}) {
    const browserContextId = beside ?? (await send('Target.createBrowserContext')).browserContextId; // beside: the profile of another tab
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
    const measure = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 900 });
    const size = async (w, h) => { await measure(w, h); await ev('new Promise((done)=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(0))))'); }; // the page hears of it with the next picture
    await measure(width, height);
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__songs=[];document.addEventListener('bias:songs',e=>__songs.push(e.detail.ids));
      window.$=(s)=>document.querySelector(s);window.$$=(s)=>[...document.querySelectorAll(s)];window.__shown=(n)=>!!n&&n.getClientRects().length>0;window.__rolling=()=>$('#hubLabel').textContent==='Stop';
      Object.defineProperty(navigator,'share',{value:undefined});Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t)=>{window.__copied=t}}});
      window.__toasts=[];new MutationObserver((all)=>all.forEach((m)=>m.addedNodes.forEach((n)=>n.classList?.contains('toast')&&__toasts.push(n.textContent)))).observe(document,{childList:true,subtree:true});${before}` });
    const ev = async (expression) => {
      const { result: value, exceptionDetails } = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  in ${expression}`);
      return value.value;
    };
    const until = async (expression, what = expression) => {
      for (const end = Date.now() + atMost(25000); Date.now() < end; await sleep(40)) if (await ev(expression).catch(() => false)) return;
      throw new Error(`Did not happen: ${what}`);
    };
    const press = async (key, { repeat = false } = {}) => {
      const [code, text] = { Tab: [9], Escape: [27], Enter: [13, '\r'], ArrowLeft: [37], ArrowRight: [39], Space: [32, ' '] }[key];
      const event = { key: key === 'Space' ? ' ' : key, code: key, windowsVirtualKeyCode: code };
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...(text ? { text } : {}), autoRepeat: repeat });
      if (!repeat) await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    };
    const page = {
      cdp, ev, until, press, size, errors, profile: browserContextId,
      go: async (to) => { await cdp('Page.navigate', { url: 'about:blank' }); await until('location.href==="about:blank"'); await cdp('Page.navigate', { url: base + to }); },
      ready: () => until(`__shown($('.cup-pair .cup-sleeve strong'))||__shown($('.cup-result h2'))||__shown($('.cup-opening h2'))`, 'the cup is on screen'),
      played: () => ev(`$$('.cup-stage .cup-rail .done').length`),
      pair: () => ev(`$$('.cup-pair .cup-sleeve strong').map(n=>n.textContent)`),
      tap: (selector, i = 0) => ev(`$$(${JSON.stringify(selector)})[${i}].click()`),
      saved: (side) => ev(`JSON.parse(localStorage.getItem(${JSON.stringify(`${side}.cup`)}))?.cups??[]`),
      shot: async (name) => { if (shots) await writeFile(path.join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); },
      /** Look at this tab. Chrome tells a tab in the background about storage late, on a busy computer by many seconds. */
      front: () => cdp('Page.bringToFront'),
      close: () => send('Target.disposeBrowserContext', { browserContextId }),
      /** Choose a side and wait until the next match, or the result, takes a tap. */
      async choose(side) {
        const n = (await page.saved(page.store))[0].picks.length;
        await until(`(()=>{const c=()=>JSON.parse(localStorage.getItem('${page.store}.cup')).cups[0].picks.length;if(c()===${n})$$('.cup-pair .cup-sleeve')[${side}].click();return c()===${n + 1}})()`, `choice ${n + 1} counts`);
        await until(`!$('.won')||__shown($('.cup-result'))`, 'the next match');
      },
      /**
       * The answer of the dial, read in the page at the moment it is there: it stands for a second, and on a busy computer
       * a question from here can take longer than that. -> { side, said, at: what the pointer is on, picks }
       */
      async answer(what) {
        const read = await ev(`new Promise((done)=>{const from=Date.now(),look=()=>{const side=$$('.cup-side').findIndex(n=>n.classList.contains('won'));
          if(side>=0)done({side,said:$('.cup [role=status]').textContent,at:$('#tuner').getAttribute('aria-valuetext'),picks:JSON.parse(localStorage.getItem('${page.store}.cup')).cups[0].picks});
          else if(Date.now()-from>${atMost(25000)})done(null);else requestAnimationFrame(look)};look()})`);
        assert.ok(read, `Did not happen: ${what}`);
        return read;
      },
      /** Behind "Cups": another cup, of songs (0) or of artists (1). */
      async draw(size, kind = 0) {
        await page.tap('.cup-more');
        await page.until(`$('.cup-sheet').open`);
        await page.ev(`$$('.cup-sheet .choice-btn')[${kind}].click();$$('.cup-sheet .choice-btn').find(b=>b.textContent==='${size}').click();$('.cup-start').click()`);
        assert.equal(await page.played(), 0);
        assert.equal((await page.saved(page.store))[0].cup.split('.')[2].length >= size * 5, true, `a cup of ${size}`);
      },
      /** What "Send to a friend" puts on the clipboard, after #cup= */
      async link() {
        await page.ev(`window.__copied=null;$('.cup-actions .pull').click()`);
        await page.until(`window.__copied`, 'the link is copied');
        return (await page.ev('__copied')).split('#cup=')[1];
      },
      async finish(side = () => 0) { while (!(await ev(`__shown($('.cup-result'))`))) await page.choose(side((await page.saved(page.store))[0].picks.length)); },
    };
    if (address !== undefined) await page.go(address);
    return page;
  }
  const STORE = { kpop: 'kpop', pop: 'encore', anime: 'anime', bollywood: 'bolly' };
  const cupOn = async (side, options, hash = '#cup') => { const page = await open(`${side}/${hash}`, options); page.store = STORE[side]; await page.ready(); return page; };
  /** A cup of sixteen songs whose titles are these two in turn, whatever the data has today. */
  const titled = async (side, titles, options) => {
    const ids = collectible(JSON.parse(await readFile(path.join(root, side, 'data/data.json'), 'utf8')), DECKS[side].pool).songs.slice(0, 16).map((song) => song.id);
    const before = `{const ids=${JSON.stringify(ids)},titles=${JSON.stringify(titles)},real=window.fetch;window.fetch=async(u,...r)=>{const answer=await real(u,...r);if(!/data\\/data\\.json/.test(String(u?.url??u)))return answer;
      const data=await answer.json();for(const s of data.songs){const i=ids.indexOf(s.id);if(i>=0)s.t=titles[i%2]}return new Response(JSON.stringify(data))}}`;
    return cupOn(side, { ...options, before }, `#cup=${encodeCup('song', createCup(ids.map(codeOf)))}`);
  };
  const noOverflow = async (page, where) => assert.deepEqual(await page.ev(`(()=>{const w=document.documentElement.clientWidth;return [document.documentElement.scrollWidth>w,...$$('.cup *').filter(n=>!n.closest('.sr-only,.cup-pic,.lost,.won,.player')&&n.getClientRects().length&&(n.getBoundingClientRect().right>w+1||n.getBoundingClientRect().left<-1)).map(n=>n.className||n.tagName)]})()`), [false], `${where}: nothing sticks out`);
  const noCutText = async (page, where) => {
    // A thumb needs 44 pixels each way.
    assert.deepEqual(await page.ev(`$$('.cup button,.cup input').filter(n=>__shown(n)).map(n=>[n.className+' '+n.textContent.slice(0,30),n.offsetWidth,n.offsetHeight]).filter(([,w,h])=>w<44||h<44).map(String)`), [], `${where}: every control has room for a thumb`);
    // Titles, buttons and sentences are whole. Only who made a song may end with dots, and only under a video, where one line has to do.
    assert.deepEqual(await page.ev(`$$('.cup button,.cup h2,.cup h3,.cup p,.cup small,.cup strong,.cup b,.cup-large').filter(n=>n.getClientRects().length&&!n.closest('.sr-only,.poster')&&!(n.matches('small')&&n.closest('.has-video'))&&getComputedStyle(n).display!=='inline'&&(n.scrollWidth>n.clientWidth+1||n.matches('small')&&n.scrollHeight>n.clientHeight+2)).map(n=>(n.className||n.tagName)+': '+n.textContent.slice(0,60))`), [], `${where}: no cut text`);
    assert.deepEqual(await page.ev(`$$('.cup-pair .cup-sleeve').filter(n=>n.getClientRects().length).filter(n=>[...n.querySelectorAll('strong span')].some(t=>[...t.getClientRects()].some(r=>r.bottom>n.getBoundingClientRect().bottom+3))).map(n=>n.textContent)`), [], `${where}: a title is there to its last word`);
    assert.deepEqual(await page.ev(`$$('.cup .poster span').filter(n=>n.getClientRects().length).filter(n=>{const r=document.createRange();r.selectNodeContents(n);return r.getBoundingClientRect().right>n.closest('.cup-pic').getBoundingClientRect().right+1}).map(n=>n.textContent)`), [], `${where}: a poster is inside its box`);
    // A title and "Play" stand side by side.
    assert.deepEqual(await page.ev(`$$('.cup-pair .cup-side').filter(n=>n.getClientRects().length).filter(n=>{const p=n.querySelector('.cup-play').getBoundingClientRect();return p.width&&[...n.querySelectorAll(n.closest('.has-video')?'strong span':'strong span,small')].some(t=>{const r=document.createRange();r.selectNodeContents(t);return [...r.getClientRects()].some(b=>b.width&&b.right>p.left+1&&b.left<p.right-1&&b.bottom>p.top+12&&b.top<p.bottom-12)})}).map(n=>n.textContent)`), [], `${where}: no title runs into "Play"`);
  };
  /** Both choices are completely on screen, above the dial, and each takes a tap. */
  const bothInView = async (page, where) => assert.deepEqual(await page.ev(`(()=>{const box=$('.cup').getBoundingClientRect(),bad=[];
    if($('.cup').scrollHeight>$('.cup').clientHeight+1)bad.push('scrolls '+$('.cup').scrollHeight+' > '+$('.cup').clientHeight);
    $$('.cup-pair :is(.cup-picture,.cup-sleeve,.cup-play)').filter(n=>n.getClientRects().length).forEach(n=>{const r=n.getBoundingClientRect();
      if(r.top<box.top-1||r.bottom>box.bottom+1||r.right>box.right+1)bad.push(n.className+' is out: '+[r.top,r.bottom,box.bottom].map(Math.round));
      if(!document.elementFromPoint(r.left+Math.min(20,r.width/2),r.top+r.height/2)?.closest('button')?.isSameNode(n))bad.push(n.className+' takes no tap')});
    if($$('.cup-pair .cup-sleeve').filter(n=>n.getClientRects().length).length!==2)bad.push('not two');return bad})()`), [], `${where}: both choices can be seen and tapped`);
  const clean = (page, where) => assert.deepEqual(page.errors, [], `${where}: no errors in the console`);
  async function scan(page, where) {
    if (!axe) return;
    await page.ev(`${axe};0`);
    const bad = await page.ev(`axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id+' '+v.nodes.map(n=>n.target.join(' ')).slice(0,3)))`);
    assert.deepEqual(bad, [], `${where}: axe finds nothing serious`);
  }

  const SIZES = [[390, 844], [320, 640], [390, 664], [768, 1024], [1024, 768], [1440, 900], [844, 390]];
  const slim = (n) => `{const real=window.fetch;window.fetch=async(u,...r)=>{const answer=await real(u,...r);if(!/data\\/data\\.json/.test(String(u?.url??u)))return answer;const d=await answer.json();d.songs=d.songs.filter(s=>s.o<=${n}||s.o>100);const ids=new Set(d.songs.map(s=>s.id));d.artists=d.artists.map(a=>({...a,songs:a.songs.filter(id=>ids.has(id))}));return new Response(JSON.stringify(d))}}`;

  // Autoplay is blocked: the windows, how the button must stand, and what a tap on it does.
  const PHONES = [...SIZES, [360, 640], [375, 667], [667, 375], [568, 320]];
  const blocked = async (page, button, where) => {
    await page.ev(`window.__block=true;${button}.click()`);
    await page.until(`$('.cup .tap-to-play')`, `${where}: the button is there`);
    await stands(page, where);
  };
  const stands = async (page, where) => {
    // On the smallest phone on its side the words of a match stand under the video, and the page scrolls: most of the video is still there then.
    if (await page.ev(`!!$('.cup-stage.has-video.under')&&__shown($('.cup-stage'))`)) {
      assert.ok(await page.ev(`(()=>{$('.cup .tap-to-play').scrollIntoView({block:'end'});const p=$('.cup .player').getBoundingClientRect(),b=$('.cup').getBoundingClientRect();return (Math.min(p.bottom,b.bottom)-Math.max(p.top,b.top))/p.height})()`) > 0.6, `${where}: the video is in view beside its button`);
    }
    // All of it is on screen, a finger meets it on every point, and it is not at the very edge.
    assert.deepEqual(await page.ev(`(()=>{const n=$('.cup .tap-to-play'),r=n.getBoundingClientRect(),b=$('.cup').getBoundingClientRect(),p=$('.cup .player').getBoundingClientRect(),bad=[];
      if(r.top<b.top||r.bottom>b.bottom+1||r.left<8||r.right>innerWidth-8)bad.push('out: '+[r.left,r.top,r.right,r.bottom,b.bottom].map(Math.round));
      for(const x of [.05,.3,.5,.7,.95])for(const y of [.1,.5,.9])if(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y)!==n)bad.push('covered at '+[x,y]);
      if(r.left<p.right-1&&r.right>p.left+1&&r.top<p.bottom-1&&r.bottom>p.top+1)bad.push('on the video');
      return bad})()`), [], `${where}: "Tap to play" can be read and tapped`);
    await noOverflow(page, where); await noCutText(page, where);
  };
  const tapped = async (page, where) => {
    const at = await page.ev(`(()=>{const r=$('.cup .tap-to-play').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await page.until(`__players.at(-1).playing&&__players.at(-1).asked===2`, `${where}: a tap on its middle starts the video`);
    assert.equal(await page.ev(`$$('.cup .tap-to-play').length`), 0, `${where}: the button goes when the video plays`);
  };

  const checks = {
    async 'two taps from the home page, 15 choices with the keyboard only, link, friend, comparison'() {
      const page = await open('');
      page.store = 'kpop';
      await page.until(`__shown($('a[href*="kpop"]'))`);
      await page.ev(`$('a[href*="kpop"]').click()`);
      await page.until(`location.pathname==='/kpop/'&&__shown($('[role=tab]:last-child'))`, 'one tap opens the genre');
      await page.until(`$('[role=tab][aria-selected=true]:enabled')`, 'the tabs can be used: the game data is there');
      // From here on only keys.
      await page.ev(`$('[role=tab][aria-selected=true]').focus()`);
      for (let i = 0; i < 6 && !(await page.ev(`document.activeElement.textContent==='Cup'`)); i++) await page.press('ArrowRight');
      await page.press('Enter');
      await page.ready();
      assert.equal(await page.ev(`$('.cup-round').textContent`), 'Round of 16');
      assert.match(await page.ev(`$('.cup-head').innerText`), /^Round of 16\s+Match\s+1 of 8\s+Choose one\s+Cups$/, 'where we are, what to do, and the way to other cups');
      for (let i = 0; i < 9 && !(await page.ev(`document.activeElement.matches('.cup-sleeve')`)); i++) await page.press('Tab');
      assert.ok(await page.ev(`document.activeElement.matches('.cup-sleeve:focus-visible')&&getComputedStyle(document.activeElement.closest('.cup-side')).outlineStyle==='solid'`), 'the focus is on a choice and can be seen around all of it');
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
        if (i < 14) { await page.until(`!$('.won')`); assert.ok(await page.ev(`document.activeElement.matches('.cup-sleeve')`), 'the focus stays on the choices'); }
      }
      await page.until(`__shown($('.cup-result'))`);
      const mine = (await page.ev('location.hash')).slice('#cup='.length);
      assert.ok(isDone(cup));
      assert.deepEqual(decodeCup(mine).cup, cup, 'the address is the link');
      assert.equal(await page.link(), mine);
      const link = await page.ev('__copied');
      assert.ok(link.endsWith(`/kpop/#cup=${mine}`) && !link.includes('localhost'), link);
      assert.ok(await page.ev(`document.activeElement.matches('.cup-result h2')`), 'the focus goes to the champion');
      assert.ok(await page.ev(`$$('.cup-screen,.cup-large,.cup-actions button').filter(__shown).every(n=>{const r=n.getBoundingClientRect(),b=$('.cup').getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1})`), 'picture, name and buttons are on the first screen of a phone');
      assert.equal(await page.ev(`$('.cup-link').value`), link, 'the link stands there to be seen, not only behind a button');
      const linkInView = `(()=>{const n=$('.cup-link'),r=n.getBoundingClientRect(),b=$('.cup').getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===n})()`;
      assert.ok(await page.ev(linkInView), 'result and link are on the first screen of a phone');
      assert.equal((await page.ev('__songs')).length, 1);
      assert.equal(new Set((await page.ev('__songs'))[0]).size, 16);
      const champion = await page.ev(`$('.cup-result .cup-large').textContent`);
      const owned = await page.ev(`localStorage.getItem('kpop.collection.v1')`);
      assert.ok(owned.includes((await page.ev('__songs'))[0][0]), 'the champion is in the collection');
      await scan(page, 'result');
      for (const [w, h] of SIZES) { await page.size(w, h); await noOverflow(page, `result ${w}`); await noCutText(page, `result ${w}`); await page.shot(`result-${w}x${h}`); }
      clean(page, 'keyboard cup');

      const friend = await cupOn('kpop', {}, `#cup=${mine}`);
      assert.match(await friend.ev(`$('.cup-opening').innerText`), /^A friend sent you a cup\s+16\s+songs\s+Choose for yourself/);
      assert.ok(!(await friend.ev(`$('.cup-opening').textContent`)).includes(champion), 'the friend is not told who won');
      assert.equal(await friend.ev(`$('#hubLabel').textContent`), 'Start');
      await scan(friend, 'a friend sent a cup');
      await friend.tap('#hub');
      await friend.until(`__shown($('.cup-pair'))`);
      const theirs = [];
      let own = blank;
      const plan = (i) => (i % 3 === 0 ? 1 : 0);
      for (let i = 0; i < 15; i++) { if (i < 8) theirs.push(await friend.pair()); await friend.choose(plan(i)); own = choose(own, plan(i)); }
      assert.deepEqual(theirs, first, 'the same eight pairs in the same order');
      // Counted by hand: mine 0 1 1 0 1 0 1 1, the friend's 1 0 0 1 0 0 1 0. Equal at the sixth and the seventh.
      assert.equal(await friend.ev(`$('.cup-score b').textContent`), '2 of 8');
      assert.ok(await friend.ev(linkInView), 'the link is on the first screen beside a comparison too');
      const mineToo = await friend.ev(`$('.cup-result .cup-large').textContent`);
      assert.deepEqual(await friend.ev(`$$('.cup-both .cup-cards li').map(n=>[n.querySelector('.cup-whose').textContent,n.querySelector('strong').textContent])`),
        mineToo === champion ? [['Both of you', champion]] : [['You', mineToo], ['Your friend', champion]]);
      assert.notEqual(result(own).champion, undefined);
      assert.deepEqual(await friend.ev(`$$('.cup-both .cup-matches li').map(n=>[...n.querySelectorAll('.chosen em')].map(e=>e.textContent).join('+')).filter(t=>t==='Both').length`), 2, 'the list of the first round says the same');
      await scan(friend, 'comparison');
      for (const [w, h] of SIZES) { await friend.size(w, h); await noOverflow(friend, `comparison ${w}`); await noCutText(friend, `comparison ${w}`); await friend.shot(`comparison-${w}x${h}`); }
      clean(friend, 'friend');
      // The same link again: compared at once, nothing to play twice.
      await friend.go(`kpop/#cup=${mine}`); await friend.ready();
      assert.equal(await friend.ev(`$('.cup-score b').textContent`), '2 of 8');
      const peek = await cupOn('kpop', {}, `#cup=${mine}`);
      await peek.tap('.cup-opening button');
      assert.equal(await peek.ev(`$('.cup-result .cup-large').textContent`), champion);
      assert.match(await peek.ev(`$('.cup-result .cup-over').textContent`), /friend’s champion/);
      assert.equal(await peek.ev(`$$('.cup-link').length`), 0, 'a result that is not mine has no link of mine');
      assert.equal(await peek.ev(`localStorage.getItem('kpop.collection.v1')`), null, 'looking at a result wins nothing');
      assert.deepEqual(await peek.ev('__songs'), []);
      await peek.tap('.cup-actions .pull');
      assert.deepEqual(await peek.pair(), first[0], 'and it can still be played');
      clean(peek, 'only looked');
    },

    async 'a cup survives reload, mode switch, another cup and another tab; undo goes back'() {
      const page = await cupOn('pop', { width: 1440, height: 900 });
      const start = await page.pair();
      assert.equal(await page.ev(`!!$('.cup-undo')`), false, 'nothing to undo, so no Undo');
      for (const side of [1, 0, 1]) await page.choose(side);
      assert.ok(await page.ev(`__shown($('.cup-undo'))`));
      const at = await page.pair();
      await page.go('pop/#cup'); await page.ready();
      assert.deepEqual([await page.pair(), await page.played()], [at, 3], 'after a reload');
      await page.ev(`location.hash='#top100'`);
      await page.until(`!__shown($('.cup-pair'))`);
      await page.ev(`location.hash='#cup'`); await page.ready();
      assert.deepEqual([await page.pair(), await page.played()], [at, 3], 'after another mode');
      await page.draw(8);
      assert.equal(await page.ev(`$('.cup-round').textContent`), 'Quarter-final');
      assert.match(await page.ev(`$('.cup-last').getAttribute('aria-label')`), /at match 4 of 15/);
      await page.tap('.cup-last');
      assert.deepEqual([await page.pair(), await page.played()], [at, 3], 'the interrupted cup comes back');
      for (let i = 0; i < 3; i++) await page.tap('.cup-undo');
      assert.deepEqual([await page.pair(), await page.played()], [start, 0], 'three times undo');
      assert.equal(await page.ev(`!!$('.cup-undo')`), false);
      await sleep(300);
      await page.finish((i) => i % 2);
      await page.tap('.cup-undo-final');
      assert.equal(await page.ev(`$('.cup-round').textContent`), 'Final', 'the final can be taken back');
      assert.equal(await page.ev('location.hash'), '#cup', 'and the address gives no result away');
      clean(page, 'survival');
    },

    async 'the wheel for "Can\'t choose": lands, stops early, gives way to a tap, chooses nothing off screen'() {
      const page = await cupOn('kpop', { width: 1440, height: 900, calm: false });
      const picks = async () => (await page.saved('kpop'))[0].picks;
      await sleep(400);
      const names = await page.pair(), value = () => page.ev(`$('#tuner').getAttribute('aria-valuetext')`);
      assert.equal(await value(), `Between ${names[0]} and ${names[1]}`, 'at rest the pointer is between the two names');
      await page.tap('#hub');
      await page.until(`__rolling()&&$('.lit')`);
      await page.shot('wheel-1440');
      const landed = await page.answer('the wheel lands');
      assert.match(landed.said, /^The dial says /);
      const side = Number(landed.picks[0]);
      assert.equal(landed.side, side, 'the one that is marked is the one that is saved');
      // The name at the pointer is the one that was chosen, on the dial and in the match.
      assert.equal(landed.at, names[side]);
      await page.until(`!$('.won')&&!$('.lit')`); await sleep(400);
      const before = Date.now();
      await page.tap('#hub'); await page.until(`__rolling()`); await sleep(500); await page.tap('#hub'); // sooner it is the second half of a double click
      await page.answer('it stops'); assert.ok(Date.now() - before < atMost(2600), 'a second press stops it early');
      await page.until(`!$('.won')`); await sleep(400);
      await page.tap('#hub'); await page.until(`__rolling()`);
      await page.tap('.cup-pair .cup-sleeve', 1);
      assert.equal((await picks())[2], '1', 'a tap on a choice is stronger than the wheel');
      assert.equal(await page.ev(`__rolling()`), false);
      await page.until(`!$('.won')`); await sleep(400);
      await page.tap('#hub'); await page.until(`__rolling()`);
      await page.ev(`location.hash='#top100'`);
      await page.until(`!__shown($('.cup-pair'))`); await sleep(3400);
      assert.equal((await picks()).length, 3, 'nothing is chosen behind the visitor\'s back');
      // By hand: a dial that is thrown decides too, whichever way it stands: beside the match or under it.
      await page.ev(`location.hash='#cup'`); await page.ready();
      await page.size(390, 844); await sleep(500);
      const two = await page.pair();
      assert.equal(await value(), `Between ${two[0]} and ${two[1]}`, 'also after the dial went under the match');
      // A throw says when the hand made each move: a busy computer passes them on late, and it would become a slow turn.
      const start = Date.now() / 1000, hand = (type, i, more) => page.cdp('Input.dispatchMouseEvent', { type, button: 'left', x: 300 - i * 36, y: 730, timestamp: start + i * 0.012, ...more });
      await hand('mousePressed', 0, { clickCount: 1 });
      for (let i = 1; i <= 6; i++) await hand('mouseMoved', i, { buttons: 1 });
      await hand('mouseReleased', 6, { clickCount: 1 });
      const thrown = await page.answer('a throw is an answer');
      assert.deepEqual([thrown.at, thrown.side], [two[thrown.picks[3]], Number(thrown.picks[3])]);
      clean(page, 'wheel');
    },

    async 'both choices are whole and can be tapped, in every window, with and without a video'() {
      // Each list once with a cup that was drawn, and once with its longest titles: what fits there fits always.
      // The idols with the shortest names too: a name of two letters is still as wide as a thumb.
      // by: the longest line about who made a song, in place of the longest title
      const longest = async (side, by) => {
        const { songs } = collectible(JSON.parse(await readFile(path.join(root, side, 'data/data.json'), 'utf8')), DECKS[side].pool);
        return `#cup=${encodeCup('song', createCup([...songs].sort((a, b) => (by ? `${b.show}${b.by}`.length - `${a.show}${a.by}`.length : b.t.length - a.t.length)).slice(0, 16).map((song) => codeOf(song.id))))}`;
      };
      const shortest = async (side) => {
        const { artists } = collectible(JSON.parse(await readFile(path.join(root, side, 'data/data.json'), 'utf8')), DECKS[side].pool);
        return `#cup=${encodeCup('artist', createCup([...artists].sort((a, b) => a.name.length - b.name.length).slice(0, 16).map((artist) => codeOf(artist.name))))}`;
      };
      for (const [side, kind, long] of [['kpop', 0], ['anime', 1], ['pop', 1], ['bollywood', 0, 1], ['anime', 0, 1], ['anime', 0, 2], ['pop', 0, 1], ['kpop', 0, 1], ['kpop', 1, 1]]) {
        const page = await cupOn(side, {}, long ? await (kind ? shortest : longest)(side, long === 2) : undefined);
        if (kind && !long) await page.draw(16, 1);
        if (kind && side === 'pop') await page.until(`$('.cup-pair .photo,.cup-pair .words')`, 'photos');
        for (const played of long ? [0, 1, 2] : [0, 12, 14]) {
          while ((await page.played()) < played) await page.choose(played % 4 ? 0 : 1);
          // The smallest phone on its side: whole titles, nothing on top of each other, and the page may scroll by a line.
          await page.size(568, 320);
          await noOverflow(page, `${side} ${kind} ${played} 568x320`); await noCutText(page, `${side} ${kind} ${played} 568x320`);
          await page.shot(`small-${side}-${kind}-${long ? 'long' : 'drawn'}-${played}`);
          for (const [w, h] of SIZES) {
            await page.size(w, h);
            const where = `${long ? (kind ? 'shortest ' : long === 2 ? 'longest makers, ' : 'longest ') : ''}${side} ${kind ? 'artists' : 'songs'} ${played} ${w}x${h}`;
            await bothInView(page, where); await noOverflow(page, where); await noCutText(page, where);
            // One of these has no photo: the songs stand there in small type.
            if (kind && long && w < 390) await scan(page, where);
            const pictures = await page.ev(`$$('.cup-pair .cup-picture').map(n=>{const r=n.getBoundingClientRect();return {w:r.width,h:r.height,left:r.left}})`);
            if (!kind) for (const { w: wide, h: high } of pictures) assert.ok(Math.abs(wide / high - 16 / 9) < 0.02, `${where}: a still is whole, ${wide}x${high}`);
            if (side === 'kpop' && !long && w === 390 && h === 844) assert.ok(pictures.every((r) => r.w >= 325 && r.left === 24), `${where}: as wide as the page, ${pictures[0].w}`);
            // On a wide window two stills stand one above the other, as large as the height allows, not small side by side.
            if (!kind && w === 1440) assert.ok(pictures.every((r) => r.w >= 560 && r.left === pictures[0].left), `${where}: ${pictures.map((r) => r.w)} wide`);
            await page.tap('.cup-play', played ? 1 : 0);
            await page.until(`$('.cup .player')`);
            assert.equal(await page.ev(`$$('.cup-pair .cup-picture').filter(__shown).length`), 0, `${where}: no picture beside its video`);
            await bothInView(page, `${where} video`); await noOverflow(page, `${where} video`); await noCutText(page, `${where} video`);
            assert.ok(await page.ev(`document.body.classList.contains('dark-hub')`), 'the hub is dark beside a video');
            assert.deepEqual(await page.ev(`$$('.cup-play').map(n=>n.textContent)`), played ? ['Play', 'Close'] : ['Close', 'Play']);
            await page.tap('.cup-play', played ? 1 : 0);
            assert.equal(await page.ev(`$$('.cup .player').length`), 0, 'closed');
            assert.equal(await page.ev(`document.body.classList.contains('dark-hub')`), false);
          }
        }
        clean(page, side);
        await page.close();
      }
    },

    async 'a word that is wider than half a video stays in its column'() {
      const page = await titled('anime', ['Fukashigi no Carte', 'Daidaidaidaidaisuki na Kimi e'], { width: 1024, height: 768 });
      for (const [w, h] of [[1024, 768], [1440, 900], [390, 844], [320, 640]]) for (const one of [0, 1]) {
        await page.size(w, h);
        const where = `${one ? 'second' : 'first'}, ${w}x${h}`;
        await page.tap('.cup-play', one);
        await page.until(`__players.at(-1)?.playing`);
        await bothInView(page, where); await noOverflow(page, where); await noCutText(page, where);
        await page.shot(`word-${one}-${w}x${h}`);
        await page.tap('.cup-play', one);
      }
      clean(page, 'anime');
      await page.close();
    },

    async 'titles of sixty and seventy letters leave both choices in sight beside a video, on a phone on its side'() {
      // As long as the longest two of the catalogue were on 27 December 2026, whatever is in it today.
      const LONG = ['Everything was fine because I met you in a world that was nothing special', "You're so lonely now, so you need me back by your side again"];
      for (const side of Object.keys(STORE)) {
        const page = await titled(side, LONG, { width: 844, height: 390 });
        assert.deepEqual((await page.pair()).map((text) => text.replace(/\s+/g, ' ')), LONG, side);
        for (const one of [0, 1]) for (const [w, h] of [[844, 390], [932, 430], [667, 375]]) {
          await page.size(w, h);
          const where = `${side}, ${one ? 'second' : 'first'}, ${w}x${h}`;
          await page.tap('.cup-play', one);
          await page.until(`__players.at(-1)?.playing`);
          await bothInView(page, where); await noOverflow(page, where); await noCutText(page, where);
          const box = await page.ev(`(()=>{const r=$('.cup .player').getBoundingClientRect();return [r.width,r.height]})()`);
          assert.ok(box.every((x) => x >= 200), `${where}: the player is ${box}`);
          await page.shot(`long-${side}-${one}-${w}x${h}`);
          await page.tap('.cup-play', one);
          await blocked(page, `$$('.cup-pair .cup-play')[${one}]`, where);
          await bothInView(page, `${where}, blocked`);
          await page.shot(`long-blocked-${side}-${one}-${w}x${h}`);
          await tapped(page, where);
          await page.tap('.cup-play', one);
        }
        clean(page, side);
        await page.close();
      }
    },

    async 'one player for a match, large enough and in view, gone after the match'() {
      for (const [w, h] of [[390, 844], [844, 390], [1440, 900], [320, 640], [768, 1024], [360, 640], [375, 667], [390, 664], [667, 375], [568, 320]]) {
        const page = await cupOn('anime', { width: w, height: h });
        await page.shot(`match-${w}`);
        assert.equal(await page.ev(`window.__players?.length??0`), 0, 'no player before a tap');
        await page.tap('.cup-play', 0);
        await page.until(`__players[0]?.playing`); await sleep(200);
        const seen = await page.ev(`(()=>{const r=$('.cup .player').getBoundingClientRect(),top=$('.top').getBoundingClientRect().bottom;
          const points=[.1,.3,.5,.7,.9].flatMap(x=>[.1,.3,.5,.7,.9].map(y=>[r.left+r.width*x,r.top+r.height*y])).filter(([x,y])=>y>top&&y<innerHeight&&x>0&&x<innerWidth);
          return {w:r.width,h:r.height,free:points.filter(([x,y])=>document.elementFromPoint(x,y)?.closest('.player')).length/25}})()`);
        assert.ok(seen.w >= 200 && seen.h >= 200 && seen.free === 1, `${w}x${h}: ${JSON.stringify(seen)}`);
        assert.deepEqual(await page.ev(`(()=>{const p=$('.cup .player').getBoundingClientRect();return $$('.cup-pair :is(.cup-sleeve,.cup-play)').filter(n=>{const r=n.getBoundingClientRect();return r.left<p.right-1&&r.right>p.left+1&&r.top<p.bottom-1&&r.bottom>p.top+1}).map(n=>n.textContent)})()`), [], `${w}x${h}: no words on the video`);
        await noOverflow(page, `${w}x${h} video`); await noCutText(page, `${w}x${h} video`);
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

    async 'the video of the champion is as large as YouTube asks, in every window, alone and beside a friend\'s choices'() {
      const wide = [...SIZES, [360, 640], [375, 667], [667, 375], [568, 320], [700, 600]];
      const seen = (page) => page.ev(`(()=>{const r=$('.cup-screen .player').getBoundingClientRect(),b=$('.cup').getBoundingClientRect();
        const at=[.05,.3,.5,.7,.95].flatMap(x=>[.05,.3,.5,.7,.95].map(y=>[r.left+r.width*x,r.top+r.height*y])).filter(([x,y])=>x>0&&x<innerWidth&&y>b.top&&y<b.bottom&&document.elementFromPoint(x,y)?.closest('.player'));
        const over=$$('.cup-words :is(h2,p,button,input)').filter(n=>n.getClientRects().length).filter(n=>{const o=n.getBoundingClientRect();return o.left<r.right-1&&o.right>r.left+1&&o.top<r.bottom-1&&o.bottom>r.top+1}).map(n=>n.className||n.tagName);
        return {w:r.width,h:r.height,free:at.length/25,over}})()`);
      const large = (box, where) => assert.ok(box.w >= 200 && box.h >= 200 && box.free > 0.5 && !box.over.length, `${where}: ${JSON.stringify(box)}`);
      const picture = `(()=>{const r=$('.cup-screen').getBoundingClientRect();return [r.width,r.height]})()`;
      for (const kind of [0, 1]) {
        const page = await cupOn('kpop');
        await page.draw(8, kind);
        await page.finish((i) => i % 2);
        const friend = await cupOn('kpop', {}, `#cup=${await page.link()}`);
        await friend.tap('#hub');
        await friend.until(`__shown($('.cup-pair'))`);
        await friend.finish(() => 0);
        for (const [who, tab] of [['alone', page], ['comparison', friend]]) {
          await tab.front();
          for (const [w, h] of wide) {
            const where = `${kind ? 'idol' : 'song'}, ${who}, ${w}x${h}`;
            await tab.size(w, h);
            const was = await tab.ev(picture);
            await tab.tap('.cup-result .cup-play');
            // The size counts from the moment playback is asked for.
            large(await seen(tab), `${where}, before it starts`);
            await tab.until(`__players.at(-1)?.playing`);
            large(await seen(tab), where);
            await noOverflow(tab, `${where} video`); await noCutText(tab, `${where} video`);
            await tab.shot(`champion-video-${kind ? 'idol' : 'song'}-${who}-${w}x${h}`);
            await tab.tap('.cup-result .cup-play');
            assert.deepEqual(await tab.ev(picture), was, `${where}: closed, the picture is as it was`);
          }
          // A phone that is turned while the video plays.
          await tab.size(390, 844);
          await tab.tap('.cup-result .cup-play');
          await tab.until(`__players.at(-1)?.playing`);
          for (const [w, h] of wide) { await tab.size(w, h); large(await seen(tab), `turned to ${w}x${h}, ${who}`); }
          clean(tab, who);
          await tab.close();
        }
      }
    },

    async 'autoplay is blocked in a match: "Tap to play" can be read and tapped, and both choices stay on screen'() {
      const shownPlay = `$$('.cup-pair .cup-play').filter(__shown).map(n=>n.textContent).join()`;
      for (const side of Object.keys(STORE)) {
        // The longest titles: what fits there fits always.
        const { songs } = collectible(JSON.parse(await readFile(path.join(root, side, 'data/data.json'), 'utf8')), DECKS[side].pool);
        const page = await cupOn(side, {}, `#cup=${encodeCup('song', createCup([...songs].sort((a, b) => b.t.length - a.t.length).slice(0, 16).map((song) => codeOf(song.id))))}`);
        const rows = `$$('.cup-pair .cup-side').map(n=>{const r=n.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)}).join()`;
        for (const one of [0, 1]) {
          for (const [w, h] of PHONES) {
            await page.size(w, h);
            const where = `${side}, match, ${one ? 'second' : 'first'}, ${w}x${h}`, button = `$$('.cup-pair .cup-play')[${one}]`;
            await blocked(page, button, where);
            // On the smallest phone on its side the page scrolls, with this button and without it.
            if (w === 320) await scan(page, where);
            const fits = h > 320;
            if (fits) await bothInView(page, where);
            if (side === 'kpop') await page.shot(`blocked-match-${one}-${w}x${h}`);
            const was = await page.ev(rows);
            await tapped(page, where);
            if (fits) assert.equal(await page.ev(rows), was, `${where}: the choices stay where they are`);
            await page.ev(`${button}.click()`);
            assert.equal(await page.ev(`$$('.cup .player').length`), 0, `${where}: closed`);
          }
          await page.size(390, 844);
          await page.choose(0);
        }
        // A phone that is turned while the button waits.
        const second = `$$('.cup-pair .cup-play')[1]`;
        await blocked(page, second, `${side}, before it is turned`);
        for (const [w, h] of [[568, 320], [320, 640], [844, 390]]) { await page.size(w, h); await stands(page, `${side}, turned to ${w}x${h}`); }
        await tapped(page, `${side}, turned`);
        await page.ev(`${second}.click()`);
        await page.size(390, 844);
        // The keyboard goes on at the button that took the place of the pressed one. The other video, or a choice, takes it away.
        await page.ev(`window.__block=true;$('.cup-play').focus()`);
        await page.press('Enter');
        await page.until(`document.activeElement?.matches('.cup .tap-to-play')`, 'the focus is on "Tap to play"');
        await page.tap('.cup-pair .cup-play', 1);
        await page.until(`__players.at(-1).playing`);
        assert.deepEqual(await page.ev(`[$$('.cup .tap-to-play').length,${shownPlay}]`), [0, 'Play,Close']);
        await page.ev(`window.__block=true;$$('.cup-pair .cup-play')[0].click()`);
        await page.until(`$('.cup .tap-to-play')`);
        await page.choose(1);
        assert.deepEqual(await page.ev(`[$$('.cup .tap-to-play,.cup .player').length,${shownPlay}]`), [0, 'Play,Play']);
        clean(page, side);
        await page.close();
      }
    },

    async 'autoplay is blocked for the champion: "Tap to play" can be read and tapped, alone and beside a friend\'s choices'() {
      for (const kind of [0, 1]) {
        const page = await cupOn('kpop');
        await page.draw(8, kind);
        await page.finish((i) => i % 2);
        const friend = await cupOn('kpop', {}, `#cup=${await page.link()}`);
        await friend.tap('#hub');
        await friend.until(`__shown($('.cup-pair'))`);
        await friend.finish(() => 0);
        for (const [who, tab] of [['alone', page], ['comparison', friend]]) {
          await tab.front();
          for (const [w, h] of PHONES) {
            const where = `champion, ${kind ? 'idol' : 'song'}, ${who}, ${w}x${h}`;
            await tab.size(w, h);
            await blocked(tab, `$('.cup-result .cup-play')`, where);
            assert.deepEqual(await tab.ev(`(()=>{const r=$('.cup .tap-to-play').getBoundingClientRect();return $$('.cup-words :is(h2,p,button,input)').filter(n=>n.getClientRects().length).filter(n=>{const o=n.getBoundingClientRect();return o.left<r.right-1&&o.right>r.left+1&&o.top<r.bottom-1&&o.bottom>r.top+1}).map(n=>n.className||n.tagName)})()`), [], `${where}: no words on the button`);
            await tab.shot(`blocked-champion-${kind ? 'idol' : 'song'}-${who}-${w}x${h}`);
            if (w === 320) await scan(tab, where);
            await tapped(tab, where);
            await tab.tap('.cup-result .cup-play');
          }
          clean(tab, who);
          await tab.close();
        }
      }
    },

    async 'where we are and the way to other cups are there at every width, in every round'() {
      const wide = [[280, 653], [320, 640], [360, 640], [375, 667], [379, 800], [390, 844], [412, 915], [568, 320], [667, 375], [700, 600], [844, 390], [768, 1024], [1024, 768], [1440, 900]];
      for (const [side, kind] of [['kpop', 0], ['anime', 1]]) {
        const page = await cupOn(side);
        const look = async (what, count) => {
          for (const [w, h] of wide) {
            await page.size(w, h);
            const where = `${side}, ${what}, ${w}x${h}`;
            assert.equal(await page.ev(`__shown($('.cup-count'))?$('.cup-count').lastChild.textContent:'hidden'`), count, `${where}: the count`);
            assert.deepEqual(await page.ev(`(()=>{const box=$('.cup-head').getBoundingClientRect(),bad=[],all=['.cup-round','.cup-count','.cup-corner>*','.cup-more'].map(s=>[s,$(s)]).filter(([,n])=>__shown(n)).map(([s,n])=>{const r=document.createRange();r.selectNodeContents(n);const a=[...r.getClientRects()].filter(b=>b.width>1);return [s,Math.min(...a.map(b=>b.left)),Math.max(...a.map(b=>b.right))]});
              all.forEach(([s,l,r],i)=>{if(l<box.left-1||r>box.right+1)bad.push(s+' sticks out');if(i&&l<all[i-1][2]+6)bad.push(s+' runs into '+all[i-1][0])});
              const more=$('.cup-more').getBoundingClientRect();if(document.elementFromPoint(more.left+more.width/2,more.top+more.height/2)!==$('.cup-more'))bad.push('Cups takes no tap');
              return bad})()`), [], `${where}: one line, nothing over another`);
            await page.shot(`head-${side}-${what.replaceAll(' ', '-')}-${w}`);
          }
          await page.size(390, 844);
        };
        await look('first match', '1 of 8');
        await page.choose(0);
        await look('second match', '2 of 8');
        await page.draw(32, kind);
        await look('32 with a cup that waits', '1 of 16');
        for (let i = 0; i < 15; i++) await page.choose(i % 2);
        await look('32 at its longest', '16 of 16');
        await page.draw(8, kind);
        await look('quarter-final', '1 of 4');
        for (let i = 0; i < 4; i++) await page.choose(i % 2);
        await look('semi-final', '1 of 2');
        assert.equal(await page.ev(`$('.cup-more').textContent`), 'Cups');
        clean(page, side);
      }
    },

    async 'a video that fails, or no connection: nothing says that it plays, and the choice stays open'() {
      const page = await cupOn('kpop');
      await page.tap('.cup-play', 0);
      await page.until(`__players[0]?.playing`);
      await page.ev(`__players[0].o.events.onError({target:__players[0],data:150})`);
      await page.until(`$('.cup .player').innerText.trim()`, 'the player says so');
      assert.doesNotMatch(await page.ev(`$('.cup').innerText`), /playing/i);
      await bothInView(page, 'a video that fails');
      await page.shot('failed-video-390');
      const cut = await cupOn('kpop', { before: `Object.defineProperty(navigator,'onLine',{get:()=>false});` });
      await cut.tap('.cup-play', 1);
      await cut.until(`/No connection/.test($('.cup .player').innerText)`);
      assert.doesNotMatch(await cut.ev(`$('.cup').innerText`), /playing/i);
      await bothInView(cut, 'no connection');
      await cut.choose(1);
      assert.equal((await cut.saved('kpop'))[0].picks, '1');
      assert.equal(await cut.ev(`$$('.cup .player').length`), 0);
    },

    async 'a choice takes less than 400 ms, and a double tap is one choice'() {
      const page = await cupOn('kpop', { calm: false });
      const took = { 'Quarter-final': [], 'Semi-final': [], Final: [] };
      for (let cup = 0; cup < 3; cup++) {
        await page.draw(8);
        await sleep(500);
        // From one choice to the frame in which nothing on the page moves any more and the next choice counts: a finger that
        // taps in every frame finds that out. Then the second choice is taken back.
        for (let i = 0; i < 6; i++) {
          const [ms, round] = await page.ev(`new Promise((done)=>{const from=performance.now(),picks=()=>JSON.parse(localStorage.getItem('kpop.cup')).cups[0].picks.length,n=picks(),tap=()=>$$('.cup-pair .cup-sleeve')[${i % 2}].click();tap();
            const look=()=>{const round=$('.cup-round').textContent;if(!$('.cup-stage').getAnimations({subtree:true}).length){tap();if(picks()===n+2)return done([performance.now()-from,round])}requestAnimationFrame(look)};requestAnimationFrame(look)})`);
          took[round].push(ms);
          await sleep(500);
          await page.tap('.cup-undo');
          await sleep(300);
        }
      }
      for (const [round, all] of Object.entries(took)) {
        const list = all.map(Math.round).sort((a, b) => a - b), middle = list[list.length >> 1]; // a busy computer makes single ones longer
        console.log(`     into the ${round}: ${list.join(', ')} ms`);
        assert.ok(list.length >= 3 && middle < atMost(400), `into the ${round}: ${list} ms`);
      }
      const quick = await cupOn('kpop'); // without motion the next pair is there at once, under the same finger
      await sleep(300);
      await quick.ev(`{const b=$('.cup-pair .cup-sleeve');b.click();b.click()}`);
      assert.equal((await quick.saved('kpop'))[0].picks, '0');
      for (const p of [page, quick]) clean(p, 'weight');
    },

    async 'damaged, foreign and oversized links give a sentence and a cup to play'() {
      const page = await cupOn('kpop');
      const links = ['1.s.abc', 'x'.repeat(20000), '%3Cimg%20src=x%20onerror=window.__bad=1%3E', '<img src=x onerror=window.__bad=1>', '7.s.AAAAA', encodeCup('song', createCup(Array.from({ length: 8 }, (_, i) => `AAAA${i}`)))];
      const was = await page.pair();
      for (const link of links) {
        await page.ev(`location.hash='#cup='+${JSON.stringify(link)}`);
        await page.until(`__shown($('.cup-opening'))&&$('.cup-opening h2').textContent.length>10`, `a sentence for ${link.slice(0, 30)}`);
        assert.match(await page.ev(`$('.cup-opening h2').textContent`), /^[A-Z][^.]*$/);
        assert.deepEqual(await page.ev(`[$('.cup-opening img,.cup-opening script'),window.__bad??null,location.hash]`), [null, null, '#cup']);
        await noCutText(page, link.slice(0, 20)); await noOverflow(page, link.slice(0, 20));
        assert.equal(await page.ev(`$('#hubLabel').textContent`), 'New cup');
        await page.tap('#hub');
        await page.until(`__shown($('.cup-pair'))`);
        assert.deepEqual(await page.pair(), was, 'the cup that was open is still there');
        await page.go('kpop/#cup'); await page.ready();
      }
      await sleep(300);
      await page.choose(1);
      const at = await page.pair();
      await page.go(`kpop/#cup=${links[0]}`); await page.ready();
      assert.match(await page.ev(`$('.cup-opening').textContent`), /cut off/, 'also when the page starts with it');
      await scan(page, 'a damaged link');
      assert.equal(await page.ev(`$('#hubLabel').textContent`), 'Go on', 'the cup in progress waits behind it');
      await page.tap('#hub');
      assert.deepEqual(await page.pair(), at);
      clean(page, 'links');
      // One entrant left the deck since the link was made.
      const known = decodeCup((await page.saved('kpop'))[0].cup).cup.entrants;
      const cup = createCup(['AAAAA', ...known.slice(1, 8)], [1, 0, 0, 0, 0, 0, 0]);
      const late = await cupOn('kpop', {}, `#cup=${encodeCup('song', cup)}`);
      await late.tap('#hub');
      await late.until(`__shown($('.cup-pair'))`);
      assert.equal((await late.pair())[0], 'No longer in the deck');
      await noCutText(late, 'gone');
      await sleep(300);
      await late.tap('.cup-pair .cup-sleeve', 0);
      assert.equal((await late.saved('kpop'))[0].picks, '', 'what is gone cannot win while the other one is there');
      assert.equal(await late.ev(`$('#hub').getAttribute('aria-disabled')`), 'true');
      await late.finish((i) => (i === 0 ? 1 : 0));
      assert.equal(await late.ev(`$('.cup-score b').textContent`), '3 of 3');
      assert.equal((await late.ev('__songs'))[0].length, 7);
      clean(late, 'gone');
      // The champion left the deck: a place that says so, in the size of the picture, and nothing to save.
      const won = await cupOn('kpop', {}, `#cup=${encodeCup('song', createCup(['AAAAA', ...known.slice(1, 8)], [0, 0, 0, 0, 0, 0, 0]))}`);
      await won.tap('.cup-opening .text-btn');
      await won.until(`__shown($('.cup-result'))`);
      for (const [w, h] of [[390, 844], [320, 568], [1440, 900], [844, 390]]) {
        await won.size(w, h);
        assert.deepEqual(await won.ev(`$$('.cup-pic.left').map(n=>[n.textContent,n.offsetWidth>=80&&n.offsetHeight>=60])`), [['Gone', true], ['Gone', true]], `the champion, and its card among the final four ${w}`);
        assert.equal(await won.ev(`$('.cup-result .cup-large').innerText.split(/\\s+/).join(' ').trim()`), 'No longer in the deck');
        await noCutText(won, `gone champion ${w}`); await noOverflow(won, `gone champion ${w}`);
        await won.shot(`gone-champion-${w}`);
      }
      assert.equal(await won.ev(`$$('.cup-save').length`), 0);
      await won.tap('.cup-actions .pull');
      await won.until(`__shown($('.cup-pair'))`);
      assert.equal(await won.ev(`$('.cup-pic.left').textContent`), 'Gone');
      await won.shot('gone-entry');
      await scan(won, 'an entry that left the deck');
      clean(won, 'gone champion');
    },

    async 'too few songs: the largest cup that can be drawn, the reason for the rest, and a sentence when there is none'() {
      const page = await cupOn('kpop', { before: slim(20) });
      await page.tap('.cup-more');
      const sizes = () => page.ev(`$$('.cup-sheet .choice-btn').slice(2).map(b=>b.getAttribute('aria-disabled')==='true'?b.textContent+' off':b.textContent)`);
      assert.deepEqual(await sizes(), ['8', '16', '32 off']);
      assert.match(await page.ev(`$('.cup-why').textContent`), /^A cup of 32 needs 32 songs\. There are \d+\.$/);
      await page.ev(`$$('.cup-sheet .choice-btn')[4].click()`);
      assert.equal(await page.ev(`$('.cup-start').textContent`), 'Draw 16 songs', 'a size that is off does nothing');
      await scan(page, 'sheet');
      const small = await cupOn('kpop', { before: slim(9) });
      assert.equal(await small.ev(`$('.cup-round').textContent`), 'Quarter-final', 'the first cup is as large as it can be');
      const none = await cupOn('kpop', { before: slim(5) });
      assert.match(await none.ev(`$('.cup-opening').innerText`), /Not\s+enough\s+songs\s+A cup needs 8\. There are 5 here yet\./);
      assert.equal(await none.ev(`$('#hub').getAttribute('aria-disabled')`), 'true');
      await none.tap('#hub');
      for (const p of [page, small, none]) clean(p, 'few songs');
    },

    async 'a damaged cup in storage does not take the cup in progress with it'() {
      const page = await cupOn('kpop');
      for (let i = 0; i < 3; i++) await page.choose(i % 2);
      const [game] = await page.saved('kpop'), was = await page.pair();
      for (const picks of [1, { toString: 1, valueOf: 1 }]) {
        await page.ev(`localStorage.setItem('kpop.cup',${JSON.stringify(JSON.stringify({ v: 1, cups: [{ ...game, picks }, game] }))})`);
        await page.go('kpop/#cup'); await page.ready();
        assert.equal(await page.played(), 3, 'the same match after a reload');
        assert.deepEqual(await page.pair(), was);
      }
      await sleep(300);
      await page.tap('.cup-pair .cup-sleeve', 1); // not choose(): it reads the first cup in storage, which is the damaged one
      await page.until(`$$('.cup-stage .cup-rail .done').length===4&&!$('.won')`, 'the next match');
      assert.deepEqual((await page.saved('kpop')).map((entry) => entry.picks), ['0101'], 'and only the good one is saved again');
      clean(page, 'damaged storage');
    },

    async 'the result can be saved as a picture and copied as a link'() {
      const page = await cupOn('pop', { width: 1440, height: 900 });
      await page.finish((i) => i % 2);
      await page.ev(`(()=>{const make=URL.createObjectURL;URL.createObjectURL=(b)=>{window.__picture=b;return make.call(URL,b)};HTMLAnchorElement.prototype.click=function(){window.__saved=this.download}})()`);
      await page.tap('.cup-save');
      await page.until(`$('.cup-said').textContent==='Picture saved.'`, 'the picture is saved');
      assert.deepEqual(await page.ev(`createImageBitmap(__picture).then(i=>[i.width,i.height,__picture.type,__saved])`), [1080, 1350, 'image/png', 'bias-cup-pop.png']);
      const colors = await page.ev(`createImageBitmap(__picture).then(i=>{const c=new OffscreenCanvas(1080,1350).getContext('2d');c.drawImage(i,0,0);
        const at=(x,y)=>[...c.getImageData(x,y,1,1).data].slice(0,3).join();let ink=[0,0];for(let y=620;y<1090;y+=2)for(let x=0;x<1080;x+=4)if(at(x,y)==='20,23,26')ink=[Math.max(ink[0],x),Math.max(ink[1],y)];
        return {corners:[[4,4],[1076,4],[4,603],[1076,603]].map(([x,y])=>at(x,y)),hub:at(540,1340),pointer:at(540,1110),under:at(4,640),ink}})`);
      // The still is drawn whole: its colour stands in all four corners. Under it the page, and at the bottom the hub in the colour of the side.
      assert.deepEqual(colors.corners, Array(4).fill('51,85,119'));
      assert.deepEqual([colors.hub, colors.pointer, colors.under], ['207,66,6', '207,66,6', '230,232,234']);
      assert.ok(colors.ink[0] > 200, 'the name is on it');
      const hash = (await page.ev('location.hash')).slice(5);
      assert.equal(await page.link(), hash);
      assert.match(await page.ev(`$('.cup-said').textContent`), /^Link copied/);
      // Where the clipboard is closed the link is marked, to be copied by hand.
      await page.ev(`navigator.clipboard.writeText=async()=>{throw new Error('no')};$('.cup-actions .pull').click()`);
      await page.until(`document.activeElement===$('.cup-link')`);
      assert.ok((await page.ev(`$('.cup-link').value.slice($('.cup-link').selectionStart,$('.cup-link').selectionEnd)`)).endsWith(hash), 'all of it');
      assert.equal(await page.ev(`$('.cup-said').textContent`), 'Copy the marked link.');
      clean(page, 'picture');
    },

    async 'less motion means no motion'() {
      const page = await cupOn('kpop', { width: 1440, height: 900 });
      await sleep(300);
      const moving = () => page.ev(`document.getAnimations().filter(a=>a.effect.target?.closest('.cup')&&!(a instanceof CSSTransition)&&a.effect.getComputedTiming().duration>1).length`);
      assert.equal(await moving(), 0);
      await page.tap('#hub');
      await page.until(`$('.won')`);
      assert.equal(await moving(), 0, 'the wheel gives its answer without turning');
      await page.until(`!$('.won')`); await scan(page, 'match');
      await sleep(260);
      assert.equal(await page.ev(`(()=>{const was=$('.cup-pair strong').textContent;$('.cup-pair .cup-sleeve').click();return $('.cup-pair strong').textContent!==was&&!$('.won')})()`), true, 'the next pair is there at once');
      assert.equal(await moving(), 0);
      await page.finish();
      assert.equal(await moving(), 0);
      clean(page, 'less motion');
    },

    async 'two tabs with the same cup: the longer game stays, whichever tab is touched'() {
      const page = await cupOn('kpop');
      await page.choose(0);
      const twin = await cupOn('kpop', { beside: page.profile });
      const picks = async (tab) => (await tab.saved('kpop'))[0].picks; // tab: the one in front, the others may still have an old copy
      const has = (tab, moves) => tab.until(`JSON.parse(localStorage.getItem('kpop.cup')).cups[0].picks.length===${moves}`);
      const played = await page.played();
      assert.equal(await twin.played(), played, 'the second tab opens the same match');
      for (let i = 0; i < 8; i++) await twin.choose(1);
      await page.front();
      await page.until(`$$('.cup-stage .cup-rail .done').length===9`, 'the first tab follows');
      assert.deepEqual(await page.pair(), await twin.pair());
      await page.until(`__toasts.includes('This cup went on in another tab.')`);
      await page.choose(0);
      assert.equal(await picks(page), '0111111110');
      await twin.front();
      await twin.until(`$$('.cup-stage .cup-rail .done').length===10`, 'and the other way round');
      await twin.tap('.cup-undo');
      await page.front();
      await page.until(`$$('.cup-stage .cup-rail .done').length===9`, 'a choice taken back is taken back in both');
      assert.equal(await picks(page), '011111111');

      // A tab that was asleep and has not heard of anything.
      const deaf = await cupOn('kpop', { beside: page.profile, before: `addEventListener('storage',e=>e.stopImmediatePropagation(),true);` });
      await twin.front();
      await twin.choose(0); await twin.choose(1);
      const long = await picks(twin);
      assert.equal(long.length, 11);
      assert.equal(await deaf.played(), 9, 'it still shows the old match');
      await deaf.front();
      await has(deaf, 11);
      await sleep(300);
      await deaf.tap('.cup-pair .cup-sleeve', 0);
      assert.equal(await picks(deaf), long, 'a tap on the old match changes nothing');
      assert.deepEqual([await deaf.played(), await deaf.pair()], [11, await twin.pair()], 'it shows the match of now');
      await deaf.until(`__toasts.includes('This cup went on in another tab.')`);
      await twin.front();
      await twin.choose(0);
      await deaf.front();
      await has(deaf, 12);
      assert.equal(await deaf.played(), 11);
      await deaf.tap('.cup-undo');
      assert.equal(await picks(deaf), `${long}0`, 'an undo of an old match changes nothing either');
      await sleep(300);
      await deaf.choose(1);
      assert.equal(await picks(deaf), `${long}01`, 'and the next tap counts');
      // The other tab ends the cup.
      await twin.front();
      await twin.until(`$$('.cup-stage .cup-rail .done').length===${long.length + 2}`, 'the second tab follows too');
      await twin.finish();
      await page.front();
      await page.until(`__shown($('.cup-result'))`, 'the result is in the first tab too');
      assert.match(await page.ev('location.hash'), /^#cup=1\.s\./);
      await twin.front();
      await twin.tap('.cup-undo-final');
      await page.front();
      await page.until(`__shown($('.cup-pair'))&&$('.cup-round').textContent==='Final'`, 'and so is the final, when it is taken back');
      assert.equal(await page.ev('location.hash'), '#cup', 'without the old result in the address');
      await sleep(300);
      await twin.front();
      await twin.choose(0);
      await page.front();
      await page.until(`__shown($('.cup-result'))`);
      // Another cup in the other tab leaves this one alone.
      await twin.front();
      await twin.tap('#hub');
      await twin.choose(0);
      assert.ok(await page.ev(`__shown($('.cup-result'))`));
      assert.deepEqual((await twin.saved('kpop')).map((c) => c.picks.length), [1, 15]);
      for (const p of [page, twin, deaf]) clean(p, 'two tabs');
    },

    async 'an unfinished cup can always be found again, also after a friend\'s link and a new draw'() {
      const page = await cupOn('kpop');
      for (let i = 0; i < 9; i++) await page.choose(i % 2);
      const at = await page.pair();
      const entrants = decodeCup((await page.saved('kpop'))[0].cup).cup.entrants;
      const link = encodeCup('song', createCup([...entrants.slice(8), ...entrants.slice(0, 8)], Array.from({ length: 15 }, (_, i) => i % 2)));
      const back = `$$('.cup button').find(b=>__shown(b)&&/^(Go on with|Last cup)/.test(b.textContent))`;
      await page.go(`kpop/#cup=${link}`); await page.ready();
      assert.match(await page.ev(`$('.cup-opening').textContent`), /A friend sent you a cup.*Just show their result.*Go on with the last cup/);
      for (const [w, h] of SIZES) { await page.size(w, h); await noOverflow(page, `friend and own cup ${w}`); await noCutText(page, `friend and own cup ${w}`); await page.shot(`friend-and-own-${w}x${h}`); }
      await page.size(390, 844);
      await scan(page, 'friend and own cup');
      await page.ev(`${back}.click()`);
      assert.deepEqual([await page.pair(), await page.played()], [at, 9], 'straight back');
      await page.go((await page.ev('location.href')).slice(base.length)); await page.ready();
      assert.deepEqual([await page.pair(), await page.played()], [at, 9], 'and a reload does not lead to the friend again');
      await page.go(`kpop/#cup=${link}`); await page.ready();
      await page.tap('#hub'); await page.draw(16);
      assert.match(await page.ev(`$('.cup-last').getAttribute('aria-label')`), /at match 10 of 15/, 'after a new draw');
      await page.tap('.cup-more');
      assert.match(await page.ev(`$('.cup-sheet').innerText`), /Last cup\s+It stands at match 10 of 15\.\s+Go on with it/, 'and in the sheet');
      await page.press('Escape');
      await page.ev(`${back}.click()`);
      assert.deepEqual([await page.pair(), await page.played()], [at, 9]);
      // A friend's cup that was played already opens as a result. The way back is there too.
      await page.go(`kpop/#cup=${link}`); await page.ready(); await page.tap('#hub'); await page.finish();
      await page.tap('#hub');
      assert.match(await page.ev(`$('.cup-last').getAttribute('aria-label')`), /at match 10 of 15/, 'after the result');
      await page.go(`kpop/#cup=${link}`); await page.ready();
      assert.ok(await page.ev(`__shown($('.cup-result'))&&!!${back}`), 'beside the result');
      await page.ev(`${back}.click()`);
      assert.deepEqual([await page.pair(), await page.played()], [at, 9]);
      clean(page, 'way back');
    },

    async 'an answer with my own choices is compared, and my own link never is'() {
      const link = (p) => p.link(), start = async (p) => { await p.tap('#hub'); await p.until(`__shown($('.cup-pair'))`); };
      const a = await cupOn('kpop');
      await a.draw(8);
      await a.finish((i) => i % 2);
      const first = await link(a);
      assert.ok(!(await a.ev(`$('.cup-agree')`)));
      const b = await cupOn('kpop', {}, `#cup=${first}`);
      await start(b);
      await b.finish((i) => i % 2);
      assert.equal(await b.ev(`$('.cup-score b').textContent`), '4 of 4');
      const answer = await link(b);
      await b.go(`kpop/#cup=${answer}`); await b.ready();
      assert.equal(await b.ev(`$('.cup-score b').textContent`), '4 of 4', 'the friend keeps the comparison');

      await a.go(`kpop/#cup=${first}`); await a.ready();
      assert.deepEqual(await a.ev(`[!!$('.cup-agree'),$('.cup-said').textContent]`), [false, ''], 'my own link is my result');
      await a.go(`kpop/#cup=${answer}`); await a.ready();
      assert.equal(await a.ev(`$('.cup-score b')?.textContent`), '4 of 4', 'the same choices from a friend are an answer');
      assert.match(await a.ev(`$('.cup-agree').textContent`), /You and your friend have the same champion/);
      // A second friend, while the page is open.
      const c = await cupOn('kpop', {}, `#cup=${first}`);
      await start(c);
      await c.finish((i) => (i < 3 ? 1 - i % 2 : i % 2));
      await a.ev(`location.hash='#cup='+${JSON.stringify(await link(c))}`);
      await a.until(`$('.cup-score b')?.textContent==='1 of 4'`, 'the second friend is compared too');

      // My earlier link after I changed the cup.
      const d = await cupOn('kpop');
      await d.draw(8);
      await d.finish((i) => i % 2);
      const old = await link(d);
      await d.ev(`$('.cup-undo-final').click()`);
      await sleep(300);
      await d.choose(1);
      const champion = await d.ev(`$('.cup-result .cup-large').textContent`);
      assert.notEqual(await link(d), old);
      await d.go(`kpop/#cup=${old}`); await d.ready();
      assert.deepEqual(await d.ev(`[!!$('.cup-agree'),!!$('.cup-score'),$('.cup-result .cup-large').textContent]`), [false, false, champion], 'nobody is called a friend');
      assert.match(await d.ev(`$('.cup-said').textContent`), /your own link/);
      await d.shot('own-old-link-390');
      for (const p of [a, b, c, d]) clean(p, 'own and returned links');
    },

    async 'the sheet behind "Cups": the bracket so far, and another cup'() {
      const page = await cupOn('pop', { width: 1440, height: 900 });
      for (let i = 0; i < 9; i++) await page.choose(i % 2);
      await page.ev(`$('.cup-more').focus()`);
      await page.press('Enter');
      await page.until(`$('.cup-sheet').open`);
      assert.equal(await page.ev(`$('.cup-more').getAttribute('aria-haspopup')`), 'dialog');
      assert.deepEqual(await page.ev(`$$('.cup-bracket section').map(s=>[s.querySelector('h3').textContent,s.querySelectorAll('li').length,s.querySelectorAll('.chosen').length,s.querySelectorAll('.next').length])`), [['Quarter-final', 4, 1, 1], ['Round of 16', 8, 8, 0]]);
      assert.deepEqual(await page.ev(`[...$('.cup-bracket .next').querySelectorAll('span')].map(n=>n.textContent)`), await page.pair(), 'the match of now is marked');
      for (const [w, h] of SIZES) { await page.size(w, h); await noOverflow(page, `sheet ${w}`); await noCutText(page, `sheet ${w}`); await page.shot(`sheet-${w}x${h}`); }
      await scan(page, 'sheet');
      const before = await page.pair();
      await page.ev(`$$('.cup-sheet .choice-btn')[2].focus()`);
      await page.press('Enter');
      assert.deepEqual(await page.ev(`[document.activeElement.textContent,document.activeElement.getAttribute('aria-pressed'),$('.cup-start').textContent]`), ['8', 'true', 'Draw 8 songs'], 'the size keeps the focus');
      assert.deepEqual(await page.pair(), before, 'and nothing is drawn yet');
      await page.press('Escape');
      await page.until(`!$('.cup-sheet').open`);
      assert.ok(await page.ev(`document.activeElement===$('.cup-more')`), 'back where it was opened');
      assert.equal(await page.played(), 9);
      clean(page, 'sheet');
    },

    async 'Play while the wheel turns: the wheel is at rest and the question is open'() {
      const page = await cupOn('kpop', { width: 1440, height: 900, calm: false });
      await sleep(400);
      const rest = `[$('#hubLabel').textContent,!!$('.lit')]`;
      const atRest = await page.ev(rest);
      for (const brake of [false, true]) {
        await page.tap('#hub'); await page.until(`__rolling()&&$('.lit')`);
        if (brake) { await sleep(500); await page.tap('#hub'); }
        await page.tap('.cup-play', 1);
        await page.until(`__players.some(p=>p.playing)`);
        assert.deepEqual(await page.ev(rest), atRest, 'the wheel shows no answer');
        assert.equal((await page.saved('kpop'))[0].picks, '');
        if (!brake) await page.shot('play-during-wheel-1440');
      }
      // A tap on a choice during the spin: the other one is not marked beside it.
      await page.tap('#hub'); await page.until(`__rolling()`);
      // In one go: the next match is there after 150 ms, and says something else.
      const [now, said] = await page.ev(`($('.cup-pair .cup-sleeve').click(),[${rest},$('.cup [role=status]').textContent])`);
      assert.deepEqual(now, atRest);
      assert.match(said, / stays$/);
      await page.until(`!$('.won')`); await sleep(400);
      await page.tap('#hub'); assert.equal((await page.answer('the wheel still works')).picks.length, 2);
      clean(page, 'play during the wheel');
    },

    async 'the keyboard keeps its place when the screen changes'() {
      const page = await cupOn('bollywood');
      const sleeve = `document.activeElement===$('.cup-pair .cup-sleeve')`;
      await page.finish((i) => i % 2);
      await page.ev(`$('#hub').focus()`);
      await page.press('Enter');
      await page.until(`__shown($('.cup-pair'))`);
      assert.ok(await page.ev(sleeve), '"New cup" on the result leads to the first sleeve');
      assert.equal(await page.ev(`$('.cup').scrollTop`), 0, 'and to the top of the page');
      await page.shot('after-new-cup-390');
      await page.press('Tab');
      assert.ok(await page.ev(`!!document.activeElement.closest('.cup-pair')`), 'and goes on from there');
      await sleep(300);
      await page.choose(0);
      await page.ev(`$('.cup-undo').focus()`);
      await page.press('Enter');
      assert.ok(await page.ev(sleeve), 'the last Undo leads to the choice it gave back');

      const done = createCup(decodeCup((await page.saved('bolly'))[0].cup).cup.entrants.slice(0, 8), [0, 1, 0, 1, 0, 1, 0]);
      const friend = await cupOn('bollywood', {}, `#cup=${encodeCup('song', done)}`);
      await friend.ev(`$('.cup-opening button').focus()`);
      await friend.press('Enter');
      assert.ok(await friend.ev(`document.activeElement.matches('.cup-result h2')`));
      await friend.ev(`$('.cup-actions .pull').focus()`);
      await friend.press('Enter');
      assert.ok(await friend.ev(sleeve), '"Play it yourself" leads to the first sleeve');
      assert.equal(await friend.ev(`$('.cup').scrollTop`), 0);

      // Photos that are slow: the cup says that it is coming, and the keyboard goes on at its first sleeve.
      const late = await open('bollywood/#cup', { before: `const real=window.fetch;window.fetch=async(u,...r)=>{if(/portrait/.test(String(u?.url??u)))await new Promise(go=>{window.__photos=go});return real(u,...r)};` });
      late.store = STORE.bollywood;
      await late.ready();
      await late.draw(16, 1);
      await late.until(`$('#hubLabel').textContent==='Loading'&&/Getting the cup/.test($('.cup-opening').textContent)`, 'it says so');
      assert.equal(await late.ev(`!!$('.cup-pair .photo')`), false, 'no photos yet');
      await late.ev(`__photos()`);
      await late.until(`__shown($('.cup-pair'))&&$('.cup-pair .photo')`, 'the photos are there');
      assert.ok(await late.ev(sleeve), 'the keyboard is in the cup');
      for (const p of [page, friend, late]) clean(p, 'focus');
    },
  };
  for (const side of Object.keys(STORE)) {
    checks[`${side}: a cup of songs and a cup of ${side === 'anime' ? 'titles' : 'artists'} run to the end`] = async () => {
      const page = await cupOn(side, { width: 390, height: 844 });
      await page.finish((i) => i % 2);
      await scan(page, `${side} result`);
      await page.tap('#hub');
      await page.until(`__shown($('.cup-pair'))`);
      await page.draw(32, 1);
      assert.equal(await page.ev(`$('.cup-round').textContent`), 'Round of 32');
      if (side !== 'anime') {
        // Not every artist has a photo: on to a pair where one has.
        await page.until(`$('.cup-pair .photo,.cup-pair .words')`, 'the first pair');
        while (!(await page.ev(`!!$('.cup-pair .photo')`)) && (await page.played()) < 30) await page.choose(0);
        await page.until(`$('.cup-foot .credit a')`, 'a credit beside a photo');
      }
      await noOverflow(page, `${side} artists`); await noCutText(page, `${side} artists`);
      await scan(page, `${side} match`);
      await page.size(320, 640); await noOverflow(page, `${side} artists 320`); await noCutText(page, `${side} artists 320`);
      await page.shot(`${side}-artists`);
      await page.finish((i) => i % 3 % 2);
      for (const [w, h] of SIZES) { await page.size(w, h); await noOverflow(page, `${side} artist result ${w}`); await noCutText(page, `${side} artist result ${w}`); }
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
