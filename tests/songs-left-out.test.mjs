import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIDES, WHY, csv, known, leftOut, page, parseCsv } from '../scripts/songs-left-out.mjs';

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
  const why = (remark) => csv(leftOut('bollywood', [{ artist: 'Asha', song: 'Raat (Film)', released: '2020', status: 'left out', remark }]).list).split('\n')[1];
  assert.equal(why('not found on the channels that were read'), 'Asha,Raat,2020,Film,no official video found');
  assert.equal(why('its official video may not be played outside YouTube'), 'Asha,Raat,2020,Film,its official video may not be played outside YouTube');
  assert.equal(leftOut('anime', [{ artist: 'V6', song: 'X', released: '', status: 'no official video', remark: 'Inuyasha ED; searched' }]).list[0].from, 'Inuyasha ED');
  assert.equal(leftOut('kpop', [{ artist: 'EXO', song: 'Haka', released: '', status: 'no official video', remark: 'album track or recording' }]).albumTracks, 1);
});

test('a song of the game is found under one of its singers, its show, another name and without its brackets', () => {
  const has = new Set([
    { id: 'aaaaaaaaaaa', t: 'Til My Fingers Bleed', by: 'DINO, Duckwrth & The Word Alive' }, { id: 'bbbbbbbbbbb', t: 'Imagínate (Acústico)', by: 'Sech' },
    { id: 'ccccccccccc', t: 'Zankoku na Tenshi no Thesis', by: 'Yoko Takahashi', show: 'Evangelion', aka: "A Cruel Angel's Thesis; 残酷な天使のテーゼ" },
  ].flatMap(known));
  const rest = (side, artist, song, remark = '') => leftOut(side, [{ artist, song, released: '', status: 'no official video', remark }], has).list.length;
  assert.equal(rest('kpop', 'DINO', 'Til My Fingers Bleed'), 0);
  assert.equal(rest('pop', 'Sech', 'Imaginate'), 0);
  assert.equal(rest('anime', '', "A Cruel Angel's Thesis", 'Evangelion OP'), 0);
  assert.equal(rest('kpop', 'JUN', 'Til My Fingers Bleed'), 1);
  assert.equal(rest('pop', 'Sech', 'Another'), 1);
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
    const list = parseCsv(await read(`docs/songs-left-out/${side}.csv`)), none = list.filter((one) => one.why === WHY.none).length, open = list.filter((one) => one.why === WHY.open).length;
    assert.deepEqual({ none, open, other: list.length - none - open }, { none: counts[side].none, open: counts[side].open, other: counts[side].other }, side);
    assert.ok(text.includes(`| ${SIDES[side]} | ${counts[side].none.toLocaleString('en-US')} | ${counts[side].open.toLocaleString('en-US')} | ${counts[side].other.toLocaleString('en-US')} |`), side);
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
