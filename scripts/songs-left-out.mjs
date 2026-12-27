// Which songs are not in the game, and why: docs/songs-left-out.md and one list a side beside it.
//   npm run left-out -- FOLDER 2026-12-26
// FOLDER holds SIDE/coverage.csv for each side, as an update of the music leaves it: a line for every song that was found in a
// discography or on an official channel, with the columns artist, song, released, status, a video id and a remark. The day is the
// last one the update looked at. A side without the file keeps the list it has.
// The status is "no official video", or "left out" with the reason in the remark. A remark that begins with OPEN is a video nobody has checked.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const SIDES = { kpop: 'K-pop', pop: 'Pop & Latin', anime: 'Anime', bollywood: 'Bollywood' };
export const HEAD = 'artist,song,released,from,why';
export const WHY = {
  none: 'no official video found',
  open: 'a video is known but not checked yet',
  other: '', // there is a video, and the remark says why it is not one for the game
};

/** Fields in quotes may hold commas, quotes ("") and line ends. -> one object a line, by the names of the first line. */
export function parseCsv(text) {
  const rows = [[]];
  let field = '', quoted = false;
  for (let i = text.charCodeAt(0) === 0xFEFF ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { rows.at(-1).push(field.replace(/\r$/, '')); field = ''; if (c === '\n') rows.push([]); }
    else field += c;
  }
  if (field || rows.at(-1).length) rows.at(-1).push(field); else rows.pop();
  const [names, ...lines] = rows;
  return lines.map((line) => Object.fromEntries(names.map((name, i) => [name.replaceAll(' ', '_'), line[i] ?? ''])));
}
const cell = (text) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
/** Without the marks of a wiki: [[Page|Name]] is Name. */
const plain = (text) => text.replace(/\[\[(?:[^|]*?\|)?([\s\S]*?)\]\](?!\])/g, '$1').replace(/\s+/g, ' ').trim(), key = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const names = (text) => [text, ...text.split(/\s*[,;&×]\s*|\s+(?:feat\.?|ft\.?|with|and|x)\s+/i)].map(key).filter(Boolean);
const titles = (text) => [text, text.replace(/\s*[([][^)\]]*[)\]]/g, '')].map(key).filter(Boolean);
const pairs = (who, what) => who.flatMap((name) => what.map((title) => `${name} ${title}`));
/** Every way a list may write a song of the game: under one of its singers or its show, without what stands in brackets, under its other names. */
export const known = ({ id, t, by = '', singers = [], show = '', aka = '' }) => [id, ...pairs([by, ...singers].flatMap(names).concat(key(show) || []), [t, ...aka.split(';')].flatMap(titles))];

/** What the list says of one song, or null when it is none of its business: the game has it, or it is no song. */
export function entry(side, row) {
  const isOpen = row.remark.startsWith('OPEN');
  const said = row.status === 'left out' && !row.remark.startsWith('not found') ? plain(row.remark) : '';
  if (!['no official video', 'left out'].includes(row.status) && !isOpen) return null;
  let song = plain(row.song), from = '';
  if (side === 'anime') from = plain(row.remark.split(';')[0]).replace(/ \?$/, '');
  if (side === 'bollywood') { // "Raat (Remix) (Savera (1958 film))": the film is in the last brackets
    const film = song.replace(/ \([^()]*film\)\)$/, ')').match(/^(.*) \((.*?)\)$/);
    if (film) [, song, from] = film;
  }
  return { artist: plain(row.artist), song, released: row.released.slice(0, 4), from, why: isOpen ? 'open' : said ? 'other' : 'none', said, albumTrack: row.remark.startsWith('album track') };
}

/** Is the song in the game? A show stands with its use behind it, "Naruto ED", when nobody wrote down who sings. */
const isIn = (has, one, row) => has.has(row.video_id || row.video) || pairs([...names(one.artist), key(one.from.replace(/ (?:OP|ED|IN)$/, ''))].filter(Boolean), titles(one.song)).some((name) => has.has(name));

/** rows: a coverage file. has: what known() says of every song in the game. -> { list, albumTracks } */
export function leftOut(side, rows, has = new Set()) {
  const seen = new Set(), list = [];
  let albumTracks = 0;
  for (const row of rows) {
    const one = entry(side, row), name = one && [key(one.artist), key(one.song), key(one.from)].join(' ');
    if (!one || !key(one.song) || seen.has(name) || isIn(has, one, row)) continue;
    seen.add(name);
    if (one.albumTrack) albumTracks++; else list.push(one);
  }
  const order = new Intl.Collator('en').compare;
  return { list: list.sort((a, b) => order(a.artist, b.artist) || order(a.song, b.song) || order(a.from, b.from)), albumTracks };
}
export const csv = (list) => [HEAD, ...list.map((one) => [one.artist, one.song, one.released, one.from, WHY[one.why] || one.said].map(cell).join(','))].join('\n') + '\n';

const n = (number) => number.toLocaleString('en-US');
/** sides: { side: { none, open, other, albumTracks } } */
export function page(sides, day) {
  const date = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const open = Object.entries(sides).filter(([, { open }]) => open), tracks = Object.entries(sides).filter(([, { albumTracks }]) => albumTracks);
  return `# Songs left out

<!-- Written by scripts/songs-left-out.mjs. Do not edit it by hand. -->

The game plays official music videos. A song without one cannot be in it. These lists name the songs that were looked for up to ${date} and are not here.

**"Not found" is not "there is none".** Most of these songs were compared by a script with the lists of the official channels and with searches, and nobody looked for each one by hand. Some have a video that was missed, or are in the game under another spelling or as a remix.

| Side | No official video found | Video not checked yet | Another reason | List |
|---|---:|---:|---:|---|
${Object.entries(sides).map(([side, { none, open, other }]) => `| ${SIDES[side]} | ${n(none)} | ${n(open)} | ${n(other)} | [${side}.csv](songs-left-out/${side}.csv) |`).join('\n')}

Each line has the artist, the song, the year, and the show or film it is from where there is one. The lists come from MusicBrainz, Wikipedia, the track lists of films and the artists' own channels, so a song can stand there under two spellings.
${open.length ? `\n**Not finished:** ${open.map(([side, { open }]) => `${n(open)} songs of ${SIDES[side]}`).join(' and ')} have a video that somebody still has to look at. Those are the quickest ones to add.\n` : ''}
## What counts

- **An official video** is on the channel of the artist, the label, the film or the distributor. The music video comes first, then an official performance video, then an official lyric video or visualizer.
- **It has to play here.** Some labels let their videos play on YouTube only.
- **Not official enough:** teasers, dance practices, concert recordings, fan uploads, reactions, covers, and the sound files that YouTube calls "Topic".
- **One song, one entry.** A remix, or the same recording in another language, is not a song of its own.
${sides.bollywood ? '- **Bollywood is a side of film actresses.** A song is in it when one of them is in the video. Thousands of official videos name none of them in the title. Those are neither in the game nor in the list.\n' : ''}${tracks.length ? `- **Album tracks are not in the lists**, because hardly any has a video: ${tracks.map(([side, { albumTracks }]) => `${n(albumTracks)} of ${SIDES[side]}`).join(', ')} were looked at.\n` : ''}
## You know the video

[Tell us](https://github.com/suramya12/bias-roulette/issues/new?template=song.yml), or add it yourself: [Add a song](../CONTRIBUTING.md#add-a-song).
`;
}

const read = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'));
async function main([folder, day]) {
  if (!folder || !/^\d{4}-\d\d-\d\d$/.test(day ?? '')) throw new Error('Name the folder of the coverage files and the last day: npm run left-out -- FOLDER 2026-12-26');
  const found = await Promise.all(Object.keys(SIDES).map((side) => access(path.join(folder, side, 'coverage.csv')).then(() => true, () => false)));
  if (!found.includes(true)) throw new Error(`No side has a coverage.csv in ${folder}. Nothing was written.`);
  await mkdir(path.join(root, 'docs/songs-left-out'), { recursive: true });
  const counts = await read('docs/songs-left-out/counts.json').catch(() => ({}));
  for (const side of Object.keys(SIDES)) {
    const text = await readFile(path.join(folder, side, 'coverage.csv'), 'utf8').catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (text === null) { console.log(`${side}: no coverage.csv, the list stays as it is`); continue; }
    const { songs } = await read(`${side}/data/data.json`), has = new Set(songs.flatMap(known));
    const { list, albumTracks } = leftOut(side, parseCsv(text), has), count = (why) => list.filter((one) => one.why === why).length;
    counts[side] = { none: count('none'), open: count('open'), other: count('other'), albumTracks };
    await writeFile(path.join(root, `docs/songs-left-out/${side}.csv`), csv(list));
    console.log(`${side}: ${n(list.length)} songs`);
  }
  const sides = Object.fromEntries(Object.keys(SIDES).filter((side) => counts[side]).map((side) => [side, counts[side]]));
  await writeFile(path.join(root, 'docs/songs-left-out/counts.json'), JSON.stringify(sides, null, 1) + '\n');
  await writeFile(path.join(root, 'docs/songs-left-out.md'), page(sides, day));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
