// The whole game in headless Chrome, as a visitor uses it. No dependency, no internet: YouTube and pictures are stand-ins.
//   npm run test:browser                    every part, side by side
//   npm run test:browser -- --built         the same on the output of `npm run build`, which is what gets published
//   npm run test:browser -- --only rules    only the parts whose name contains "rules" (--list shows the names)
//   npm run test:browser -- --jobs 2        fewer pages at a time, for a slow computer
//   npm run test:browser -- --share 1/2     the first half of them, for two machines that take one half each
//   npm run test:browser -- --live          real YouTube, by hand: needs the internet
// CHROME_PATH chooses the browser. Screenshots, also of every failure: .cache/hangout-check/
// To add a check, put a file in tests/browser/parts/. It exports a list of { name, seconds, run(page) }.
// One that measures time says `alone: true`: it runs after all the others.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { openPage, root, shares, startChrome, startServer } from './browser/harness.mjs';

const { values: options } = parseArgs({ options: {
  built: { type: 'boolean', default: false }, live: { type: 'boolean', default: false }, list: { type: 'boolean', default: false },
  only: { type: 'string', default: '' }, share: { type: 'string', default: '1/1' }, jobs: { type: 'string', default: String(Math.min(6, Math.max(2, os.availableParallelism()))) },
} });
const folder = new URL('./browser/parts/', import.meta.url);
const parts = [];
for (const file of (await readdir(folder)).filter((name) => name.endsWith('.mjs')).sort()) parts.push(...(await import(new URL(file, folder))).default);
const [share, of] = /^[1-9]\/[1-9]$/.test(options.share) ? options.share.split('/').map(Number) : [];
if (!(share <= of)) { console.error('--share takes a part of the whole, 1/2 or 2/2 for example'); process.exit(2); }
const chosen = shares(parts.filter((part) => Boolean(part.live) === options.live && part.name.includes(options.only)), of)[share - 1];
if (options.list) { console.log(chosen.map((part) => part.name).join('\n')); process.exit(); }
if (!chosen.length) { console.error(`No part has "${options.only}" in its name. --list shows them.`); process.exit(2); }
const jobs = Number(options.jobs);
if (!Number.isInteger(jobs) || jobs < 1) { console.error('--jobs takes a whole number from 1'); process.exit(2); }

const shots = path.join(root, '.cache', 'hangout-check');
await rm(shots, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
await mkdir(shots, { recursive: true });
let site;
if (options.built) {
  site = path.join(shots, 'site');
  execFileSync(process.execPath, ['scripts/build-static.mjs', site], { cwd: root });
}

const started = Date.now(), seconds = (from) => ((Date.now() - from) / 1000).toFixed(1);
const failed = [];
let skipped = 0;
let server, chrome;
async function runPart(part) {
  if (part.skip) { skipped++; console.log(`skip  ${part.name}: ${part.skip}`); return; }
  const from = Date.now();
  let page;
  try {
    page = await openPage(chrome, { origin: server.origin, shots, live: part.live });
    const note = await part.run(page);
    assert.deepEqual(page.errors, [], 'exceptions in the page');
    if (!part.live) assert.deepEqual([...page.strangers], [], 'addresses of other sites, pictures aside');
    console.log(`ok    ${part.name} (${seconds(from)} s)${note ? `\n      ${note}` : ''}`);
  } catch (error) {
    failed.push(part.name);
    const image = `failed-${part.name.replace(/[^a-z0-9]+/gi, '-')}.png`;
    const kept = await page?.screenshot().then((data) => writeFile(path.join(shots, image), data)).then(() => true, () => false);
    console.log(`FAIL  ${part.name} (${seconds(from)} s)${kept ? `, screenshot ${image}` : ''}\n${error.stack}`);
    if (page?.errors.length) console.log(`Exceptions in the page:\n${page.errors.join('\n')}`);
  } finally {
    await page?.close().catch(() => {});
  }
}
try {
  server = await startServer(site);
  chrome = await startChrome(path.join(shots, 'profile'));
  // The longest first, so that no long part is left alone at the end.
  const queue = chosen.filter((part) => !part.alone).sort((a, b) => b.seconds - a.seconds);
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while (queue.length) await runPart(queue.shift()); }));
  for (const part of chosen.filter((one) => one.alone)) await runPart(part); // they measure time, so nothing else runs beside them
} finally {
  await chrome?.stop();
  server?.stop();
  await rm(path.join(shots, 'profile'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); // Windows may hold a file a little longer
}
console.log(`\n${chosen.length - failed.length - skipped} of ${chosen.length} parts passed${skipped ? `, ${skipped} skipped,` : ''} in ${seconds(started)} s${options.built ? ', on the built site' : ''}. Screenshots: .cache/hangout-check/`);
if (failed.length) { console.log(`Failed: ${failed.join(', ')}`); process.exitCode = 1; }
