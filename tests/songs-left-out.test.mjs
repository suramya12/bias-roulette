import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIDES, csv, leftOut, page, parseCsv } from '../scripts/songs-left-out.mjs';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('the list names a song once, with its film or show, and leaves out what the game has or what is no song', () => {
  const rows = parseCsv('\uFEFFartist,song,released,status,video id,remark\r\n'
    + 'Rekha,"Raat, Raat (Remix) (Savera (1958 film))",1958-02-01,no official video,,in the soundtrack; no video\r\n'
    + 'Rekha,"RAAT, raat (Remix) (Savera)",1958,no official video,,in the soundtrack; no video\r\n'
    + 'Asha,Here Already (Film),2020,no official video,,\r\n'
    + 'Asha,A Trailer (Film),2020,not counted,x,a scene\r\n'
    + 'Asha,Known (Film),2020,not counted,abcdefghijk,"OPEN, video waiting for its check"\r\n'
    + 'Asha,In the Game (Film),2020,not counted,gggggggggga,"OPEN, video waiting for its check"\r\n');
  const { list, albumTracks } = leftOut('bollywood', rows, new Set(['gggggggggga', 'asha herealready']));
  assert.equal(csv(list), 'artist,song,released,from,why\nAsha,Known,2020,Film,a video is known but not checked yet\nRekha,"Raat, Raat (Remix)",1958,Savera,no official video found\n');
  assert.equal(albumTracks, 0);
  assert.equal(leftOut('anime', [{ artist: 'V6', song: 'X', released: '', status: 'no official video', remark: 'Inuyasha ED; searched' }]).list[0].from, 'Inuyasha ED');
  assert.equal(leftOut('kpop', [{ artist: 'EXO', song: 'Haka', released: '', status: 'no official video', remark: 'album track or recording' }]).albumTracks, 1);
});

test('the marks of a wiki are taken off a name', () => {
  const named = (artist) => leftOut('anime', [{ artist, song: 'X', released: '', status: 'no official video', remark: 'Show OP' }]).list[0].artist;
  assert.equal(named('[[［Alexandros］|[Alexandros]]]'), '[Alexandros]');
  assert.equal(named('[[澤野弘之|SawanoHiroyuki[nZk]]]:Laco'), 'SawanoHiroyuki[nZk]:Laco');
  assert.equal(named('[[LiSA]]'), 'LiSA');
});

test('the page and the lists beside it say the same', async () => {
  const counts = JSON.parse(await read('docs/songs-left-out/counts.json')), text = await read('docs/songs-left-out.md');
  for (const side of Object.keys(counts)) {
    const list = parseCsv(await read(`docs/songs-left-out/${side}.csv`)), open = list.filter((one) => one.why.startsWith('a video')).length;
    assert.deepEqual({ none: list.length - open, open }, { none: counts[side].none, open: counts[side].open }, side);
    assert.ok(text.includes(`| ${SIDES[side]} | ${counts[side].none.toLocaleString('en-US')} | ${counts[side].open.toLocaleString('en-US')} |`), side);
  }
  assert.equal(page(counts, '2026-12-26').split('\n').length, text.split('\n').length, 'the page is the one the script writes');
});

test('a folder without any coverage.csv is refused, and nothing is written', async () => {
  const empty = await mkdtemp(path.join(tmpdir(), 'left-out-')), before = await read('docs/songs-left-out.md');
  try {
    const { code, stderr } = await new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('../scripts/songs-left-out.mjs', import.meta.url)), empty, '2030-01-01'], (error, stdout, stderr) => done({ code: error?.code ?? 0, stderr })));
    assert.equal(code, 1);
    assert.match(stderr, /No side has a coverage\.csv/);
    assert.equal(await read('docs/songs-left-out.md'), before);
  } finally { await rm(empty, { recursive: true, force: true }); }
});
