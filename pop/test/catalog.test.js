import test from 'node:test';
import assert from 'node:assert/strict';
import { format, isVisualizer, leadActs, problems, readCatalog, round3, score, wheels } from '../scripts/catalog.mjs';
import { ALL, BANDS } from '../scripts/roster.mjs';
import { readJSON } from '../scripts/lib.mjs';

const acts = new Set([...ALL.map((r) => r.name), ...Object.keys(BANDS)]);
const ID = (n) => `video${String(n).padStart(6, '0')}`;

test('the published catalog is clean and data.json holds every song of it', async () => {
  const catalog = await readCatalog(), data = await readJSON('data/data.json');
  assert.deepEqual(problems(catalog, acts), []);
  const ids = new Set(data.songs.map((s) => s.id));
  assert.deepEqual(catalog.songs.filter((s) => !ids.has(s.id)).map((s) => s.t), []);
  const onWheel = new Set(data.artists.flatMap((a) => a.songs));
  assert.deepEqual(data.songs.filter((s) => !onWheel.has(s.id)).map((s) => `${s.by} - ${s.t}`), [], 'every song is on a wheel');
});

test('the catalog file has one line per song and reads back the same', () => {
  const songs = [{ id: ID(2), t: 'B', by: 'Sia', with: ['ZAYN'], y: 2020, v: 5 }, { id: ID(1), t: 'A', by: 'Adele', with: [], y: 2021 }];
  const text = format({ asOf: '2026-12-26', songs });
  assert.equal(text.trim().split('\n').length, 4);
  assert.deepEqual(JSON.parse(text).songs, [{ id: ID(1), t: 'A', by: 'Adele', y: 2021 }, songs[0]]);
});

test('a broken line is named', () => {
  const bad = (song) => problems({ songs: [{ id: ID(1), t: 'Song', by: 'Adele', ...song }] }, acts).length;
  assert.equal(bad({}), 0);
  assert.equal(bad({ id: 'short' }), 1);
  assert.equal(bad({ t: 'Song (Official Video)' }), 1);
  assert.equal(bad({ by: 'Nobody' }), 1);
  assert.equal(bad({ with: ['Nobody'] }), 1);
  assert.equal(bad({ t: 'Song -' }), 1);
  assert.equal(bad({ t: '\u2060Song' }), 1);
  assert.equal(problems({ songs: [{ id: ID(1), t: 'A', by: 'Adele' }, { id: ID(1), t: 'B', by: 'Adele' }] }, acts).length, 1);
});

test('three figures are kept', () => {
  assert.deepEqual([0, 7, 999, 1234, 98765, 4321647247].map(round3), [0, 7, 999, 1230, 98800, 4320000000]);
});

test('a song counts its streams once and the bigger of two lead acts', () => {
  const songs = [
    { id: ID(1), t: 'Duet', by: 'Sia', with: ['ZAYN'], v: 10 },
    { id: ID(2), t: 'Duet (Live)', by: 'Sia', v: 4 },
    { id: ID(3), t: 'Other', by: 'Adele', v: 1 },
  ];
  const rows = score(songs, { streams: (act, k) => (k === 'duet' ? { Sia: 100, ZAYN: 200 }[act] || 0 : 0), views: (id) => (id === ID(3) ? 50 : 0) });
  assert.deepEqual(rows.map(({ id, s, v, o }) => [id, s, v, o]), [[ID(1), 200, 10, 1], [ID(3), 0, 50, 2], [ID(2), 0, 4, 3]]);
});

test('a duet is on both wheels, a band song on the wheel of its members, nothing twice', () => {
  const rows = score([
    { id: ID(1), t: 'Duet', by: 'Sia', with: ['ZAYN'], v: 30 },
    { id: ID(2), t: 'Band song', by: 'One Direction', v: 20 },
    { id: ID(3), t: 'Solo', by: 'ZAYN', with: ['One Direction'], v: 10 },
  ], { streams: () => 0, views: () => 0 });
  const [zayn, sia, band] = wheels(rows, [
    { name: 'ZAYN', kind: 'person', bands: ['One Direction'] },
    { name: 'Sia', kind: 'person', bands: [] },
    { name: 'One Direction', kind: 'group', bands: [] },
  ]);
  assert.deepEqual(zayn.songs, [ID(1), ID(2), ID(3)]);
  assert.deepEqual([zayn.nSolo, zayn.nBand], [2, 1]);
  assert.deepEqual(sia.songs, [ID(1)]);
  assert.deepEqual([band.nBand, band.nSolo], [2, 0]);
});

test('every lead act a video title names is found, guests are not', () => {
  const lead = (title) => leadActs(title, acts);
  assert.deepEqual(lead('Lady Gaga, Bruno Mars - Die With A Smile (Official Music Video)'), ['Lady Gaga', 'Bruno Mars']);
  assert.deepEqual(lead('BAD BUNNY x ROSALÍA - LA NOCHE DE ANOCHE (Official Video)'), ['Bad Bunny', 'ROSALÍA']);
  assert.deepEqual(lead('Rihanna And Kanye West And Paul McCartney - FourFiveSeconds'), ['Rihanna', 'Kanye West', 'Paul McCartney']);
  assert.deepEqual(lead('Jason Derulo - Swalla (feat. Nicki Minaj & Ty Dolla $ign) (Official Music Video)'), ['Jason Derulo']);
  assert.deepEqual(lead('Katy Perry ft. Nicki Minaj - Swish Swish'), ['Katy Perry']);
  assert.deepEqual(lead('Selena Gomez & The Scene - Naturally'), ['Selena Gomez & The Scene']);
  assert.deepEqual(lead('Wisin & Yandel, Romeo Santos - Aullando'), ['Wisin & Yandel', 'Romeo Santos']);
  assert.deepEqual(lead('Dos Días - Natanael Cano, Peso Pluma (Video Oficial)'), ['Natanael Cano', 'Peso Pluma']);
  assert.deepEqual(lead('Pink, Nate Ruess - Just Give Me a Reason'), ['P!nk']);
  assert.deepEqual(lead('BLESSD ❌ MALUMA | OE BEBÉ 💜 (VIDEO OFICIAL)'), ['Blessd', 'Maluma']);
  assert.deepEqual(lead('Anuel AA - Enrique Iglesias | FÚTBOL Y RUMBA'), ['Anuel AA', 'Enrique Iglesias']);
  assert.deepEqual(lead('Kylie Minogue - My Oh My (with Bebe Rexha & Tove Lo) (Official Video)'), ['Kylie Minogue', 'Bebe Rexha']);
  assert.deepEqual(lead('Michael Jackson - Hold My Hand (Duet with Akon) (Official Video)'), ['Michael Jackson', 'Akon']);
  assert.deepEqual(lead('Queen Naija - Medicine (Official Video)'), []);
  assert.deepEqual(lead('Sia'), []);
});

test('a visualizer is told from a music video by its title', () => {
  for (const t of ['Bebe Rexha - Time (Official Visual)', 'Jennifer Lopez - BIRTHDAY (Official Vizualizer)', 'KAROL G - Papasito (Visualizer)', 'Becky G - SI SI (Álbum Visual)', 'Beéle - mi refe (Visualizar)']) assert.ok(isVisualizer(t), t);
  for (const t of ['Bebe Rexha - Sacrifice (Official Music Video)', 'Imagine Dragons - Visual (Official Video)']) assert.ok(!isVisualizer(t), t);
});
