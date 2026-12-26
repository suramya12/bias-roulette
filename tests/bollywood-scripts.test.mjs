import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { imageAnswers, keepPrevious } from '../bollywood/scripts/portrait-check.mjs';

const run = promisify(execFile);
const resolver = fileURLToPath(new URL('../bollywood/scripts/resolve.mjs', import.meta.url));
const SEEDS = 'deck,name,song,film,year,singers,composer,picturised_on\n';
const PICKS = 'song,film,video,views,channel,uploaded,checked,title,backups\n';
const seed = (star, song) => `STARS,${star},${song},Film,2026,"One, Two",Three,${star}\n`;

async function resolve(t, seeds, picks) {
  const root = await mkdtemp(join(tmpdir(), 'bolly-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'data'));
  await writeFile(join(root, 'data/seeds.csv'), SEEDS + seeds);
  if (picks !== undefined) await writeFile(join(root, 'data/picks.csv'), PICKS + picks);
  const again = async () => {
    await run(process.execPath, [resolver], { env: { ...process.env, BOLLY_ROOT: root, BOLLY_OUT: root } });
    return JSON.parse(await readFile(join(root, 'data/data.json'), 'utf8'));
  };
  return Object.assign(await again(), { root, again });
}

test('a checked video of picks.csv is used without a search', async (t) => {
  const songs = ['Alpha', 'Beta', 'Gamma'];
  const data = await resolve(t, songs.map((s) => seed('Star', s)).join(''),
    songs.map((s, i) => `${s},Film,videoid000${i},${i + 1}00,Label,2026-01-02,2026-12-26,${s} | Film,videoid001${i}\n`).join(''));
  assert.deepEqual(data.songs.map((s) => [s.t, s.id, s.v, s.o]), [['Gamma', 'videoid0002', 300, 1], ['Beta', 'videoid0001', 200, 2], ['Alpha', 'videoid0000', 100, 3]]);
  assert.deepEqual(data.artists.map((a) => [a.name, a.songs]), [['Star', ['videoid0000', 'videoid0001', 'videoid0002']]]);
  assert.deepEqual(data.songs[0].singers, ['One', 'Two']);
  // Singers corrected in the seed list reach the data on the next run.
  await writeFile(join(data.root, 'data/seeds.csv'), SEEDS + songs.map((s) => seed('Star', s).replace('One, Two', 'Four')).join(''));
  assert.deepEqual((await data.again()).songs.map((s) => [s.id, s.singers]), data.songs.map((s) => [s.id, ['Four']]));
});

test('picks.csv with an incomplete row, a song twice or a video twice stops the run', async (t) => {
  const row = (song, id, checked = '2026-12-26') => `${song},Film,${id},1,Label,,${checked},Title,\n`;
  await assert.rejects(resolve(t, seed('Star', 'Alpha'), row('Alpha', 'short')), /incomplete row/);
  await assert.rejects(resolve(t, seed('Star', 'Alpha'), row('Alpha', 'videoid0000', '')), /incomplete row/);
  await assert.rejects(resolve(t, seed('Star', 'Alpha'), row('Alpha', 'videoid0000') + row('alpha!', 'videoid0001')), /twice/);
  await assert.rejects(resolve(t, seed('Star', 'Alpha') + seed('Star', 'Beta'), row('Alpha', 'videoid0000') + row('Beta', 'videoid0000')), /another song has/);
});

test('a photo stays while it answers, is replaced when it is gone, and serves one person only', async () => {
  const p = (file) => ({ img: `https://upload.wikimedia.org/${file}`, file });
  const { portraits, dead } = await keepPrevious({
    names: ['Kept', 'Renewed', 'Gone', 'Twin', 'None'],
    previous: { Kept: p('a'), Renewed: p('dead1'), Gone: p('dead2') },
    found: { Kept: p('b'), Renewed: p('c'), Twin: p('a') },
    answers: async (url) => !url.includes('dead'),
  });
  assert.deepEqual(Object.fromEntries(Object.entries(portraits).map(([n, x]) => [n, x.file])), { Kept: 'a', Renewed: 'c' });
  assert.deepEqual(dead, ['Gone']);
});

test('only an image of Wikimedia that answers counts, and a busy server is asked again', async () => {
  const image = { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/jpeg' }) };
  const asked = [];
  const fast = (...answers) => ({ gapMs: 0, retryMs: 0, fetchImpl: async (url, init) => { asked.push(init); return answers.shift(); } });
  const url = 'https://upload.wikimedia.org/x.jpg';
  assert.equal(await imageAnswers(url, 'agent', fast(image)), true);
  assert.equal(asked[0].method, 'HEAD');
  assert.equal(await imageAnswers(url, 'agent', fast({ ok: false, status: 404, headers: new Headers() })), false);
  assert.equal(await imageAnswers(url, 'agent', fast({ ok: false, status: 429, headers: new Headers() }, image)), true);
  assert.equal(await imageAnswers('https://example.com/x.jpg', 'agent', fast()), false);
});
