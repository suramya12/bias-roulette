import assert from 'node:assert/strict';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DECKS, collectible, shelve, shelves } from '../../pop/src/deck.js';
import { openCatalogue } from '../../pop/src/load.js';
import { copySource, root, temporary } from './copy-source.mjs';
import { kind, mapRefs, target } from './refs.mjs';
import { buildFiles, buildSite } from './site.mjs';
import { comments, dropComments, slimData, slimPortraits } from './slim.mjs';

const json = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'));
const weights = await json('data/photo-weights.json');
const site = await buildFiles({ root });
const text = (file, from = site) => from.files.get(file).toString();
const hashed = (file, from = site) => [...from.files.keys()].find((name) => name.replace(/\.[0-9a-f]{10}(\.\w+)$/, '$1') === file && name !== file);
/** The first part of a side's catalogue: the page names it. */
const startOf = (side, from = site) => target(`${side}/index.html`, text(`${side}/index.html`, from).match(/id="catalogue" href="([^"]+)"/)[1]);
const pages = ['index.html', ...Object.keys(DECKS).map((side) => `${side}/index.html`)];

const quoted = (name) => `'${name}'`; // file names in made-up code, so that no search takes them for real ones
async function changed(t, changes) {
  const { folder, remove } = await temporary();
  t.after(remove);
  return copySource(folder, changes);
}

test('the published data gives the same wheel, Collection and Top 100, without the songs nobody can win', async () => {
  for (const [side, { pool }] of Object.entries(DECKS)) {
    const full = await json(`${side}/data/data.json`), slim = JSON.parse(text(`${side}/data/data.json`));
    // Every field is there with its value, but for the ones named here. That no page reads those is checked in tests/browser/parts/data.mjs.
    const { artists, songs } = collectible(full, pool);
    const expected = {
      artists: artists.map(({ latin, bias, nBand, nSolo, color, ...rest }) => rest),
      songs: songs.map(({ latin, band, composer, stars, backups, ...rest }) => { if (rest.o > 100) { delete rest.s; delete rest.v; } return rest; }),
    };
    assert.deepEqual(collectible(slim, pool), expected, side);
    assert.equal(slim.songs.length, collectible(full, pool).songs.length, side);
    assert.equal(slim.updated, full.updated);
    const photos = await json(`${side}/data/portraits.json`), kept = JSON.parse(text(`${side}/data/portraits.json`));
    for (const { name } of slim.artists) if (photos[name]) { const { file, ...rest } = photos[name]; assert.deepEqual(kept[name], rest.mv ? rest : { ...rest, light: weights[file]?.[0] ?? null }, name); } else assert.equal(kept[name], undefined, name);
    assert.ok(Object.keys(kept).every((name) => slim.artists.some((artist) => artist.name === name)), side);
  }
});

test('the parts of a side, put together by the page, are the same catalogue as the file in the repository', async (t) => {
  const address = 'https://example.org/', before = globalThis.fetch;
  t.after(() => { globalThis.fetch = before; });
  globalThis.fetch = async (url) => new Response(site.files.get(url.slice(address.length)));
  for (const [side, { pool }] of Object.entries(DECKS)) {
    const rules = collectible(await json(`${side}/data/data.json`), pool), full = shelve(await json(`${side}/data/data.json`), pool);
    assert.deepEqual([full.artists.map((a) => a.name), full.songs.map((s) => s.id)], [rules.artists.map((a) => a.name), rules.songs.map((s) => s.id)], `${side}: what the page works with is what can be won`);
    const photos = JSON.parse(text(`${side}/data/portraits.json`)), lists = shelves(full.songs);
    const parts = await openCatalogue({ pool, start: address + startOf(side) });
    assert.deepEqual(parts.counts, { artists: full.artists.length, songs: full.songs.length }, side);
    assert.deepEqual(parts.artists.map(({ name, n, power }) => [name, n, power]), full.artists.map(({ name, n, power }) => [name, n, power]), side);
    // One artist after the other first, so that nothing comes from the whole.
    for (const [i, artist] of parts.artists.entries()) {
      assert.deepEqual((await parts.songsOf(artist)).map((s) => s.id), lists.get(full.artists[i]).map((s) => s.id), artist.name);
      assert.deepEqual(parts.portraits[artist.name], photos[artist.name], artist.name);
    }
    const songs = await parts.allSongs(), shown = ({ id, t: title, by, o, film, show, singers, year, of }) => ({ id, title, by, o, film, show, singers, year, of: of.map((a) => a.name) });
    assert.deepEqual(songs.map(shown), full.songs.map(shown), side);
    assert.deepEqual(parts.top.map(({ s, v }) => [s, v]), full.songs.filter((s) => s.o <= 100).map(({ s, v }) => [s, v]), `${side}: the numbers of the Top 100`);
    await parts.photos();
    assert.deepEqual({ ...parts.portraits }, photos, side);
  }
});

test('slim data keeps the order and drops only what cannot be won and what no page reads', () => {
  const data = { updated: 'x', artists: [{ name: 'A', songs: ['1', '3'], color: '#fff' }, { name: 'B', songs: ['2'] }], songs: [{ id: '3', o: 1, s: 8, v: 9, latin: true }, { id: '2', o: 2, v: 7 }, { id: '1', o: 101, s: 6, v: 5, year: 2008, band: true }] };
  const slim = slimData(data, { artists: [data.artists[0]], songs: [data.songs[2], data.songs[0]] });
  assert.deepEqual(slim, { updated: 'x', artists: [{ name: 'A', songs: ['1', '3'] }], songs: [{ id: '3', o: 1, s: 8, v: 9 }, { id: '1', o: 101, year: 2008 }] });
  assert.deepEqual(slimPortraits({ B: { img: 1 }, A: { img: 2, file: 3 } }, slim, { 3: [330, 40] }), { A: { img: 2, light: 330 } });
  assert.deepEqual(slimPortraits({ A: { img: 2, file: 3 } }, slim, {}), { A: { img: 2, light: null } }, 'nobody knows its weight: not before the first video');
  assert.deepEqual(slimPortraits({ A: { img: 2, mv: 'x' } }, slim, {}), { A: { img: 2, mv: 'x' } }, 'a still is never shown as a photo');
});

test('comments are found, and look-alikes in strings, templates and expressions are not', () => {
  const found = (code) => comments(code).map(([start, end]) => code.slice(start, end));
  assert.deepEqual(found('a(); // one\n/* two */ b();'), ['// one', '/* two */']);
  assert.deepEqual(found(`const a = 'http://x', b = "/* no */", c = \`// no \${1 /* yes */ + \`// no\`} // no\`;`), ['/* yes */']);
  assert.deepEqual(found('x = /[/*]\\/\\/ "/.test(y); // yes'), ['// yes']);
  assert.deepEqual(found('return /\'/.test(z); // yes'), ['// yes']);
  assert.deepEqual(found('const r = (a + b) / 2; // yes\nconst q = c / d; // too'), ['// yes', '// too']);
  assert.deepEqual(found('`${{ a: 1 }.a}//no`; // yes'), ['// yes']);
});

test('only comments with their own lines are taken out', () => {
  assert.equal(dropComments('// a\nx(); // b\n  /* c\n  d */\ny();\n/* e */ z();\n'), 'x(); // b\ny();\n/* e */ z();\n');
  assert.equal(dropComments('const t = `\n// text\n`;\n'), 'const t = `\n// text\n`;\n');
  assert.equal(dropComments('/* a */\np { } /* b */\n', true), 'p { } /* b */\n');
});

test('every line taken out of a published script or style was a comment', async () => {
  let taken = 0;
  for (const file of site.files.keys()) {
    if (!/^(?:src|pop|landing)[^]*(?<!\.[0-9a-f]{10})\.(?:js|css)$/.test(file)) continue;
    const source = await readFile(path.join(root, file), 'utf8');
    const left = dropComments(source, kind(file) === 'css').split('\n');
    let at = 0, block = false;
    for (const line of source.split('\n')) {
      const start = line.trim();
      if (!block && line === left[at]) { at++; continue; }
      assert.ok(block || /^(?:\/\/|\/\*)/.test(start), `${file}: ${line}`);
      if (block || start.startsWith('/*')) block = !start.endsWith('*/');
      taken++;
    }
    assert.equal(at, left.length, file);
  }
  assert.ok(taken > 100);
});

test('same input, same bytes, also from a checkout with Windows line ends', async (t) => {
  const again = await buildFiles({ root });
  const folder = await changed(t, {});
  for (const file of ['index.html', 'landing.js', 'landing.css', 'pop/src/app.js', 'pop/styles.css', 'favicon.svg', 'manifest.webmanifest', 'data/sets.json']) {
    const at = path.join(folder, file);
    await writeFile(at, (await readFile(at, 'utf8')).replace(/\r?\n/g, '\r\n'));
  }
  const windows = await buildFiles({ root: folder });
  for (const other of [again, windows]) {
    assert.deepEqual([...other.files.keys()], [...site.files.keys()]);
    for (const [file, body] of site.files) assert.ok(Buffer.from(body).equals(Buffer.from(other.files.get(file))), file);
  }
});

test('a changed file gets a new name, and so does everything that leads to it; the rest keeps its name', async (t) => {
  const next = await buildFiles({ root: await changed(t, { 'src/strikes.js': (code) => `${code}\nexport const added = 1;\n` }) });
  for (const file of ['src/strikes.js', 'pop/src/app.js', 'kpop/entry.js']) assert.notEqual(hashed(file, next), hashed(file), file);
  for (const file of ['src/fonts/InstrumentSans.woff2', 'pop/styles.css', 'src/sound.js', 'pop/src/game.js']) {
    assert.ok(hashed(file), file);
    assert.equal(hashed(file, next), hashed(file), file);
  }
  assert.notEqual(next.build, site.build);
  assert.ok(text('kpop/index.html', next).includes(path.basename(hashed('kpop/entry.js', next))));
});

test('every address in a published page, script and style leads to a published file', () => {
  for (const [file, body] of site.files) {
    if (typeof body !== 'string') continue;
    mapRefs(file, body, (to, name) => {
      const at = /(?:^|\/)(?:#.*)?$/.test(name) ? path.posix.join(to, 'index.html') : to;
      assert.ok(site.files.has(at), `${file} -> ${name}`);
    });
  }
  for (const address of Object.keys(site.copies)) assert.ok(site.files.has(/(?:^|\/)$/.test(address) ? `${address}index.html` : address), address);
});

test('a page asks early for its data and its scripts, once each', () => {
  for (const page of pages) {
    const early = [...text(page).matchAll(/<link rel="(preload|modulepreload)"(?: id="catalogue")? href="([^"]+)"/g)].map((m) => target(page, m[2]));
    assert.equal(new Set(early).size, early.length, page);
    assert.ok(early.every((file) => site.files.has(file)), page);
    // Of the catalogue only the first part: the rest would keep a phone from its first spin.
    if (page !== 'index.html') assert.deepEqual(early.filter((file) => /\/data\//.test(file)), [startOf(path.dirname(page))]);
  }
});

test('a new folder is published, named by content and kept for offline use without a change to the build', async (t) => {
  const next = await buildFiles({ root: await changed(t, {
    'pop/src/later/view.js': `const link = new URL(${quoted('./later.css')}, import.meta.url);\nexport const load = () => import(${quoted('./rules.js')});\nexport default link;\n`,
    'pop/src/later/rules.js': 'export const rules = 1;\n',
    'pop/src/later/later.css': '.later { color: red }\n',
    'pop/src/later/named.css': '.named { color: red }\n',
    'pop/src/modes.js': (code) => `import later from ${quoted('./later/view.js')};\n${code}\nexport const styles = [later, '../pop/src/later/named.css'];\n`,
  }) });
  for (const name of ['view.js', 'rules.js', 'later.css']) assert.ok(hashed(`pop/src/later/${name}`, next) in next.copies, name);
  assert.ok('pop/src/later/named.css' in next.copies, 'a style named only by its address from the page');
  for (const side of Object.keys(DECKS)) assert.ok(next.offline[`${side}/`].files.includes(hashed('pop/src/later/rules.js', next)), side);
  assert.match(text('pop/index.html', next), /modulepreload" href="src\/later\/view\./);
  assert.doesNotMatch(text('pop/index.html', next), /later\/rules/, 'what is loaded on demand is not asked for early');
});

test('the build stops at an import it cannot follow', async (t) => {
  await assert.rejects(buildFiles({ root: await changed(t, { 'src/strikes.js': (code) => `import ${quoted('./gone.js')};\n${code}` }) }), /src\/strikes\.js imports \.\/gone\.js/);
  await assert.rejects(buildFiles({ root: await changed(t, { 'src/strikes.js': (code) => `${code}\nexport const load = (name) => import(name);\n` }) }), /src\/strikes\.js: import\(\)/);
});

test('the public site has no word about programs that belong to this repository only', () => {
  for (const [file, body] of site.files) {
    // A song or a photographer may be called anything: in the data only the name of the tool counts.
    if (typeof body === 'string') assert.doesNotMatch(body, /\bdata\//.test(file) ? /yt-dlp/i : /companion|yt-dlp/i, file);
  }
});

test('the manifest and its icons', async () => {
  const manifest = JSON.parse(text('manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const icon of manifest.icons) {
    const png = site.files.get(icon.src);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
  }
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
  for (const { url } of manifest.shortcuts) assert.ok(site.files.has(`${url}index.html`), url);
  for (const page of pages) {
    assert.match(text(page), /<link rel="manifest" href="(?:\.\.\/)?manifest\.webmanifest">/, page);
    assert.match(text(page), /Content-Security-Policy" content="[^"]*manifest-src 'self'; worker-src 'self'/, page);
  }
});

test('the pictures of the project have the size and the colours they say', async () => {
  const size = (png) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  assert.equal(size(site.files.get('og.png')), '1200x630');
  const home = text('index.html');
  for (const page of ['index.html', ...['kpop', 'pop', 'anime', 'bollywood'].map((side) => `${side}/index.html`)]) {
    for (const [name, content] of [['width', 1200], ['height', 630]]) assert.ok(text(page).includes(`property="og:image:${name}" content="${content}"`), `${page}: ${name}`);
    assert.match(text(page), /property="og:image:alt" content="[^"]{20,}"/, page);
  }
  assert.equal(size(await readFile(path.join(root, '.github/social-preview.png'))), '1280x640', 'the size GitHub asks for');
  // The first thing an installed copy shows is its background: that of the page, not a dark flash before a light one.
  const manifest = JSON.parse(text('manifest.webmanifest')), ground = home.match(/theme-color" content="(#\w+)" media="\(prefers-color-scheme: light\)"/)[1];
  assert.deepEqual([manifest.background_color, manifest.theme_color], [ground, ground]);
  assert.match(await readFile(path.join(root, 'src/look.css'), 'utf8'), new RegExp(`--ground: ${ground}`));
});

test('an address that leads nowhere gets a page of the site: one file, with links to every side', () => {
  const page = text('404.html'), base = new URL(text('index.html').match(/og:url" content="([^"]+)"/)[1]).pathname;
  assert.doesNotMatch(page, /{{|<script/, 'every place is filled, and it needs no script');
  // It is shown at any address, so nothing in it may be relative.
  const named = [...page.matchAll(/(?:href="|url\(")([^"]+)"/g)].map((m) => m[1]);
  assert.ok(named.length >= 7);
  for (const name of named) {
    assert.ok(name.startsWith(base), name);
    const file = name.slice(base.length);
    assert.ok(site.files.has(/(?:^|\/)$/.test(file) ? `${file}index.html` : file), name);
  }
  assert.deepEqual([...page.matchAll(/<a href="[^"]+">([^<]+)/g)].map((m) => m[1]), ['Home', 'K-pop', 'Pop &amp; Latin', 'Anime', 'Bollywood']);
});

test('the offline copy of a page holds all it needs and nothing of the other sides', () => {
  assert.deepEqual(Object.keys(site.offline).sort(), ['', 'anime/', 'bollywood/', 'kpop/', 'pop/']);
  for (const [address, { name, files, seen, later }] of Object.entries(site.offline)) {
    assert.ok(name, address);
    for (const file of [address, ...files, ...seen, ...later]) assert.ok(file in site.copies, `${address}: ${file}`);
    if (!address) { assert.deepEqual(later, []); continue; }
    // The songs and the photos come after the first video, and the copy knows them apart from what the page starts with.
    // So do the sheets of the wheel and what draws a picture, which load when somebody asks for them.
    assert.deepEqual(later.map((file) => file.replace(/\.[0-9a-f]{10}/, '')), [`${address}data/songs.json`, ...(address === 'anime/' ? [] : [`${address}data/photos.json`]),
      ...['cup/image.js', 'picks/picks.css', 'picks/search.js', 'picks/sheet.js', 'picks/together.js'].map((file) => `pop/src/${file}`), 'src/passport-picture.js', 'src/share-card.js', 'src/share-picture.js']);
    assert.ok(files.includes(hashed('pop/src/picks/open.js')) && files.includes(hashed('pop/src/picks/votes.js')), 'what Spin needs of them is there from the start');
    assert.ok(!files.some((file) => later.includes(file) || /data\/(?:data|portraits)\.json$/.test(file)), address);
    const others = Object.keys(DECKS).map((side) => `${side}/`).filter((side) => side !== address);
    for (const file of files) assert.ok(!others.some((side) => file.startsWith(side)) || /^pop\/(?:src\/|styles\.)/.test(file), `${address}: ${file}`);
    for (const need of [startOf(address.slice(0, -1)), hashed('pop/styles.css'), hashed('src/look.css'), hashed('src/fonts/InstrumentSans.woff2'), hashed('pop/src/dial.js'), hashed('pop/src/app.js'), hashed('pwa/client.css')]) {
      assert.ok(files.includes(need), `${address}: ${need}`);
    }
    assert.deepEqual(seen, [], address);
  }
});

test('a picture that only a style names is kept once seen, not copied ahead', async (t) => {
  const next = await buildFiles({ root: await changed(t, { 'pop/styles.css': (code) => `${code}\n.later { background: url(../icons/icon-192.png) }\n` }) });
  const picture = hashed('icons/icon-192.png', next);
  assert.ok(picture in next.copies);
  for (const side of Object.keys(DECKS)) {
    const { files, seen } = next.offline[`${side}/`];
    assert.deepEqual(seen, [picture], side);
    assert.ok(!files.includes(picture), side);
  }
});

test('a folder with other files is left alone; an earlier build is replaced as a whole', async (t) => {
  const { folder, remove } = await temporary();
  t.after(remove);
  const output = path.join(folder, 'site');
  await buildSite({ root, output });
  await writeFile(path.join(output, 'src/left-over.js'), '');
  await buildSite({ root, output, worker: false });
  await assert.rejects(access(path.join(output, 'src/left-over.js')));
  assert.match(await readFile(path.join(output, 'sw.js'), 'utf8'), /unregister\(\)/);
  assert.doesNotMatch(await readFile(path.join(output, 'pop/index.html'), 'utf8'), /pwa\/client/);

  await writeFile(path.join(folder, 'notes.txt'), 'mine');
  await assert.rejects(buildSite({ root, output: folder }), /other files/);
  assert.deepEqual((await readdir(folder)).sort(), ['notes.txt', 'site']);
});
