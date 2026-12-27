// The rules of npm run check:data, each with the mistake it is there for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSets, checkSide, checkWeight } from '../scripts/check-data.mjs';
import { grow } from '../scripts/pwa/large.mjs';
import { PHOTO_LIMIT } from '../scripts/pwa/weigh.mjs';

const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'];
const data = () => ({ artists: [{ name: 'Ann', main: true, power: 1, songs: [ids[0], ids[1]] }, { name: 'Ben', main: true, power: 1, songs: [ids[2]] }],
  songs: ids.map((id, i) => ({ id, t: ['One', 'Two', 'Three'][i], by: i < 2 ? 'Ann' : 'Ben', o: i + 1, v: 1 })) });
const photo = { file: 'File:A.jpg', img: 'https://i.ytimg.com/vi/a/hq2.jpg', author: 'A. Maker', license: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:A.jpg' };
const before = { artists: ['Ann', 'Ben'], songs: ids.join(' ') };
const weights = { 'File:A.jpg': [330, 20] };
const problems = (change, photos = { Ann: photo }, gone = {}) => { const now = data(); change(now); return checkSide('pop', now, photos, before, gone, weights).problems; };

test('data in order has no problem', () => {
  assert.deepEqual(problems(() => {}), []);
});

test('each mistake is found, once, and says which song or name it is', () => {
  const mistakes = {
    'videos: "One" \\(short\\) has no id': (d) => { d.songs[0].id = 'short'; d.artists[0].songs[0] = 'short'; },
    'videos: "Extra" \\(aaaaaaaaaaa\\) is there twice, also as "One"': (d) => { d.songs.push({ ...d.songs[0], t: 'Extra', o: 4 }); },
    'names: "One" \\(aaaaaaaaaaa\\) does not say whose it is': (d) => { delete d.songs[0].by; },
    'names: Ann is there twice': (d) => { d.artists.push({ ...d.artists[0] }); },
    'names: Ben has a song that is not in the list: ddddddddddd': (d) => { d.artists[1].songs.push('ddddddddddd'); },
    'cards: not on the dial any more: Ben': (d) => { d.artists[1].main = false; },
  };
  for (const [said, change] of Object.entries(mistakes)) {
    const found = problems(change).filter((text) => !/cards: a song/.test(text));
    assert.equal(found.length, 1, `${said}: ${found.join('; ')}`);
    assert.match(found[0], new RegExp(`^pop: ${said}`));
  }
  assert.match(problems((d) => { d.songs = d.songs.slice(0, 2); d.artists[1].songs = [ids[0]]; }).join(), /cards: a song of the last release cannot be won any more: ccccccccccc/);
  assert.deepEqual(problems((d) => { d.songs = d.songs.slice(0, 2); d.artists[1].songs = [ids[0]]; }, {}, { ccccccccccc: 'the video was taken down' }), [], 'unless somebody wrote down why');
});

test('a title is the name of the song, and names of songs are left alone', () => {
  const said = (t) => problems((d) => { d.songs[0].t = t; }).length;
  for (const t of ['One (Official Video)', 'One (Official Music Video)', 'One [Official MV]', 'One M/V', 'One (Lyric Video)', 'One (Official Lyric Video)', 'One - Official HD Video', 'One (Audio)', 'One | Full Video', 'One (Dance Video)', 'ONE MV', 'One | T-Series', 'One - Topic', 'AnnVEVO']) assert.equal(said(t), 1, t);
  for (const t of ['Video Games', 'Official Girl', "This One's for You (Official Song UEFA EURO 2016)", 'Video Killed the Radio Star', 'Music', 'Lyrics to Go', 'Topic', 'Video Phone (Extended Remix)', 'Audio', 'Poet | Artist', 'Full Moon (Remix)', 'Shakira: Bzrp Music Sessions, Vol. 53/66']) assert.equal(said(t), 0, t);
});

test('a photo without its maker, licence or page is found', () => {
  assert.match(problems(() => {}, { Ann: { ...photo, author: ' ' } }).join(), /photos: Ann does not name its maker$/);
  assert.match(problems(() => {}, { Ann: { img: photo.img } }).join(), /its maker and its licence and a page to look it up/);
  assert.match(problems(() => {}, { Ann: { ...photo, page: 'https://example.com/a.jpg' } }).join(), /a page to look it up/);
});

test('songs and photos of nobody are told, and are no mistake', () => {
  const now = data();
  now.songs.push({ id: 'ddddddddddd', t: 'Four', by: 'X', o: 101, v: 1 });
  const { problems: found, notes } = checkSide('pop', now, { Nobody: photo }, before, {}, weights);
  assert.deepEqual([found, notes.length], [[], 2]);
  assert.match(notes.join(), /Photos of people who have no song here: 1\..*1 of 4 songs are of nobody/);
});

test('a photo that nobody has weighed, or that is too heavy for a first visit, is found', () => {
  const weighed = (known, one = photo) => checkSide('pop', data(), { Ann: one }, before, {}, known).problems.join();
  assert.match(weighed({}), /nobody knows how much the one of Ann weighs\. Run npm run photos/);
  assert.match(weighed({ 'File:A.jpg': [500, PHOTO_LIMIT + 1] }), /the one of Ann may weigh 55 KB before the first video, and data\/photo-weights\.json says 56/);
  for (const weight of [[330, PHOTO_LIMIT], [0, 12], null]) assert.equal(weighed({ 'File:A.jpg': weight }), '');
  assert.equal(weighed({}, { ...photo, mv: 'ddddddddddd' }), '', 'a still from a video is not shown as a photo');
});

test('a set that cannot be finished is found', () => {
  const winnable = { pop: new Set(ids) }, item = (id) => ({ side: 'pop', id });
  assert.deepEqual(checkSets([{ name: 'A', items: ids.map(item) }], winnable), []);
  assert.match(checkSets([{ name: 'A', items: [...ids, 'ddddddddddd'].map(item) }], winnable).join(), /"A" cannot be finished: pop ddddddddddd/);
  assert.match(checkSets([{ name: 'A', items: [ids[0], ids[0]].map(item) }], winnable).join(), /twice/);
});

test('a page over the limit is found: what comes after the first video does not count', () => {
  const files = new Map([['pop/index.html', Buffer.alloc(10)], ['pop/a.woff2', Buffer.alloc(100 * 1024)], ['sw.js', Buffer.alloc(10)], ['pop/data/artists/0.x.json', Buffer.from('{}')], ['pop/data/songs.x.woff2', Buffer.alloc(900 * 1024)]]);
  const built = { files, spins: { pop: [['pop/data/artists/0.x.json', 0]] }, offline: { '': { files: [], later: [] }, 'pop/': { files: ['pop/a.woff2'], later: ['pop/data/songs.x.woff2'] } } };
  assert.equal(checkWeight(built, 'here', 101)[0].problem, null);
  assert.match(checkWeight(built, 'here', 99)[0].problem, /^pop: weight: 100 KB up to the first video here, and the limit is 99 KB/);
  // The photo comes from another site, and the visitor waits for it all the same.
  built.spins.pop.push(['pop/data/artists/0.x.json', 40]);
  assert.match(checkWeight(built, 'here', 139)[0].problem, /140 KB up to the first video here, and the limit is 139 KB/);
  assert.match(checkWeight(built, 'here', 141)[0].line, /140 KB up to the first video, 40 KB of it a photo/);
});

test('a grown side is as large as asked, every time the same, and is in order', () => {
  const size = { songs: 90, artists: 12 }, one = grow('pop', data(), { Ann: photo }, size);
  assert.deepEqual(one, grow('pop', data(), { Ann: photo }, size));
  const found = checkSide('pop', one.data, one.portraits, before, {}, weights);
  assert.deepEqual([found.artists, found.songs, found.problems.filter((text) => !/photos/.test(text))], [12, 90, []]);
});

test('a side that has more songs than asked is grown by artists alone, and everybody has a song', () => {
  const one = grow('pop', data(), { Ann: photo }, { songs: 2, artists: 8 });
  assert.deepEqual(checkSide('pop', one.data, one.portraits, before, {}, weights).problems.filter((text) => !/photos/.test(text)), []);
  assert.deepEqual([one.data.artists.length, one.data.songs.length], [8, 9]);
  assert.ok(one.data.artists.every((artist) => artist.songs.length));
});
