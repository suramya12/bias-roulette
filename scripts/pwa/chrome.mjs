// A headless Chrome with its own profile folder and port, driven over its debugging protocol. No dependency.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { atMost } from '../../tests/slack.mjs';

const PLACES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
];
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function launch() {
  const program = process.env.CHROME_PATH || PLACES.find((place) => existsSync(place));
  if (!program) throw new Error('Google Chrome was not found. Set CHROME_PATH to its program file.');
  const profile = await mkdtemp(path.join(tmpdir(), 'bias-chrome-'));
  const child = spawn(program, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true });
  const gone = new Promise((resolve) => { child.once('exit', resolve); });
  const address = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`Chrome did not start: ${output}`)), atMost(30_000));
    child.once('error', reject);
    child.stderr.on('data', (data) => {
      output += data;
      const match = output.match(/DevTools listening on (ws:\S+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let serial = 0;
  const waiting = new Map(), listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data), task = waiting.get(message.id);
    if (!task) { for (const listen of listeners) listen(message); return; }
    waiting.delete(message.id);
    clearTimeout(task.timer);
    if (message.error) task.reject(new Error(`${task.method}: ${message.error.message}`)); else task.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`No answer from Chrome: ${method}`)); }, atMost(30_000));
    waiting.set(id, { method, resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

  /** A separate visitor: own storage, own workers. `profile.tab()` opens a tab of theirs. */
  async function visitor() {
    const { browserContextId } = await send('Target.createBrowserContext');
    async function tab({ width = 390, height = 844, mobile = width < 700, scale = 1, before = '' } = {}) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const cdp = (method, params) => send(method, params, sessionId);
      const page = { cdp, errors: [], requests: [] };
      const listen = ({ method, params, sessionId: from }) => {
        if (from !== sessionId) return;
        page.heard?.(method, params); // for a script that wants to know more, or answers requests itself
        if (method === 'Runtime.exceptionThrown') page.errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) page.errors.push(params.args.map((a) => a.description ?? a.value).join(' '));
        if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) page.errors.push(`${params.entry.text} ${params.entry.url ?? ''}`);
        if (method === 'Network.requestWillBeSent') page.requests.push(params.request.url);
      };
      listeners.add(listen);
      for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await cdp(`${domain}.enable`);
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
      await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
      if (before) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: before });
      page.eval = async (expression) => {
        const { result, exceptionDetails: problem } = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
        if (problem) throw new Error(`${problem.exception?.description ?? problem.text}\n  in ${expression.slice(0, 200)}`);
        return result.value;
      };
      // Not a limit on how fast the site must be: a machine with other work can take twenty seconds for one page.
      page.until = async (expression, limit = 30_000) => {
        const ms = atMost(limit);
        for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
          if (await page.eval(expression).catch(() => false)) return;
        }
        throw new Error(`Still not true after ${ms} ms: ${expression}\n${page.errors.join('\n')}`);
      };
      page.go = async (url) => {
        // The same address again is only a jump to the #part, not a visit: leave first.
        if (await page.eval('location.href.split("#")[0]') === url.split('#')[0]) await page.go('about:blank');
        await page.eval('globalThis.__before = true');
        const { errorText } = await cdp('Page.navigate', { url });
        if (errorText) throw new Error(`${errorText}: ${url}`);
        await page.until('!globalThis.__before && document.readyState === "complete"', 20_000);
      };
      /** Cut this tab off from every network, other sites included. */
      page.offline = (offline) => cdp('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      page.shot = async (as = { format: 'png' }) => Buffer.from((await cdp('Page.captureScreenshot', as)).data, 'base64');
      page.close = async () => { listeners.delete(listen); await send('Target.closeTarget', { targetId }); };
      return page;
    }
    return { tab, close: () => send('Target.disposeBrowserContext', { browserContextId }) };
  }

  async function close() {
    send('Browser.close').catch(() => {});
    if (!await Promise.race([gone.then(() => true), wait(5000)])) { child.kill(); await gone; }
    socket.close();
    for (const task of waiting.values()) clearTimeout(task.timer);
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }
  return { visitor, close };
}
