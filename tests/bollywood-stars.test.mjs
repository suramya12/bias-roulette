// What CONTRIBUTING.md says a new Bollywood star needs is what the script asks for. The script runs on a small copy of its own.
// Every song there has its video already, so nothing is searched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('a new star needs as many songs as CONTRIBUTING.md says, and REVIEW.md lists a star with fewer', async (t) => {
  const page = await readFile(path.join(root, 'CONTRIBUTING.md'), 'utf8'), part = page.split(/^## /m).find((one) => one.startsWith('Add an artist'));
  const needs = Number(part.match(/Bollywood star needs at least (\d+) songs/)?.[1]);
  assert.ok(needs > 1, '"Add an artist" says how many songs a Bollywood star needs');
  assert.match(part, /`bollywood\/REVIEW\.md`/, 'and where the others are listed');

  const copy = await mkdtemp(path.join(tmpdir(), 'bias-stars-'));
  t.after(() => rm(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const folder of ['bollywood/scripts', 'anime/scripts', 'scripts']) await cp(path.join(root, folder), path.join(copy, folder), { recursive: true });
  await writeFile(path.join(copy, 'package.json'), '{"type":"module"}');
  await mkdir(path.join(copy, 'bollywood/data'));
  await cp(path.join(root, 'tests/fixtures/release-1.2.0.json'), path.join(copy, 'tests/fixtures/release-1.2.0.json'));
  const songs = Array.from({ length: needs }, (_, i) => ({ id: `video-${String(i).padStart(5, '0')}`, t: `Song ${'abcdefgh'[i]}`, film: 'Film', year: 2024, singers: ['Singer'], composer: 'Composer', stars: i ? ['Enough', 'Too Few'] : ['Enough'], v: 1000 - i, backups: [] }));
  // A song is on the wheel of every star it names, so the first one names only the star who has enough.
  const line = (star, song) => `STARS,${star},${song.t},Film,2024,Singer,Composer,"${song.stars.join(', ')}"`;
  await writeFile(path.join(copy, 'bollywood/data/seeds.csv'), ['deck,name,song,film,year,singers,composer,picturised_on', ...songs.map((song) => line('Enough', song)), ...songs.slice(1).map((song) => line('Too Few', song)), ''].join('\n'));
  await writeFile(path.join(copy, 'bollywood/data/data.json'), JSON.stringify({ artists: [], songs }));

  const run = spawnSync(process.execPath, [path.join(copy, 'bollywood/scripts/resolve.mjs')], { cwd: copy, encoding: 'utf8', env: { ...process.env, BOLLY_OUT: '', BOLLY_ROOT: '' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, / 0 to search/);
  const { artists } = JSON.parse(await readFile(path.join(copy, 'bollywood/data/data.json'), 'utf8'));
  assert.deepEqual(artists.map(({ name, songs: list }) => [name, list.length]), [['Enough', needs]]);
  const left = (await readFile(path.join(copy, 'bollywood/REVIEW.md'), 'utf8')).split(/^## /m).find((one) => one.startsWith('Dropped artists'));
  assert.match(left ?? '', new RegExp(`^- Too Few \\(stars\\): ${needs - 1}$`, 'm'));
});
