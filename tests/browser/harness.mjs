// What the browser parts share: a local server, one headless Chrome, and a clean page for each part.
// No dependency and no internet: YouTube's player and all pictures from other sites are stand-ins.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { picture } from './picture.mjs';
import { atMost } from '../slack.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
/**
 * The parts, shared out over so many machines: [part, ...] for each. Every part is in exactly one share, the same one each
 * time, and the shares take about as long. A part that runs alone keeps all the other pages of its machine waiting.
 */
export function shares(parts, count, jobs = 4) {
  const cost = (part) => (part.seconds ?? 10) * (part.alone ? jobs : 1);
  const all = Array.from({ length: count }, () => ({ cost: 0, parts: [] }));
  for (const part of [...parts].sort((a, b) => cost(b) - cost(a))) {
    const lightest = all.reduce((least, one) => (one.cost < least.cost ? one : least));
    lightest.parts.push(part);
    lightest.cost += cost(part);
  }
  return all.map((one) => one.parts);
}

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SETUP = await readFile(new URL('./page-setup.js', import.meta.url), 'utf8');
const PICTURES = ['i.ytimg.com', 'upload.wikimedia.org', 'thumb.wikimedia.org'];

export const SIDES = [
  { id: 'kpop', storage: 'kpop', noun: 'idol', label: 'K-pop', stats: ['Spotify streams', 'Video views'] },
  { id: 'pop', storage: 'encore', noun: 'artist', label: 'Pop & Latin', stats: ['Spotify streams', 'Video views'] },
  { id: 'anime', storage: 'anime', noun: 'title', label: 'Anime', stats: ['Video views', 'Year'] },
  { id: 'bollywood', storage: 'bolly', noun: 'star', label: 'Bollywood', stats: ['Video views'] },
];
/** The three window sizes at which the player rules are measured. */
export const SIZES = [[1440, 900], [390, 844], [844, 390]];

function said(child, pattern, what) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`${what} did not start in ${atMost(30)} s: ${output.slice(-800)}`)), atMost(30000));
    const read = (data) => { output += data; const match = output.match(pattern); if (match) { clearTimeout(timeout); resolve(match); } };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('error', (error) => { clearTimeout(timeout); reject(new Error(`${what} did not start: ${error.message}`)); });
    child.on('exit', (code) => { clearTimeout(timeout); reject(new Error(`${what} ended with ${code}: ${output.slice(-800)}`)); });
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer().on('error', reject).listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

/** Start `npm start`'s server for the repository, or for a built folder, on a free port. */
export async function startServer(folder) {
  const port = await freePort();
  const script = folder ? [path.join(root, 'tests/browser/serve-folder.mjs'), folder] : [path.join(root, 'scripts/serve.mjs')];
  const child = spawn(process.execPath, script, { cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true });
  await said(child, new RegExp(`http://localhost:${port}`), 'The local server');
  return { origin: `http://localhost:${port}/`, stop: () => child.kill() };
}

export async function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const places = {
    win32: [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).map((dir) => path.join(dir, 'Google/Chrome/Application/chrome.exe')),
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  }[process.platform] ?? ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].flatMap((name) => (process.env.PATH ?? '').split(':').map((dir) => path.join(dir, name)));
  for (const place of places) if (await access(place).then(() => true, () => false)) return place;
  throw new Error('Google Chrome was not found. Set CHROME_PATH to the browser program.');
}

/**
 * Two clicks on what is at this point, made in one call to the page. The game tells a double click by the time between
 * the two; as two messages from here they can be further apart than that on a busy computer.
 */
export const doubleClick = (evaluate, { x, y }) => evaluate(`(() => {
  const node = document.elementFromPoint(${x}, ${y});
  const clicks = [1, 2].map((detail) => new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, pointerType: 'mouse', clientX: ${x}, clientY: ${y}, detail }));
  for (const click of clicks) node.dispatchEvent(click);
})()`);

/** One Chrome for all parts. Each page lives in its own browser context, so no part sees another's storage. */
export async function startChrome(profile) {
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await mkdir(profile, { recursive: true });
  const child = spawn(await findChrome(), ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    // Several pages run side by side; none may be slowed down as "in the background". Containers have a small /dev/shm.
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-dev-shm-usage',
    // A mouse on every computer: the machines of GitHub have none, and there a page would rightly not answer to one.
    '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true });
  const [, endpoint] = await said(child, /DevTools listening on (ws:\/\/\S+)/, 'Chrome');
  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('Chrome closed the connection')); });
  const pending = new Map(), listeners = new Map();
  let serial = 0;
  const fail = (reason) => { for (const task of pending.values()) task.reject(new Error(reason)); pending.clear(); };
  socket.onclose = () => fail('Chrome ended');
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) { listeners.get(message.sessionId)?.(message); return; }
    const task = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) task?.reject(new Error(`${task.method}: ${message.error.message}`)); else task?.resolve(message.result);
  };
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Chrome did not answer in ${atMost(40)} s: ${method}`)); }, atMost(40000));
      const settle = (done) => (value) => { clearTimeout(timer); done(value); };
      pending.set(id, { method, resolve: settle(resolve), reject: settle(reject) });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  return {
    send,
    listen(sessionId, work) { listeners.set(sessionId, work); },
    async stop() {
      const ended = new Promise((resolve) => child.once('exit', resolve));
      if (socket.readyState === WebSocket.OPEN) send('Browser.close').catch(() => {});
      await Promise.race([ended, delay(3000)]);
      child.kill(); socket.close();
      await Promise.race([ended, delay(2000)]);
    },
  };
}

/** A clean visitor: own storage, phone size, reduced motion, and everything a part needs to use and read the page. */
export async function openPage(chrome, { origin, shots, live = false }) {
  const { browserContextId } = await chrome.send('Target.createBrowserContext');
  const newTab = async () => {
    const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
    const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
    return { sessionId, cdp: (method, params) => chrome.send(method, params, sessionId) };
  };
  const { sessionId, cdp } = await newTab();

  const page = { origin, cdp, errors: [], consoleErrors: [], badResponses: [], localAssets: new Set(), strangers: new Set() };
  chrome.listen(sessionId, ({ method, params }) => {
    if (method === 'Runtime.exceptionThrown') page.errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    if (method === 'Log.entryAdded' && params.entry.level === 'error') page.consoleErrors.push({ text: params.entry.text, url: params.entry.url });
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') page.consoleErrors.push({ text: params.args.map((arg) => arg.description ?? arg.value).join(' ') });
    if (method === 'Network.requestWillBeSent') {
      const url = new URL(params.request.url);
      if (/^https?:|^wss?:/.test(url.protocol) && url.origin + '/' !== origin && !PICTURES.includes(url.hostname)) page.strangers.add(url.origin);
    }
    if (method === 'Network.responseReceived') {
      const { status, url } = params.response;
      if (status >= 400) page.badResponses.push([status, url]);
      if (url.startsWith(origin)) page.localAssets.add(url);
    }
    if (method === 'Fetch.requestPaused') answer(params).catch(() => {}); // the page may be gone by now
  });
  // Nothing leaves this computer: pictures are answered here, anything else is refused and counted.
  async function answer({ requestId, request }) {
    const url = new URL(request.url);
    if (!PICTURES.includes(url.hostname)) return cdp('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    return cdp('Fetch.fulfillRequest', {
      requestId, responseCode: 200, body: picture(url).toString('base64'),
      responseHeaders: [{ name: 'Content-Type', value: 'image/png' }, { name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Cache-Control', value: 'max-age=3600' }],
    });
  }
  for (const domain of ['Page', 'Runtime', 'Network', 'Log']) await cdp(`${domain}.enable`);
  // An offline worker of the site would answer from its own store and hide what the page asks for.
  // The worker has its own check: npm run test:offline.
  await cdp('Network.setBypassServiceWorker', { bypass: true });
  if (!live) await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: SETUP });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description || exceptionDetails.text}\n  in ${expression}`);
    return result.value;
  };
  const until = async (expression, wait = 30000) => {
    const timeout = atMost(wait), end = Date.now() + timeout;
    do { if (await evaluate(expression)) return; await delay(40); } while (Date.now() < end);
    throw new Error(`Waited ${timeout / 1000} s for ${expression}\n${JSON.stringify(page.errors)}\n${await evaluate('JSON.stringify({ url: location.href, state: document.readyState, text: document.body?.innerText.slice(0, 1200) })')}`);
  };
  /**
   * What the expression gives at the moment when the condition comes true, both read in the page. For what stands there only a
   * second, as the artist does before the song: a slow computer can need longer than that for the next question from here.
   */
  const caught = (condition, expression) => evaluate(`new Promise((done, fail) => {
    const end = performance.now() + ${atMost(30000)}, look = () => { if (${condition}) done(${expression}); else if (performance.now() > end) fail(new Error('It never came')); else requestAnimationFrame(look); };
    look();
  })`);
  /** What the expression gives this many milliseconds from now. The page keeps the time: an answer may be on its way much longer. */
  const later = (ms, expression) => evaluate(`new Promise((done) => setTimeout(done, ${ms})).then(() => (${expression}))`);
  const size = async ([width, height], mobile = height !== 900 && width < 1000) => {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0))))'); // the page hears of it with the next picture
  };
  const motion = (value) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const mouse = async (point, clickCount = 1) => {
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, button: 'left', clickCount, ...point });
  };
  const key = async (name) => {
    const [code, text] = { Tab: [9], Enter: [13, '\r'], Escape: [27], ' ': [32, ' '], PageUp: [33], PageDown: [34], End: [35], Home: [36], ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40] }[name];
    const params = { key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: code };
    await cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...params });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  };
  const screenshot = async (options) => Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', ...options })).data, 'base64');
  let compare; // an empty page: the game's own content policy allows no data: requests

  Object.assign(page, {
    evaluate, until, caught, later, size, motion, mouse, key, screenshot,
    doubleClick: (point) => doubleClick(evaluate, point),
    navigate: (to) => cdp('Page.navigate', { url: origin + to }),
    text: (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`),
    quietScroll: (expression) => evaluate(`(async () => { ${expression}; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`),
    async shot(name) { await writeFile(path.join(shots, `${name}.png`), await screenshot()); },
    async click(selector) {
      await mouse(await evaluate(`(async () => {
        const node = document.querySelector(${JSON.stringify(selector)});
        node.scrollIntoView({ block: 'center' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        // The hub is a circle that is larger than the window: its word is where a visitor presses.
        const rect = (node.id === 'hub' ? node.firstElementChild : node).getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`));
    },
    /** A key pressed on one element, without the browser's own handling. */
    press: (selector, name) => evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); node.focus(); node.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ${JSON.stringify(name)} })); })()`),
    /** The player as the visitor sees it at the moment playback is asked for, against YouTube's rules. */
    async checkShown(name) {
      const shown = await evaluate('__yt.at(-1).shown');
      assert.ok(shown.width >= 200 && shown.height >= 200, `${name}: player at least 200 x 200, got ${JSON.stringify(shown)}`);
      assert.ok(shown.part > 0.5 && !shown.hidden, `${name}: more than half of the player visible, got ${JSON.stringify(shown)}`);
      assert.ok(shown.covered < 1, `${name}: no header over the player, got ${JSON.stringify(shown)}`);
      assert.deepEqual(shown.front, [], `${name}: nothing over the player, nothing touches it`);
      return `${Math.round(shown.width)}x${Math.round(shown.height)}, ${Math.round(shown.part * 100)} % visible`;
    },
    /** How many pixels in and around the focused element change when it loses the focus. */
    async focusRing() {
      const clip = await evaluate(`(async () => {
        await new Promise(done => setTimeout(done, 200));
        const r = document.activeElement.getBoundingClientRect();
        return { x: r.x + scrollX - 8, y: r.y + scrollY - 8, width: r.width + 16, height: r.height + 16, scale: 1 };
      })()`);
      const on = await screenshot({ clip });
      await evaluate('window.__focused = document.activeElement; __focused.blur()');
      const off = await screenshot({ clip });
      await evaluate('__focused.focus({ focusVisible: true })');
      compare ??= (await newTab()).cdp;
      const { result } = await compare('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
        const [a, b] = await Promise.all(${JSON.stringify([on, off].map((image) => image.toString('base64')))}.map(async (data) => {
          const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
          const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
          const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }));
        let changed = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90) changed++;
        return changed;
      })()` });
      return result.value;
    },
    close: () => chrome.send('Target.disposeBrowserContext', { browserContextId }),
  });
  await size([390, 844]);
  await motion('reduce');
  return page;
}
