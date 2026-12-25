// The companion's controls in a real browser, with the real game and a stand-in for the download:
//   node companion/tests/browser.mjs
// PYTHON and CHROME_PATH choose the programs, SHOTS=DIR keeps screenshots, AXE=path/to/axe.min.js adds an accessibility scan.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportAll } from '../../src/progress.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { SHOTS, AXE } = process.env;
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const chromePath = process.env.CHROME_PATH || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || 'google-chrome';
const PORT = 5197, OTHER = 5198, HOME = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const temp = await mkdtemp(path.join(os.tmpdir(), 'companion-check-'));
if (SHOTS) await mkdir(SHOTS, { recursive: true });

function until(child, stream, pattern) {
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`No answer: ${out}`)), 20000);
    child[stream].on('data', (data) => { out += data; const found = out.match(pattern); if (found) { clearTimeout(timer); resolve(found[0]); } });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Ended with ${code}: ${out}`)); });
    child.on('error', reject);
  });
}

let companion, chrome, other;
try {
  // ---------- start ----------
  companion = spawn(python, [path.join(here, 'serve_fake.py'), String(PORT), path.join(temp, 'songs')], { windowsHide: true });
  companion.stderr.pipe(process.stderr);
  let said = '';
  companion.stdout.on('data', (data) => { said += data; });
  const link = await until(companion, 'stdout', /http:\S+/);
  chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${path.join(temp, 'profile')}`, 'about:blank'], { windowsHide: true });
  const socket = new WebSocket((await until(chrome, 'stderr', /ws:\/\/\S+/)));
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let serial = 0;
  const waiting = new Map(), bad = [];
  let expected = false; // some requests are meant to be refused
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id) { const task = waiting.get(id); waiting.delete(id); if (error) task.reject(new Error(error.message)); else task.resolve(result); }
    if (method === 'Runtime.exceptionThrown') bad.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === 'Log.entryAdded' && params.entry.level === 'error' && !expected && !/ytimg|wikimedia/.test(params.entry.url ?? '')) bad.push(`${params.entry.text} ${params.entry.url ?? ''}`);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { waiting.set(++serial, { resolve, reject }); socket.send(JSON.stringify({ id: serial, method, params, sessionId })); });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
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
    const listen = EventSource.prototype.addEventListener;
    EventSource.prototype.addEventListener = function (name, work) {
      listen.call(this, name, (event) => { const start = performance.now(); work(event); document.body.getBoundingClientRect(); __updates.push(performance.now() - start); });
    };` });
  const ev = async (expression) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  in ${expression}`);
    return result.value;
  };
  const wait = async (expression, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ev(expression).catch(() => false)) return;
    throw new Error(`Waited in vain for ${expression}`);
  };
  const go = async (url, ready = '!!document.querySelector("#saved small")?.textContent') => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url }); await wait(ready); };
  const width = (w, h = 844) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const press = async (key, code = key) => {
    const text = { Enter: '\r', Space: ' ' }[code];
    const vk = { Enter: 13, Space: 32, Tab: 9 }[code];
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, ...(type === 'keyDown' && text ? { text } : {}) });
  };
  const enter = async (selector) => { await ev(`document.querySelector(${JSON.stringify(selector)}).focus()`); await press('Enter'); };
  const shot = async (name, selector) => {
    if (!SHOTS) return;
    if (selector) await ev(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'start', behavior: 'instant' })`);
    await sleep(250);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const text = (selector) => ev(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
  const fits = async (name) => assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".co-panel *, .co-now *, .co-bulk *")].every((node) => node.getBoundingClientRect().right <= innerWidth + 1)'), true, `${name}: something sticks out`);
  const axe = async (name) => {
    if (!AXE) return;
    await ev(await readFile(AXE, 'utf8') + ';0');
    const found = await ev(`axe.run('.co-panel').then(async (a) => [...a.violations, ...(document.querySelector('.co-now') ? (await axe.run('.co-now')).violations : [])].map((one) => one.impact + ' ' + one.id + ' ' + one.nodes[0].html.slice(0, 160)))`);
    assert.deepEqual(found, [], `${name}: axe`);
  };
  const sizes = async (name, selector) => { for (const [w, h] of [[320, 700], [390, 844], [768, 1024], [1440, 900]]) { await width(w, h); await sleep(100); await fits(`${name} at ${w}`); if (w !== 768) await shot(`${name}-${w}`, selector); } };
  const step = (name) => console.log('ok  ', name);

  // The progress section appears only when the public site can give a progress file.
  const importShown = async (order) => {
    said = '';
    companion.stdin.write(`${order}\n`);
    for (let tries = 0; !/exports (True|False)/.test(said); tries++) { assert.ok(tries < 200, `no answer to ${order}`); await sleep(50); }
    await go(`${HOME}/kpop/#top100`);
    await ev('document.querySelector("#saved").open = true');
    await wait('/saved/.test(document.querySelector("#saved small").textContent)');
    return ev('document.querySelector("label[for=coProgress]").checkVisibility() || /progress/i.test(document.querySelector("#saved").innerText)');
  };

  // ---------- the home page ----------
  await width(390);
  await go(link);
  assert.equal(await ev('location.href'), `${HOME}/`);
  await ev('document.querySelector("#saved").open = true');
  await sizes('home', '#saved'); await axe('home');
  step('home page: the panel is there and fits at 320, 390, 768 and 1440 px');

  // ---------- one song, by keyboard ----------
  await width(390);
  await go(`${HOME}/kpop/#top100`);
  await ev('document.querySelector("#chartBox").open = true');
  await wait('document.querySelectorAll("#chart .row").length > 90');
  await ev('document.querySelector("#chart .row").click()');
  await wait('!!document.querySelector(".co-now .co-main")');
  assert.equal(await ev('(() => { const a = document.querySelector("#tPlayer").getBoundingClientRect(), b = document.querySelector(".co-now").getBoundingClientRect(); return b.top >= a.bottom; })()'), true, 'the controls are under the player');
  await enter('.co-now .co-main');
  await wait('document.querySelector(".co-now .co-row")?.dataset.status === "running"');
  await enter('.co-now .co-actions .co-btn');
  await wait('document.querySelector(".co-now .co-row").dataset.status === "paused"');
  assert.match(await ev('document.activeElement.textContent'), /Resume/, 'the focus stays on the button that took the place of Pause');
  await sizes('player-paused', '.co-now');
  await press('Enter');
  await wait('document.querySelector(".co-now .co-row").dataset.status === "done"');
  assert.equal(await text('.co-now .co-save'), 'Saved');
  assert.match(await text('.co-now .co-text'), /^Saved · M4A · /);
  await enter('.co-now .co-actions .co-btn');
  await wait('true'); await sleep(200);
  assert.match(said, /shown .*\.m4a/);
  await sizes('player-saved', '.co-now'); await axe('player');
  step('one song: save, pause, resume, show in folder, with the keyboard only');

  // ---------- a cup (a stand-in event: the game has no cups yet, see test_a_cup_of_the_game_names_its_songs) ----------
  await ev(`window.__ids = fetch('data/data.json').then((r) => r.json()).then((data) => data.songs.map((song) => song.id))`);
  await ev(`__ids.then((ids) => document.querySelector('#tStats').parentNode.dispatchEvent(new CustomEvent('bias:songs', { bubbles: true, detail: { ids: ids.slice(200, 216) } })))`);
  await wait('document.querySelector(".player-slot .co-bulk .co-main")?.textContent === "Save these 16 songs"');
  assert.equal(await text('.player-slot .co-about'), 'about 64 MB');
  await sizes('cup', '.player-slot .co-bulk');
  await enter('.player-slot .co-bulk .co-main');
  await wait('/16 songs added/.test(document.querySelector(".player-slot .co-bulk .co-say").textContent)');
  await wait('document.querySelector(".co-now .co-link").checkVisibility()'); // it comes with the next news from the companion
  await enter('.co-now .co-link');
  await wait('document.querySelector("#saved").open && document.querySelectorAll("#saved .co-row[data-status=queued]").length > 5');
  step('a cup: 16 songs in one click');

  // ---------- order, hold ----------
  const queued = (n) => `[...document.querySelectorAll("#saved .co-row[data-status=queued]")].at(${n})`;
  await ev(`window.__moved = ${queued(-1)}; window.__name = __moved.querySelector('b').textContent; __moved.querySelector('.co-icon').focus()`);
  await press('Enter');
  await wait('__moved === document.querySelector("#saved .co-row[data-status=queued]")');
  assert.equal(await ev('__moved.contains(document.activeElement)'), true, 'the focus moves with the song');
  companion.stdin.write('limit\n');
  await wait('!document.querySelector(".co-notice").hidden');
  await wait('!document.querySelector("#saved .co-row[data-status=running]")');
  assert.match(await text('.co-notice p'), /in about an hour\. On hold since \d+[:.]\d\d/);
  await sizes('hold', '#saved'); await axe('hold');
  await enter('.co-notice .co-btn');
  await wait('document.querySelector(".co-notice").hidden && document.querySelectorAll("#saved .co-row[data-status=running]").length === 2');
  await sizes('queue', '#saved');
  companion.stdin.write('lock\n');
  await wait('/Another program holds/.test(document.querySelector(".co-notice p").textContent) && document.querySelectorAll("#saved .co-row[data-status=running]").length === 2');
  await wait('[...document.querySelectorAll("#saved .co-row[data-status=running] .co-text")].every((node) => node.textContent === "Waiting for the list of songs")');
  expected = true;
  await enter('.co-notice .co-btn');
  await wait('/Another program holds.*then try again/.test(document.querySelector(".co-body > .co-say").textContent)');
  await sizes('locked', '#saved'); await axe('locked');
  companion.stdin.write('unlock\n');
  await wait('!document.querySelector("#saved .co-row[data-status=running]")');
  assert.equal(await ev('document.querySelector(".co-notice").hidden'), false, 'the queue waits for the user');
  expected = false;
  await enter('.co-notice .co-btn');
  await wait('document.querySelector(".co-notice").hidden');
  await wait('/^17 saved$/.test(document.querySelector("#saved small").textContent)', 40000);
  step('order changes, YouTube\'s limit or a locked list holds the queue, Continue goes on');

  // ---------- history ----------
  await wait('document.querySelectorAll("#saved .co-row[data-status=done]").length === 10');
  await ev('[...document.querySelectorAll("#saved .co-btn")].filter((one) => one.textContent === "Show more" && one.checkVisibility())[0].click()');
  await wait('document.querySelectorAll("#saved .co-row[data-status=done]").length === 17');
  await ev(`(() => { const box = document.querySelector('#saved input[type=search]'); box.value = __name.toUpperCase(); box.dispatchEvent(new Event('input')); })()`);
  await wait('document.querySelectorAll("#saved .co-row").length < 17 && [...document.querySelectorAll("#saved .co-row b")].some((b) => b.textContent === __name)');
  await sizes('history', '#saved');
  step('the history is searched');

  // ---------- progress from the public site, then the Collection ----------
  const ids = await ev('__ids');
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
  const says = (pattern) => wait(`${pattern}.test(document.querySelector(".co-body > .co-say")?.textContent)`);
  await pick(path.join(temp, 'other.json'));
  await says(/This is not a Bias Roulette backup/);
  await pick(path.join(temp, 'newer.json'));
  await says(/comes from a newer version of the game\. Update this one first/);
  await sizes('refused', '#saved');
  await ev('Storage.prototype.setItem = () => { throw new Error("full"); }');
  await pick(file);
  await says(/not enough space in this browser/);
  await go(`${HOME}/kpop/#top100`);
  await pick(file);
  await wait('/Your progress was added, with \\d+ songs new here/.test(document.querySelector(".co-body > .co-say")?.textContent)');
  await wait('document.querySelector("#saved .co-bulk .co-main")?.textContent === "Save all 201 songs"');
  await sizes('collection', '#saved .co-body > section:nth-last-of-type(3)');
  await pick(file);
  await says(/No new songs in it/);
  assert.equal(await text('#saved .co-bulk .co-main'), 'Save all 201 songs', 'the same file twice changes nothing');
  await go(`${HOME}/kpop/#roulette`);
  await ev('document.querySelector("#openBinder").click()');
  await wait('document.querySelector("#binder .co-bulk .co-main")?.textContent === "Save your 200 songs"');
  await sizes('binder');
  step('progress comes in from a file, and the Collection offers its songs');

  // ---------- 200 songs, and how long each update takes ----------
  await width(1440, 900);
  companion.stdin.write('fast\n');
  await enter('#binder .co-bulk .co-main');
  await wait('/added to the queue/.test(document.querySelector("#binder .co-say").textContent)');
  await ev('document.querySelector("#binder").close(); document.querySelector("#saved").open = true; __updates.length = 0');
  const started = Date.now();
  await sleep(1500);
  await shot('queue-long-1440', '#saved'); await axe('long queue');
  await wait('!/queue/.test(document.querySelector("#saved small").textContent)', 240000);
  const updates = (await ev('__updates')).sort((a, b) => a - b);
  console.log(`     ${updates.length} updates in ${Math.round((Date.now() - started) / 1000)} s: median ${updates[updates.length >> 1].toFixed(1)} ms, slowest ${updates.at(-1).toFixed(1)} ms`);
  assert.ok(updates.at(-1) < 100, 'an update takes less than 100 ms');
  const { saved, unsaved } = await ev(`fetch('/_companion/state').then((r) => r.json())`);
  assert.ok(saved >= 200 && !unsaved, `${saved} saved, ${unsaved} not saved`);
  step('200 songs are saved, each update takes under 100 ms');

  // ---------- another page on this computer ----------
  const before = await text('#saved small');
  assert.deepEqual(await ev('__csp'), []);
  assert.deepEqual(bad, []);
  expected = true;
  other = createServer((request, response) => { response.setHeader('Content-Type', 'text/html'); response.setHeader('Set-Cookie', 'prefs={"theme":"dark"}; Path=/'); response.end('<!doctype html><title>Another page</title>'); }).listen(OTHER, 'localhost');
  await go(`http://localhost:${OTHER}/`, 'document.title === "Another page"');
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
  console.log('     from another port:', tries.join(', '));
  assert.deepEqual(tries, ['refused', 'refused', 'refused', 'closed']);
  expected = false;
  await go(`${HOME}/`);
  assert.equal(await text('#saved small'), before, 'nothing was queued');
  step('a page on another port can neither queue nor read anything, and its cookies do not lock the user out');
  console.log('Companion browser check passed.');
} finally {
  other?.close();
  chrome?.kill();
  companion?.stdin.end();
  await sleep(1500);
  companion?.kill();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
process.exit(process.exitCode ?? 0);
