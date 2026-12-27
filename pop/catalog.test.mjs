import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSavedCards, renew } from './src/saved-cards.js';
import { format, formatLines, formatVideos, newVideos, problems, readCatalog, readChannels, readRetired, readVideos } from './scripts/catalog.mjs';
import { ALL, BANDS } from './scripts/roster.mjs';

const song = (id, by, t, more = {}) => ({ id: id.padEnd(11, '_'), t, by, ch: 'QueenVEVO', ...more });
const acts = new Set(['Queen', 'Freddie Mercury', 'ABBA']), channels = [{ name: 'QueenVEVO', at: '@QueenVEVO', is: 'Queen' }];
const check = (songs, more = {}) => problems({ songs }, acts, { channels, ...more });

test('a video has to come from an accepted channel', () => {
  assert.deepEqual(check([song('a', 'Queen', 'One')]), []);
  assert.match(check([song('a', 'Queen', 'One', { ch: 'Queen FAN TV' })]).join(), /channel "Queen FAN TV" is not in data\/channels\.json/);
  assert.match(check([song('a', 'Queen', 'One', { ch: undefined })]).join(), /no channel/);
  const from = (at) => check([song('a', 'Queen', 'One')], { videos: { a__________: ['Queen - One', 200, at] } }).join();
  assert.equal(from('@QueenVEVO'), '');
  assert.match(from('@queenvevo1537'), /at @queenvevo1537 is called "QueenVEVO" too, but its address is not/, 'the name alone proves nothing');
  assert.match(from(null), /an unknown address/);
});

test('a person and their band do not have the same song twice on one wheel', () => {
  const bands = { 'Freddie Mercury': ['Queen'], Queen: [], ABBA: [] };
  const two = [song('a', 'Queen', 'Love Kills'), song('b', 'Freddie Mercury', 'Love Kills (Remastered)')];
  assert.match(check(two, { bands }).join(), /on the wheel of Freddie Mercury already, as Queen - Love Kills/);
  assert.deepEqual(check([two[0], song('b', 'ABBA', 'Love Kills')], { bands }), [], 'another act may have a song of that name');
  const wheel = (one, two) => check([song('a', 'Queen', one), song('b', 'Queen', two)], { bands: { Queen: [] } }).length;
  for (const [one, two] of [['Dura', 'Dura REMIX'], ['PORFA', '#Porfa ACOUSTIC'], ['Just a Little More Love', 'Just a Little More Love rmx'], ['Que Dia Es Hoy', 'Qué Día Es Hoy (Self-Control) Remix']]) assert.equal(wheel(one, two), 1, two);
  for (const [one, two] of [['Alone', 'Alone, Pt. II'], ['Go Hard', 'Go Hard 2.0'], ['Rain', 'Rain III'], ['Remix', 'Acoustic']]) assert.equal(wheel(one, two), 0, two);
});

test('a lead artist whom the title of the video names is on the line', () => {
  const bands = { 'Freddie Mercury': ['Queen'], Queen: [], ABBA: [] };
  const says = (title, line, more = []) => check([song('a', 'Queen', 'One', line), ...more], { bands, videos: { a__________: [title, 200, '@QueenVEVO'], b__________: ['x', 200, '@QueenVEVO'] } }).join();
  assert.match(says('Queen x ABBA - One (Official Video)'), /names ABBA as a lead artist too/);
  assert.equal(says('Queen x ABBA - One (Official Video)', { with: ['ABBA'] }), '');
  assert.equal(says('Queen - One ft. ABBA'), '', 'a guest is not a lead');
  assert.equal(says('Queen, Freddie Mercury - One'), '', 'a band has the songs of its singer on the wheel already');
  assert.equal(says('Queen - ABBA (Official Video)', { t: 'Abba (Acoustic)' }), '', 'a song with the name of an act');
  assert.equal(says('Queen x ABBA - One (Remix)', {}, [song('b', 'ABBA', 'One')]), '', 'the wheel has the song');
});

test('a video that is not the song is refused by what YouTube says of it', () => {
  const says = (title, seconds, more = {}, why) => check([song('a', 'Queen', 'One', more)], { videos: { a__________: [title, seconds, '@QueenVEVO', ...(why ? [why] : [])] } }).join();
  for (const [title, seconds] of [
    ['Nicky Jam - Hasta El Amanecer (Video Premier) | Invitación', 200], ['Carrie Underwood Talks About "Forever Changed"', 200], ['Jennifer Lopez - J Lo Speaks: Let It Be Me', 138],
    ['Aventura - Todavía Me Amas: Lo Mejor de Aventura (Álbum Completo)', 300], ['OTAKU HOT GIRL (Japan BTS)', 160], ['ROSALÍA - Los Ángeles (EPK)', 257],
    ['Crippled Inside (Evolution Documentary)', 240], ['The Legend of LIZZO – Jazz Flute Scene', 150], ['YANDEL "DA SHOW" MUST GO ON: SPECIAL FOOTAGE', 173], ['Queen - One (Official Teaser)', 200],
  ]) assert.match(says(title, seconds), /which is not the song/, title);
  assert.match(says('Queen - One', 91), /91 seconds is not the length of a song/);
  assert.match(says('Queen - One', 3214), /3214 seconds/);
  assert.match(says('"One" | Queen on American Idol 2025', 200, { kind: 'mv' }), /a performance and not a music video/);
  assert.equal(says('"One" | Queen on American Idol 2025', 200, { kind: 'performance' }), '');
  assert.equal(says('Queen - One (Interlude)', 62, {}, 'an interlude'), '', 'somebody looked and said why');
  assert.equal(says('Queen - One', null), '', 'a length nobody knows is not a wrong one');
  for (const [t, title] of [['Un Preview', 'Bad Bunny - UN PREVIEW (Video Oficial)'], ['Left and Right', 'Charlie Puth - Left And Right (feat. Jung Kook of BTS) [Official Video]'], ['Karaoke', 'James Arthur - KARAOKE (Official Video)'],
    ['La Invitación', 'Pipe Bueno, Maluma - La Invitación (Video Lyric)'], ['Kid', 'Demi Lovato - Kid (From the Original Documentary "Child Star") (Lyric Video)'], ['Live Forever', 'Oasis - Live Forever (Official Video)']]) assert.equal(says(title, 200, { t, kind: 'mv' }), '', title);
  assert.match(check([song('a', 'Queen', 'One')], { videos: {} }).join(), /videos\.json has no line/);
});

test('a retired video stays away, and what took its place is in the list', () => {
  const retired = [{ id: 'old________', t: 'One', by: 'Queen', now: 'new________', why: 'private' }];
  assert.deepEqual(check([song('new', 'Queen', 'One')], { retired }), []);
  assert.match(check([song('old', 'Queen', 'One'), song('new', 'Queen', 'Two')], { retired }).join(), /is in data\/retired\.json \(private\)/);
  assert.match(check([song('other', 'Queen', 'One')], { retired }).join(), /new________ took its place and is not in the catalog/);
  assert.match(check([song('new', 'Queen', 'One')], { retired: [...retired, retired[0], { id: 'x' }] }).join(), /needs id, t, by and why/);
});

test('the song list, the channels and the retired videos fit together', async () => {
  const catalog = await readCatalog(), known = await readChannels(), retired = await readRetired(), videos = await readVideos();
  const names = new Set([...ALL.map((r) => r.name), ...Object.keys(BANDS)]);
  assert.deepEqual(problems(catalog, names, { channels: known, retired, videos, bands: Object.fromEntries(ALL.map((r) => [r.name, r.bands])) }), []);
  assert.ok(known.every((c) => c.name && c.at && c.is && c.from), 'every channel says whose it is and what says so');
  assert.equal(new Set(known.map((c) => c.at)).size, known.length);
  const used = new Set(Object.values(videos).map((v) => v[2]));
  assert.deepEqual(known.filter((c) => !used.has(c.at)).map((c) => c.at), [], 'no channel without a video');
  const read = (file) => readFile(new URL(file, import.meta.url), 'utf8');
  assert.equal(await read('data/catalog.json'), format(catalog));
  assert.equal(await read('data/channels.json'), formatLines(known));
  assert.equal(await read('data/videos.json'), formatVideos(videos));
  assert.deepEqual(Object.keys(videos).filter((id) => !catalog.songs.some((s) => s.id === id)), [], 'no line for a video that left');
  assert.equal(await read('data/retired.json'), formatLines(retired));
  assert.equal(await read('src/new-videos.js'), newVideos(retired), 'run node scripts/chart.mjs');
});

test('data.json has every song of the list', async () => {
  const { songs } = JSON.parse(await readFile(new URL('data/data.json', import.meta.url), 'utf8'));
  assert.deepEqual(songs.map((s) => s.id).sort(), (await readCatalog()).songs.map((s) => s.id).sort());
});

test('a card of a replaced video is the card of the new one, also after two changes', async () => {
  const text = newVideos([{ id: 'a', now: 'b' }, { id: 'b', now: 'c' }, { id: 'gone' }]);
  assert.match(text, /'a': 'c',\n {2}'b': 'c',\n\}/);
  assert.doesNotMatch(text, /gone/);
  assert.throws(() => newVideos([{ id: 'a', now: 'b' }, { id: 'b', now: 'a' }]), /circle/);

  const KEY = 'test.collection.v1', store = { [KEY]: '{"a":["Queen"],"s":["a","gone"]}', other: '{"a":[],"s":["a"]}' };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  renew(KEY, { a: 'c', b: 'c' });
  const saved = createSavedCards(KEY);
  assert.deepEqual(saved.cards(), { a: ['Queen'], s: ['a', 'gone', 'c'] }, 'the old id stays, the new one is there');
  assert.equal(saved.add('song', 'c'), false, 'not new: the visitor has that song');
  assert.equal(saved.add('song', 'd'), true);
  assert.deepEqual(JSON.parse(store[KEY]).s, ['a', 'gone', 'c', 'd']);
  assert.deepEqual(createSavedCards('other').cards().s, ['a'], 'the other sides are not touched');
});

test('every replaced video of this side leads to a song that can be won', async () => {
  const retired = await readRetired(), ids = new Set((await readCatalog()).songs.map((s) => s.id));
  globalThis.localStorage = { getItem: () => JSON.stringify({ a: [], s: retired.map((r) => r.id) }), setItem() {} };
  await import('./src/new-videos.js');
  const { s } = createSavedCards('encore.collection.v1').cards();
  for (const r of retired) {
    assert.ok(s.includes(r.id), `${r.id} stays saved`);
    if (r.now) assert.ok(s.some((id) => ids.has(id) && newVideos(retired).includes(`'${r.id}': '${id}'`)), `${r.by} - ${r.t}`);
  }
});
