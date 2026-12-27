// The companion's controls in a real browser, with the real game and a stand-in for the download:
//   node companion/tests/browser.mjs
// Two companions and two pages work side by side: one goes through every control, the other saves 200 songs.
// PYTHON and CHROME_PATH choose the programs, SHOTS=DIR keeps screenshots, AXE=path/to/axe.min.js adds an accessibility scan.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportAll } from '../../src/progress.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { SHOTS, AXE } = process.env;
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const chromePath = process.env.CHROME_PATH || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || 'google-chrome';
// On GitHub, where CI is set, a wait may take four times as long as here: the same rule as in tests/slack.mjs, which the
// companion's archive of a release does not have.
const atMost = (ms) => ms * (Number(process.env.TIME_FACTOR) || (process.env.CI ? 4 : 1));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const temp = await mkdtemp(path.join(os.tmpdir(), 'companion-check-'));
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const step = (name) => console.log('ok  ', name);
const q = JSON.stringify;

function until(child, stream, pattern) {
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`No answer: ${out}`)), atMost(20000));
    child[stream].on('data', (data) => { out += data; const found = out.match(pattern); if (found) { clearTimeout(timer); resolve(found[0]); } });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Ended with ${code}: ${out}`)); });
    child.on('error', reject);
  });
}


/** A port nobody uses now. */
async function freePort() {
  const server = createServer().listen(0, 'localhost');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const running = [];
/** `pace` is the length of one step of the stand-in's download, in seconds; a song has 40. */
async function startCompanion(name, pace) {
  const port = await freePort();
  const child = spawn(python, [path.join(here, 'serve_fake.py'), String(port), path.join(temp, name)], { windowsHide: true, env: { ...process.env, FAKE_STEP: String(pace) } });
  running.push(child);
  child.stderr.pipe(process.stderr);
  const it = { child, home: `http://localhost:${port}`, said: '', order: (line) => child.stdin.write(`${line}\n`) };
  child.stdout.on('data', (data) => { it.said += data; });
  it.link = await until(child, 'stdout', /http:\S+/);
  return it;
}

let serial = 0, socket;
const waiting = new Map(), bad = [];
const refusals = new Set(); // the pages where some requests are meant to be refused just now
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { waiting.set(++serial, { resolve, reject }); socket.send(JSON.stringify({ id: serial, method, params, sessionId })); });
async function startChrome() {
  const chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--remote-debugging-port=0', `--user-data-dir=${path.join(temp, 'profile')}`, 'about:blank'], { windowsHide: true });
  socket = new WebSocket((await until(chrome, 'stderr', /ws:\/\/\S+/)));
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data);
    if (id) { const task = waiting.get(id); waiting.delete(id); if (error) task.reject(new Error(error.message)); else task.resolve(result); }
    if (method === 'Runtime.exceptionThrown') bad.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === 'Log.entryAdded' && params.entry.level === 'error' && !refusals.has(sessionId) && !/ytimg|wikimedia/.test(params.entry.url ?? '')) bad.push(`${params.entry.text} ${params.entry.url ?? ''}`);
  };
  return chrome;
}

/** For the page: does a name in this button run to a second line? No box shows it, a squeezed button only breaks its words. */
const twoLines = `(button) => {
  const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT), line = document.createRange();
  while (texts.nextNode()) {
    line.selectNodeContents(texts.currentNode);
    const tops = [...line.getClientRects()].filter((box) => box.width > 1).map((box) => box.top);
    if (Math.max(...tops) - Math.min(...tops) > 4) return true;
  }
  return false;
}`;
const READY = '!!document.querySelector("#openSaved")?.dataset.look';
async function openPage() {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true }); // a tab behind another one is never drawn
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  for (const domain of ['Page', 'Runtime', 'Log', 'DOM']) await cdp(`${domain}.enable`);
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // YouTube's player is replaced, and every update from the companion is timed, layout included.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.YT = { Player: class { constructor(mount, options) { const frame = document.createElement('iframe'); frame.title = 'Video'; mount.replaceWith(frame); setTimeout(() => options.events.onReady({ target: this })); } playVideo() {} pauseVideo() {} stopVideo() {} destroy() {} getPlayerState() { return 1; } } };
    window.__csp = []; document.addEventListener('securitypolicyviolation', (event) => __csp.push(event.effectiveDirective + ' ' + event.blockedURI));
    window.__updates = [];
    const tell = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function (event) {
      if (!(event instanceof MessageEvent)) return tell.call(this, event);
      const start = performance.now(), result = tell.call(this, event); document.body.getBoundingClientRect(); __updates.push(performance.now() - start);
      return result;
    };
    window.__proof = () => ({ 'X-Bias-Session': localStorage.getItem('bias-roulette.companion.session') });` });
  const ev = async (expression) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  in ${expression}`);
    return result.value;
  };
  const wait = async (expression, ms = 20000) => {
    for (const end = Date.now() + atMost(ms); Date.now() < end; await sleep(50)) if (await ev(expression).catch(() => false)) return;
    throw new Error(`Waited in vain for ${expression}\n  the focus is on ${await ev('document.activeElement?.outerHTML.slice(0, 160)')}, the control says ${await ev('document.querySelector("#openSaved")?.title')}`);
  };
  const go = async (url, ready = READY) => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url }); await wait(ready); };
  const width = (w, h = 844) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const press = async (key, code = key) => {
    const text = { Enter: '\r', Space: ' ' }[code];
    const vk = { Enter: 13, Space: 32, Tab: 9, Escape: 27 }[code];
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, ...(type === 'keyDown' && text ? { text } : {}) });
  };
  const enter = async (selector) => { await ev(`document.querySelector(${q(selector)}).focus()`); await press('Enter'); };
  const click = async (selector) => {
    const [x, y] = await ev(`(() => { const box = document.querySelector(${q(selector)}).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  /** What the page shows next is drawn: the game has heard of the last scrolling. */
  const frame = () => ev('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))');
  const shot = async (name, selector) => {
    if (!SHOTS) return;
    if (selector) await ev(`document.querySelector(${q(selector)}).scrollIntoView({ block: 'start', behavior: 'instant' })`);
    await sleep(250);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const text = (selector) => ev(`document.querySelector(${q(selector)})?.textContent`);
  const fits = async (name) => assert.deepEqual(await ev(`[
    ...(document.documentElement.scrollWidth > innerWidth ? ['the page'] : []),
    ...[...document.querySelectorAll('.co-panel *, .co-now *, .co-bulk *, .co-top > *')].filter((node) => node.checkVisibility() && node.getBoundingClientRect().right > innerWidth + 1).map((node) => node.outerHTML.slice(0, 120)),
    ...[...document.querySelectorAll('.co-panel button, .co-panel label, .co-now button, .co-bulk button')].filter((node) => node.checkVisibility() && (${twoLines})(node)).map((node) => 'on two lines: ' + node.textContent),
    ...[...document.querySelectorAll('.co-panel button, .co-now button, .co-bulk button')].filter((node) => node.checkVisibility() && [...node.parentNode.children].some((other) => { if (other === node || !other.checkVisibility()) return false; const a = node.getBoundingClientRect(), b = other.getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1; })).map((node) => 'covered: ' + node.textContent)]`), [], `${name}: something sticks out, breaks or is covered`);
  const axe = async (name) => {
    if (!AXE) return;
    await ev(await readFile(AXE, 'utf8') + ';0');
    const found = await ev(`(async () => {
      const include = ['.co-panel[open]', '.co-now', '.co-status', '.co-bulk'].filter((one) => document.querySelector(one)?.checkVisibility());
      return (await axe.run({ include: include.map((one) => [one]) })).violations.map((one) => one.impact + ' ' + one.id + ' ' + one.nodes[0].html.slice(0, 160));
    })()`);
    assert.deepEqual(found, [], `${name}: axe`);
  };
  const sizes = async (name, selector) => { for (const [w, h] of [[320, 700], [390, 844], [768, 1024], [1440, 900]]) { await width(w, h); await sleep(150); await fits(`${name} at ${w}`); if (w !== 768) await shot(`${name}-${w}`, selector); } };
  const focused = (pattern, name) => wait(`${pattern}.test(document.activeElement.textContent.trim())`, 4000).catch(async () => assert.fail(`${name}: the focus is on ${await ev('document.activeElement.outerHTML.slice(0, 160)')}`));
  const sheet = async () => { if (!await ev('document.querySelector("#saved").open')) await enter('#openSaved'); await wait('document.querySelector("#saved").open'); };
  const refused = (yes) => { if (yes) refusals.add(sessionId); else refusals.delete(sessionId); };
  const close = () => send('Target.closeTarget', { targetId });
  return { close, refused, cdp, ev, wait, go, width, press, enter, click, frame, shot, text, fits, axe, sizes, focused, sheet };
}

const HOLD = '#saved .co-notice:has(.co-main)', SAY = '#saved .co-body > .co-say', SEARCH = '#saved input[type=search]';
const button = (label) => `[...document.querySelectorAll('#saved .co-btn')].find((one) => one.textContent.startsWith(${q(label)}) && one.checkVisibility())`;

/** Does the control share the header's row with the game's own buttons, on every side and at every width? */
async function checkHeader(home, state, words) {
  // Three pages at a time: each keeps a connection open, and a browser opens at most six to one server.
  await Promise.all([['/', '/kpop/'], ['/pop/'], ['/anime/', '/bollywood/']].map(async (places) => {
    const page = await openPage();
    for (const place of places) await checkPlace(page, home, place, state, words);
    await page.close();
  }));
}
async function checkPlace(page, home, place, state, words) {
  await page.width(390);
  await page.go(home + place);
  await page.ev('document.fonts.ready.then(() => 0)');
  {
    for (const [w, h] of [[320, 700], [360, 740], [390, 844], [600, 900], [768, 1024], [821, 1000], [824, 800], [1050, 800], [1056, 800], [1080, 800], [1120, 800], [1440, 900], [844, 390], [667, 375], [568, 320]]) {
      await page.width(w, h);
      await page.frame(); await page.frame(); // the game sets its zoom, then the control measures
      const found = await page.ev(`(() => {
        const control = document.querySelector('#openSaved'), header = control.parentNode, mine = control.getBoundingClientRect(), wrong = [];
        for (const one of header.children) {
          const box = one.getBoundingClientRect();
          if (!box.width) continue;
          if (box.left < 0 || box.right > innerWidth + 1) wrong.push('outside: ' + one.className + ', ' + Math.round(box.left) + ' to ' + Math.round(box.right) + ', room ' + header.dataset.coRoom);
          for (const button of one.querySelectorAll('button')) { const inner = button.getBoundingClientRect(); if (inner.width && (inner.left < box.left - 1 || inner.right > box.right + 1)) wrong.push('out of its group: ' + button.textContent.trim()); }
          if (one !== control && box.left < mine.right && mine.left < box.right && box.top < mine.bottom && mine.top < box.bottom) wrong.push('covered: ' + one.className);
        }
        for (const button of header.querySelectorAll('button, a, summary')) if (!button.closest('dialog') && (${twoLines})(button)) wrong.push('on two lines: ' + button.textContent.trim());
        if (Math.min(mine.width, mine.height) < 38) wrong.push('too small to touch: ' + mine.width + ' x ' + mine.height);
        if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page scrolls sideways');
        const title = document.querySelector('.home-text h1');
        if (title) {
          const range = document.createRange(), row = header.getBoundingClientRect();
          range.selectNodeContents(title);
          const letters = range.getBoundingClientRect(), quarter = letters.height / 4; // a line is higher than its letters
          if (letters.right > row.left - 8 && letters.left < row.right && letters.top + quarter < row.bottom && row.top < letters.bottom - quarter) wrong.push('the header is on the title');
        }
        const high = header.offsetHeight;
        control.style.display = 'none';
        if (header.offsetHeight < high) wrong.push('the header grew from ' + header.offsetHeight + ' to ' + high);
        control.style.display = '';
        return { wrong, modes: header.querySelectorAll('.toggle button').length, words: control.querySelector('.co-words').textContent, name: control.getAttribute('aria-label') };
      })()`);
      const where = `${state}, ${place} at ${w} with ${found.modes} modes`;
      assert.deepEqual(found.wrong, [], where);
      assert.match(found.name, words, where);
      // On the smallest phone, held sideways, the four modes leave room for the icon and its filling only.
      if (state !== 'idle' && !(w === 568 && found.modes === 4)) assert.ok(found.words, `${where}: the control says nothing`);
      if (state !== 'idle' && w === 1440) assert.match(found.words, words, where);
    }
  }
}

// ---------- every control ----------
async function controls(companion) {
  const page = await openPage(), { ev, wait, go, width, press, enter, click, frame, shot, text, axe, sizes, focused, sheet, cdp } = page, HOME = companion.home;
  const look = (name) => `document.querySelector("#openSaved").dataset.look === ${q(name)}`;
  const idle = async (name) => { for (const [w, h] of [[390, 844], [844, 390], [1080, 800], [1440, 900]]) { await width(w, h); await shot(`${name}-${w}`); } };

  // The progress section appears only when the public site can give a progress file.
  const importShown = async (order) => {
    companion.said = '';
    companion.order(order);
    for (let tries = 0; !/exports (True|False)/.test(companion.said); tries++) { assert.ok(tries < atMost(200), `no answer to ${order}`); await sleep(50); }
    await go(`${HOME}/kpop/#top100`);
    await sheet();
    await wait(`${button('Saved ')} !== undefined`);
    return ev('document.querySelector("label[for=coProgress]").checkVisibility() || /progress/i.test(document.querySelector("#saved").innerText)');
  };

  // ---------- the control, before anything is saved ----------
  await width(390);
  // An address from yesterday, without the link: the game is there, and the page says what is missing.
  page.refused(true);
  const without = async (name) => {
    await wait('document.querySelector("#openSaved").title === "No access"');
    await sheet();
    await wait('[...document.querySelectorAll("#saved .co-notice p")].some((one) => one.checkVisibility() && /Open the link/.test(one.textContent))');
    await sizes(name); await axe(name); await width(390);
  };
  await go(`${HOME}/kpop/#collection`);
  await without('no-access');
  assert.deepEqual(await ev('[...document.querySelectorAll("#saved button, #saved input, .co-bulk")].filter((one) => one.checkVisibility()).map((one) => one.textContent)'), ['Close'], 'nothing that cannot work');
  await ev('localStorage.setItem("bias-roulette.companion.session", "of an earlier start")');
  await go(`${HOME}/kpop/`);
  await without('no-access-any-more');
  // The link opened in another tab is enough: this page asks again by itself.
  const tab = await openPage();
  await tab.go(companion.link);
  assert.equal(await tab.ev('location.href'), `${HOME}/`, 'the key does not stay in the address');
  await tab.close();
  await wait('document.querySelector("#openSaved").title === "Saved songs" && !document.querySelector("#saved .co-notice").checkVisibility()');
  page.refused(false);
  step('without the link the game is there and says what is missing, and the link gives access to the open pages too');
  await go(companion.link);
  assert.equal(await ev('location.href'), `${HOME}/`);
  await checkHeader(HOME, 'idle', /^Saved songs$/);
  await go(`${HOME}/`); await idle('control-home-idle');
  await sheet(); await sizes('sheet-empty'); await axe('home');
  await press('Escape');
  assert.equal(await ev('document.querySelector("#saved").open'), false);
  assert.equal(await ev('document.activeElement.id'), 'openSaved', 'closing gives the focus back to the control');
  await go(`${HOME}/kpop/`); await idle('control-idle'); await axe('control');
  step('the control fits beside the game\'s buttons on all five pages, 320 to 1440 px, and opens the sheet');

  // ---------- one song, by keyboard ----------
  await width(390);
  await go(`${HOME}/kpop/#top100`);
  await wait('document.querySelectorAll("#chart .row").length > 90');
  await ev('document.querySelector("#chart .row").click()');
  await wait('!!document.querySelector(".co-now .co-main")');
  assert.equal(await ev('(() => { const a = document.querySelector("#tPlayer").getBoundingClientRect(), b = document.querySelector(".co-now").getBoundingClientRect(); return b.top >= a.bottom; })()'), true, 'the controls are under the player');
  await enter('.co-now .co-main');
  await focused('/^(Save song|In the queue)$/', 'after Save song');
  await wait('document.querySelector(".co-now .co-row")?.dataset.status === "running"');
  await enter('.co-now .co-actions .co-btn');
  await wait('document.querySelector(".co-now .co-row").dataset.status === "paused"');
  await focused('/^Resume$/', 'after Pause');
  assert.equal(await ev('document.querySelector("#openSaved").title'), 'Paused · 1 left');
  await width(390); await frame(); await frame();
  assert.deepEqual(await ev(`['#tPlayer', '.co-save', '.co-now .co-name'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().left))`), [0, 24, 24], 'the player has the width of the phone, the words under it start with the title');
  await sizes('player-paused', '.co-now');
  await press('Enter');
  await wait('document.querySelector(".co-now .co-row").dataset.status === "done"');
  assert.equal(await text('.co-now .co-save'), 'Saved');
  assert.match(await text('.co-now .co-text'), /^Saved · M4A · /);
  await enter('.co-now .co-actions .co-btn');
  await sleep(300);
  assert.match(companion.said, /shown .*\.m4a/);
  await sizes('player-saved', '.co-now'); await axe('player');
  // The control and the header around it never lie over the video, wherever the page is scrolled to.
  for (const [w, h] of [[390, 844], [1440, 900], [844, 390]]) {
    await width(w, h); await sleep(200);
    const top = await ev('document.querySelector("#tPlayer").getBoundingClientRect().top + document.querySelector("#top100").scrollTop');
    for (let y = top - 260; y < top + 420; y += 40) {
      await ev(`document.querySelector('#top100').scrollTo({ top: ${y}, behavior: 'instant' })`); await frame();
      const [covers, where] = await ev(`(() => {
        const whole = document.querySelector('#tPlayer iframe').getBoundingClientRect(), box = document.querySelector('#top100').getBoundingClientRect();
        const video = { left: whole.left, right: whole.right, top: Math.max(whole.top, box.top), bottom: Math.min(whole.bottom, box.bottom) }; // what the box it scrolls in shows of it
        const one = document.querySelector('#openSaved').getBoundingClientRect(), header = document.querySelector('.top');
        return [one.left < video.right && video.left < one.right && one.top < video.bottom && video.top < one.bottom, JSON.stringify([document.querySelector('#top100').scrollTop, header.className, header.getBoundingClientRect(), one, video])];
      })()`);
      assert.equal(covers, false, `${w} x ${h}: the control covers the video at ${where}`);
    }
  }
  step('one song: save, pause, resume, show in folder, with the keyboard only, and nothing lies over the video');

  // ---------- a cup (a stand-in event, with the same detail as the game's) ----------
  await width(390);
  await ev(`window.__ids = fetch('data/data.json').then((r) => r.json()).then((data) => data.songs.map((song) => song.id))`);
  await ev(`__ids.then((ids) => document.querySelector('#tStats').parentNode.dispatchEvent(new CustomEvent('bias:songs', { bubbles: true, detail: { ids: ids.slice(200, 216) } })))`);
  await wait('document.querySelector(".watch-text .co-bulk .co-main")?.textContent === "Save these 16 songs"');
  assert.equal(await text('.watch-text .co-about'), 'about 64 MB');
  assert.equal(await ev('document.querySelector(".watch-text .co-bulk .co-link").checkVisibility()'), false);
  await sizes('cup', '.watch-text .co-bulk');
  await enter('.watch-text .co-bulk .co-main');
  await wait('/16 songs added/.test(document.querySelector(".watch-text .co-bulk .co-say").textContent)');
  await focused('/^Save these 16 songs$/', 'after Save these 16 songs');
  await wait('/^Saving 1 of 16$/.test(document.querySelector("#openSaved").title)');
  await wait('/^Saving \\d+ of 16$/.test(document.querySelector(".co-now .co-link").textContent)');
  await enter('.watch-text .co-bulk .co-link');
  await wait('document.querySelector("#saved").open && document.querySelectorAll("#saved .co-row[data-status=queued]").length > 5');
  await press('Escape');
  step('a cup: 16 songs in one click, and the way to the queue');

  // ---------- from anywhere ----------
  await width(1440, 900);
  await ev('document.querySelector("#top100").scrollTo({ top: 1e6, behavior: "instant" })'); await sleep(300);
  const deep = await ev('document.querySelector("#top100").scrollTop');
  assert.ok(deep > 1000 && await ev('(() => { const box = document.querySelector("#openSaved").getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; })()'), 'the control is on the screen at the end of the page');
  await click('#openSaved');
  await wait('document.querySelector("#saved").open');
  assert.deepEqual(await ev('[document.querySelector("#top100").scrollTop, document.querySelector("#saved").contains(document.activeElement), document.activeElement.textContent]'), [deep, true, 'Close'], 'the sheet opens in place');
  await press('Escape');
  assert.equal(await ev('document.querySelector("#top100").scrollTop'), deep);
  await width(390, 480);
  await go(`${HOME}/`);
  await ev('scrollTo({ top: document.body.scrollHeight, behavior: "instant" })'); await sleep(200);
  assert.equal(await ev('document.querySelector("#openSaved").getBoundingClientRect().top >= 0'), true, 'also on the home page');
  assert.match(await ev('document.querySelector("#openSaved").title'), /^Saving \d+ of 16$/, 'the numbers are the same on every page');
  await ev('scrollTo({ top: 0, behavior: "instant" })'); await idle('control-home-saving');
  await go(`${HOME}/kpop/#top100`); await idle('control-saving'); await axe('control while saving');
  step('the queue opens in place, from the end of a long page and from the home page');

  // ---------- order, hold ----------
  await sheet();
  const queued = (n) => `[...document.querySelectorAll("#saved .co-row[data-status=queued]")].at(${n})`;
  await ev(`window.__moved = ${queued(-1)}; window.__name = __moved.querySelector('b').textContent; __moved.querySelector('.co-first').focus()`);
  await press('Enter');
  await wait('__moved === document.querySelector("#saved .co-row[data-status=queued]")');
  assert.equal(await ev('__moved.contains(document.activeElement)'), true, 'the focus moves with the song');
  await ev(`${button('Pause all')}.focus()`); await press('Enter');
  await wait(`document.querySelector(${q(HOLD)})?.checkVisibility()`);
  await focused('/^Continue$/', 'after Pause all');
  await press('Enter');
  await wait(`!document.querySelector(${q(HOLD)}).checkVisibility()`);
  await focused('/^Pause all$/', 'after Continue');
  companion.order('limit');
  await wait(`document.querySelector(${q(HOLD)}).checkVisibility()`);
  await wait('!document.querySelector("#saved .co-row[data-status=running]")');
  assert.match(await text(`${HOLD} p`), /in about an hour\. On hold since \d+[:.]\d\d/);
  await sizes('sheet-hold'); await axe('hold');
  await press('Escape');
  assert.match(await ev('document.querySelector("#openSaved").title'), /^On hold · \d+ left$/);
  await checkHeader(HOME, 'on hold', /^On hold · \d+ left/);
  await go(`${HOME}/`); await idle('control-home-hold');
  await go(`${HOME}/kpop/#top100`); await idle('control-hold'); await axe('control on hold');
  await sheet();
  await wait(`document.querySelector(${q(HOLD)}).checkVisibility()`);
  await enter(`${HOLD} .co-btn`);
  await wait(`!document.querySelector(${q(HOLD)}).checkVisibility() && document.querySelectorAll("#saved .co-row[data-status=running]").length === 2`);
  await sizes('sheet-queue');
  companion.order('lock');
  await wait(`/Another program holds/.test(document.querySelector(${q(`${HOLD} p`)}).textContent) && document.querySelectorAll("#saved .co-row[data-status=running]").length === 2`);
  await wait('[...document.querySelectorAll("#saved .co-row[data-status=running] .co-text")].every((node) => node.textContent === "Waiting for the list of songs")');
  page.refused(true);
  await enter(`${HOLD} .co-btn`);
  await wait(`/Another program holds.*then try again/.test(document.querySelector(${q(SAY)}).textContent)`);
  await sizes('locked'); await axe('locked');
  companion.order('unlock');
  await wait('!document.querySelector("#saved .co-row[data-status=running]")');
  assert.equal(await ev(`document.querySelector(${q(HOLD)}).checkVisibility()`), true, 'the queue waits for the user');
  page.refused(false);
  await enter(`${HOLD} .co-btn`);
  await wait(`!document.querySelector(${q(HOLD)}).checkVisibility()`);
  await press('Escape');
  await go(`${HOME}/kpop/#top100`);
  await wait(look('saved'), 60000);
  assert.equal(await ev('document.querySelector("#openSaved").title'), '16 saved', 'the result stays until the user looked at it');
  assert.equal(await text('.co-spoken'), 'Saved songs: 16 saved');
  await idle('control-saved');
  await sheet();
  await wait(`${button('Saved 17')} !== undefined`);
  await wait(look('idle'));
  await go(`${HOME}/pop/`);
  assert.equal(await ev(look('idle')), true, 'and it was seen on every page');
  step('order changes, YouTube\'s limit or a locked list holds the queue, Continue goes on, the focus stays');

  // ---------- history ----------
  await go(`${HOME}/kpop/#top100`);
  await sheet();
  await wait('document.querySelectorAll("#saved .co-row[data-status=done]").length === 10');
  await ev(`${button('Show more')}.focus()`); await press('Enter');
  await wait('document.querySelectorAll("#saved .co-row[data-status=done]").length === 17');
  await focused('/^Show in folder$/', 'after Show more');
  assert.equal(await ev('[...document.querySelectorAll("#saved .co-row")].indexOf(document.activeElement.closest(".co-row"))'), 10, 'the first new song has the focus');
  const NAME = await ev(`__ids = fetch('data/data.json').then((r) => r.json()).then((data) => data.songs), __ids.then((all) => all[205].t)`);
  await ev(`(() => { const box = document.querySelector(${q(SEARCH)}); box.value = ${q(NAME.toUpperCase())}; box.dispatchEvent(new Event('input')); })()`);
  await wait(`document.querySelectorAll("#saved .co-row").length < 17 && [...document.querySelectorAll("#saved .co-row b")].some((b) => b.textContent === ${q(NAME)})`);
  await sizes('history');
  step('the history is searched');

  // ---------- progress from the public site, then the Collection ----------
  const ids = await ev('__ids.then((all) => all.map((song) => song.id))');
  assert.equal(await importShown('no export'), false, 'no progress section while no visitor can get the file');
  await sizes('no-export', '#saved .co-body > section:last-of-type'); await axe('no export');
  assert.equal(await importShown('export'), true, 'the progress section is there when the public site exports');
  await sizes('export', '#saved .co-body > section:nth-last-of-type(2)'); await axe('export');
  const file = path.join(temp, 'progress.json');
  // Written by the game's own export, from what a visitor of the public site has in the browser.
  const there = { 'kpop.collection.v1': JSON.stringify({ a: ['IU'], s: ids.slice(0, 200) }), 'encore.collection.v1': JSON.stringify({ a: [], s: ['kJQP7kiw5Fk'] }) };
  const exported = exportAll({ storage: { getItem: (key) => there[key] ?? null } });
  await writeFile(file, exported);
  await writeFile(path.join(temp, 'other.json'), '{"hello": 1}');
  await writeFile(path.join(temp, 'newer.json'), JSON.stringify({ ...JSON.parse(exported), format: 2 }));
  const pick = async (name) => {
    const { root } = await cdp('DOM.getDocument');
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#coProgress' });
    await cdp('DOM.setFileInputFiles', { nodeId, files: [name] });
  };
  // A refusal gives the game's own reason.
  const says = (pattern) => wait(`${pattern}.test(document.querySelector(${q(SAY)})?.textContent)`);
  await pick(path.join(temp, 'other.json'));
  await says(/This is not a Bias Roulette backup/);
  await pick(path.join(temp, 'newer.json'));
  await says(/comes from a newer version of the game\. Update this one first/);
  await sizes('refused');
  await ev('Storage.prototype.setItem = () => { throw new Error("full"); }');
  await pick(file);
  await says(/not enough space in this browser/);
  await go(`${HOME}/kpop/#top100`);
  await sheet();
  await pick(file);
  await says(/Your progress was added, with \d+ songs new here/);
  assert.equal(await ev('document.querySelector("#saved").open'), true, 'the sheet is open again to say so');
  await wait('document.querySelector("#saved .co-bulk .co-main")?.textContent === "Save all 201 songs"');
  await sizes('collection', '#saved .co-body > section:nth-last-of-type(3)');
  await pick(file);
  await says(/No new songs in it/);
  await wait('document.querySelector("#saved .co-bulk .co-main")?.textContent === "Save all 201 songs"'); // the same file twice changes nothing
  await go(`${HOME}/kpop/#roulette`);
  // The game listens to this button once its songs are read, which can be later than the companion's control.
  await wait('(() => { document.querySelector("#tab-collection").click(); return !document.querySelector("#collection").hidden; })()');
  await wait('document.querySelector("#collection .co-bulk .co-main")?.textContent === "Save your 200 songs"');
  await sizes('collection'); await axe('the Collection');
  await width(390);
  await ev('document.querySelector("#collection [data-show=s]").click()');
  await wait('!!document.querySelector("#colWon .card-open")');
  await ev('document.querySelector("#colWon .card-open").click()');
  await wait('document.querySelector("#colItem .co-now")?.checkVisibility()');
  assert.equal(await ev('document.querySelector("#collection .co-bulk").checkVisibility()'), false, 'one open card has the page for itself');
  await sizes('collection-card', '#colItem .co-now'); await axe('a card in the Collection');
  await ev('document.querySelector("#colBack").click()');
  assert.deepEqual(await ev('[".co-now", ".co-bulk"].map((one) => document.querySelector("#collection " + one).checkVisibility())'), [false, true], 'back to all cards');
  step('progress comes in from a file, and the Collection offers its songs');

  // ---------- another page on this computer ----------
  const queue = () => ev(`fetch('/_companion/state', { headers: __proof() }).then((r) => r.json()).then(({ open, saved, unsaved }) => ({ open, saved, unsaved }))`);
  const before = await queue();
  assert.deepEqual(await ev('__csp'), []);
  assert.deepEqual(bad, []);
  page.refused(true);
  const heard = []; // all that a browser tells another program on localhost
  const other = createServer((request, response) => { heard.push(request.url + JSON.stringify(request.headers)); response.setHeader('Content-Type', 'text/html'); response.setHeader('Set-Cookie', 'prefs={"theme":"dark"}; Path=/'); response.end('<!doctype html><title>Another page</title>'); }).listen(0, 'localhost');
  await once(other, 'listening');
  const proof = await ev('__proof()["X-Bias-Session"]'), theirs = `http://localhost:${other.address().port}/`;
  assert.ok(proof.length > 40);
  // From the companion's own page, so that the browser says where it comes from too.
  await ev(`setTimeout(() => location.assign('${theirs}')), 0`);
  await wait('document.title === "Another page"');
  assert.equal(await ev('localStorage.length'), 0, 'the storage of another port is another one');
  const tries = await ev(`(async () => {
    const jobs = '${HOME}/_companion/jobs', body = JSON.stringify({ ids: ${JSON.stringify(ids.slice(300, 302))} }), out = [];
    const attempt = async (options, url = jobs) => { try { const r = await fetch(url, options); out.push(r.type + ' ' + r.status); } catch { out.push('refused'); } };
    await attempt({ method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Bias-Companion': '1' }, body });
    await attempt({ method: 'POST', credentials: 'include', mode: 'no-cors', body });
    await attempt({ credentials: 'include' }, '${HOME}/_companion/state');
    const frame = Object.assign(document.createElement('iframe'), { src: '${HOME}/' });
    const loaded = new Promise((resolve) => { frame.onload = resolve; }); document.body.append(frame); await loaded;
    try { out.push(frame.contentDocument ? 'readable' : 'closed'); } catch { out.push('closed'); }
    return out;
  })()`);
  assert.deepEqual(tries, ['refused', 'refused', 'refused', 'closed']);
  other.close();
  assert.ok(heard.length > 0 && !heard.some((one) => one.includes(proof) || one.includes(new URL(companion.link).searchParams.get('key'))), 'the other program hears neither the proof nor the key');
  // With all it heard it can forge every header but the one that counts.
  const { cookie = '' } = JSON.parse(heard.at(-1).slice(heard.at(-1).indexOf('{')));
  for (const [name, options] of [['state', {}], ['queue/pause', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'X-Bias-Companion': '1', Origin: HOME } }]]) {
    assert.equal((await fetch(`${HOME}/_companion/${name}`, { ...options, headers: { ...options.headers, cookie } })).status, 401, name);
  }
  page.refused(false);
  await go(`${HOME}/`);
  assert.deepEqual(await queue(), before, 'nothing was queued');
  step('a page on another port can neither queue nor read anything, and its server learns nothing that would let it');
}

// ---------- a long queue ----------
async function longQueue(companion) {
  const page = await openPage(), { ev, wait, go, width, press, shot, axe, focused, sheet } = page;
  await width(1440, 900);
  await go(companion.link);
  await go(`${companion.home}/kpop/#top100`);
  const add = (from, to) => ev(`fetch('data/data.json').then((r) => r.json()).then((data) => fetch('/_companion/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bias-Companion': '1', ...__proof() }, body: JSON.stringify({ ids: data.songs.slice(${from}, ${to}).map((song) => song.id) }) })).then((r) => r.status)`);
  assert.equal(await add(300, 340), 200);
  await sheet();
  await wait('document.querySelectorAll("#saved .co-row[data-status=queued], #saved .co-row[data-status=running]").length === 30');
  await ev(`${button('Show more')}.focus()`); await press('Enter');
  await focused('/^(Pause|Cancel)$/', 'after Show more');
  const cancelAll = async (when) => {
    await ev(`${button('Cancel all')}.focus()`); await press('Enter');
    await focused('/^Really cancel \\d+ songs\\?$/', `after the first Cancel all ${when}`);
    await press('Enter');
    await wait(`!${button('Queue')} && !${button('Really')}`);
    await focused('/^Not saved \\d+$/', `after Cancel all ${when}`);
  };
  // On hold no song has to stop first, so the whole queue leaves in one update, before the page has read any history.
  await ev(`${button('Pause all')}.focus()`); await press('Enter');
  await wait('!!document.querySelector("#saved .co-row") && !document.querySelector("#saved .co-row[data-status=running]")');
  await cancelAll('on hold');
  assert.equal(await add(300, 340), 200);
  await ev(`fetch('/_companion/queue/continue', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bias-Companion': '1', ...__proof() }, body: '{}' }).then((r) => r.status)`);
  await wait('document.querySelectorAll("#saved .co-row[data-status=running]").length === 2');
  await cancelAll('while two songs are saved');
  await press('Escape');
  step('a long queue: Show more and Cancel all keep the keyboard\'s place');

  assert.equal(await add(0, 200), 200);
  await checkHeader(companion.home, 'saving', /^Saving \d+ of 200/);
  step('the control fits with long numbers too');
  await width(1440, 900);
  await go(`${companion.home}/kpop/#top100`);
  companion.order('fast');
  await sheet();
  await ev('__updates.length = 0');
  const started = Date.now();
  await sleep(1500);
  await shot('sheet-long-1440'); await axe('long queue');
  await wait('fetch("/_companion/state", { headers: __proof() }).then((r) => r.json()).then((state) => !state.open)', 300000);
  const updates = (await ev('__updates')).sort((a, b) => a - b);
  console.log(`     ${updates.length} updates in ${Math.round((Date.now() - started) / 1000)} s: median ${updates[updates.length >> 1].toFixed(1)} ms, slowest ${updates.at(-1).toFixed(1)} ms`);
  assert.ok(updates.at(-1) < atMost(100), `an update takes less than 100 ms, not ${updates.at(-1)}`);
  const { saved, failed } = await ev(`fetch('/_companion/state', { headers: __proof() }).then((r) => r.json())`);
  assert.deepEqual([saved, failed], [200, 0]);
  step('200 songs are saved, each update takes under 100 ms');

  // ---------- the companion stops ----------
  page.refused(true);
  await press('Escape');
  companion.child.stdin.end();
  await wait('document.querySelector("#openSaved").title === "Not running"');
  await sheet();
  await wait('[...document.querySelectorAll("#saved .co-notice p")].some((one) => one.checkVisibility() && /does not answer/.test(one.textContent))');
  await shot('stopped-1440');
  step('a page whose companion stopped says so, and how to go on');
}

let chrome;
try {
  // The long queue is slow until its page says "fast": no song may be saved before Cancel all, however slow the browser is.
  const [first, second] = await Promise.all([startCompanion('songs', 0.08), startCompanion('many', 0.2)]);
  chrome = await startChrome();
  await Promise.all([controls(first), longQueue(second)]);
  assert.deepEqual(bad, []);
  console.log('Companion browser check passed.');
} finally {
  chrome?.kill();
  for (const child of running) child.stdin.end();
  await sleep(1500);
  for (const child of running) child.kill();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
process.exit(process.exitCode ?? 0);
