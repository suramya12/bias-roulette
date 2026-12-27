// The public site, built from the files in site-files.json:
//   - scripts, styles, pictures and the font get their content hash in the name, so a browser may keep them for good
//     and a new build can never meet an old file; every file is also there under its own name, for older links
//   - each side's data holds only the songs that can be won, and is cut into parts that come when they are needed (parts.mjs)
//   - pages say up front what they will need (preload)
//   - 404.html is for an address that leads nowhere (plain.mjs)
//   - sw.js keeps a copy of the pages a visitor opened, for use without a connection (worker.js explains how)
// Same input, same bytes: nothing here depends on the time, the computer or the order of a folder listing.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { basePath, plainPages } from './plain.mjs';
import { cutDeck } from './parts.mjs';
import { kind, mapRefs, namesIn, relative, target } from './refs.mjs';
import { comments, dropComments, slimData, slimPortraits } from './slim.mjs';

/** Written here, not in site-files.json: the build puts them together, and no page of the repository uses them. */
const PARTS = {
  'pwa/early.js': new URL('./early.js', import.meta.url),
  'pwa/client.js': new URL('./client.js', import.meta.url),
  'pwa/client.css': new URL('./client.css', import.meta.url),
};
const WORKER = new URL('./worker.js', import.meta.url);
const NO_WORKER = new URL('./remove-worker.js', import.meta.url);
/**
 * What a side loads when a visitor asks for it, and nobody needs before the first video: the two sheets of the wheel, and
 * whatever draws a picture to save. The offline copy gets these files, and what only they use, together with the songs.
 */
const ON_REQUEST = ['pop/src/picks/sheet.js', 'pop/src/picks/together.js', 'pop/src/picks/picks.css', 'pop/src/cup/image.js', 'src/passport-picture.js', 'src/share-card.js'];
const TEXT = new Set(['html', 'js', 'css', 'json', 'svg', 'txt', 'webmanifest']);
const PICTURE = new Set(['svg', 'png', 'webp']);
const HASHED = new Set(['js', 'css', 'woff2', ...PICTURE]);
const sha = (content) => createHash('sha256').update(content).digest('hex');
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The published files by path: text with \n line ends whatever git did to them, everything else as bytes. */
async function readFiles(root) {
  const files = new Map();
  const add = async (rel, from = path.join(root, rel)) => {
    if ((await stat(from)).isDirectory()) {
      for (const name of await readdir(from)) await add(path.posix.join(rel, name));
      return;
    }
    const body = await readFile(from);
    files.set(rel, TEXT.has(kind(rel)) ? body.toString('utf8').replace(/\r\n/g, '\n') : body);
  };
  for (const rel of JSON.parse(await readFile(path.join(root, 'site-files.json'), 'utf8'))) await add(rel);
  for (const [rel, from] of Object.entries(PARTS)) await add(rel, fileURLToPath(from));
  return new Map([...files].sort(([a], [b]) => byName(a, b)));
}

/**
 * Takes out what no page needs, and cuts each side into parts. The plain data.json stays beside them: for a page that was
 * open while a new build was published, and whose own parts are gone.
 * -> side -> { start, later, spins }: the part its page loads at once, the ones the offline copy gets afterwards, and for
 *    each artist the file with their songs and the KB of the photo that comes with it
 */
async function trim(root, files) {
  const sides = new Map();
  const weights = JSON.parse(await readFile(path.join(root, 'data/photo-weights.json'), 'utf8'));
  const { DECKS, collectible } = await import(pathToFileURL(path.join(root, 'pop/src/deck.js')));
  for (const [side, { pool }] of Object.entries(DECKS)) {
    const name = `${side}/data/data.json`, photos = `${side}/data/portraits.json`;
    const data = JSON.parse(files.get(name));
    const slim = slimData(data, collectible(data, pool));
    files.set(name, JSON.stringify(slim));
    const people = JSON.parse(files.get(photos)), portraits = slimPortraits(people, slim, weights);
    files.set(photos, JSON.stringify(portraits));
    const cut = cutDeck(JSON.parse(files.get(name)), pool, portraits), folder = `${side}/data/`;
    const add = (path, content) => { const text = JSON.stringify(content), named = path.replaceAll('#', sha(text).slice(0, 10)); files.set(folder + named, text); return named; };
    // One name for all artists: a name for each would be a third of the first part.
    const all = sha(JSON.stringify(cut.artists)).slice(0, 10), artist = `artists/*.${all}.json`;
    cut.artists.forEach((part, i) => files.set(folder + artist.replaceAll('*', i), JSON.stringify(part)));
    const later = [add('songs.#.json', cut.songs), ...(Object.keys(cut.photos).length ? [add('photos.#.json', cut.photos)] : [])];
    const start = add('start.#.json', { ...cut.start, files: { artist, songs: later[0], ...(later[1] ? { photos: later[1] } : {}) } });
    const spins = cut.start.artists.map(({ name }, i) => [folder + artist.replaceAll('*', i), (!people[name]?.mv && weights[people[name]?.file]?.[1]) || 0]);
    sides.set(side, { start: folder + start, later: later.map((part) => folder + part), spins });
  }
  for (const [file, text] of files) {
    if (kind(file) === 'js' || kind(file) === 'css') files.set(file, dropComments(text, kind(file) === 'css'));
  }
  return sides;
}

/** Direct references of a file to other published files. Stops the build when one leads nowhere. */
function references(file, files) {
  const found = new Set(), text = files.get(file);
  if (typeof text !== 'string') return found;
  if (kind(file) === 'js') {
    const spans = comments(text);
    const inComment = (at) => spans.some(([start, end]) => at >= start && at < end);
    for (const m of text.matchAll(/\bimport\(\s*(?!['"]|new URL\(\s*['"])/g)) {
      if (!inComment(m.index)) throw new Error(`${file}: import() needs a plain './file.js', so that the build can follow it`);
    }
    for (const m of text.matchAll(/(?:^|\n)[^\n]*?\b(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g)) {
      const at = m.index + m[0].length - 1;
      if (!inComment(at) && !files.has(target(file, m[1]))) throw new Error(`${file} imports ${m[1]}, which is not published (site-files.json)`);
    }
  }
  mapRefs(file, text, (to) => { if (files.has(to)) found.add(to); });
  return found;
}

/** Everything reachable from `start` through `next(file)`, `start` included, sorted. */
function closure(start, next) {
  const seen = new Set(), queue = [start].flat();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...next(file));
  }
  return [...seen].sort(byName);
}

const staticImports = (file, text) => {
  const found = [];
  const code = text.replace(/\bimport\s*\(/g, 'later(');
  mapRefs(file, code.replace(/\bnew URL\(/g, 'later('), (to) => { found.push(to); });
  return found;
};

/**
 * copies: what the offline copy may hold, name -> start of its SHA-256. offline: what each page needs of that.
 * spins: side -> for each artist [the file with their songs, KB of the photo another site sends with it].
 * @returns {Promise<{ files: Map<string, string | Buffer>, build: string, copies: Record<string, string>, offline: Record<string, { name: string, files: string[], seen: string[], later: string[] }>, spins: Record<string, [string, number][]> }>}
 */
export async function buildFiles({ root, worker = true }) {
  const files = await readFiles(root);
  const sides = await trim(root, files), sideOf = (page) => sides.get(path.posix.dirname(page));
  const pages = [...files.keys()].filter((file) => kind(file) === 'html');

  // A name changes when the file changes, or anything it refers to: old and new files never mix.
  const refs = new Map([...files.keys()].map((file) => [file, references(file, files)]));
  const sums = new Map([...files].map(([file, body]) => [file, sha(body)]));
  const deps = (file) => [...refs.get(file)].filter((to) => HASHED.has(kind(to)));
  const hashedName = (file) => {
    const id = sha(closure(file, deps).map((f) => `${f} ${sums.get(f)}\n`).join('')).slice(0, 10);
    return file.replace(/(\.\w+)$/, `.${id}$1`);
  };
  const names = new Map([...files.keys()].filter((file) => HASHED.has(kind(file))).map((file) => [file, hashedName(file)]));

  const added = ['pwa/early.js', ...(worker ? ['pwa/client.js'] : [])]; // on every page
  const out = new Map();
  const used = new Set(closure([...pages, ...added], deps).filter((file) => names.has(file)));
  for (const [file, body] of files) {
    if (file.startsWith('pwa/') && !used.has(file)) continue;
    const text = typeof body !== 'string' ? body : mapRefs(file, body, (to) => names.has(to) && relative(file, names.get(to)));
    if (used.has(file)) out.set(names.get(file), text);
    if (!file.startsWith('pwa/')) out.set(file, text);
  }

  // What a script names in some other way (new URL('../data/' + name), a picture in its markup) keeps its plain name.
  const plain = new Map(pages.map((page) => [page, new Set(sideOf(page) ? [sideOf(page).start] : [])]));
  for (const page of pages) {
    for (const file of closure([page], deps).filter((f) => kind(f) === 'js')) {
      for (const name of namesIn(files.get(file))) {
        const fromPage = target(page, name), fromFile = target(file, name);
        if (refs.get(file).has(fromFile) && names.has(fromFile)) continue; // already points at the hashed file
        for (const to of [fromPage, fromFile]) if (to && files.has(to)) plain.get(page).add(to);
      }
    }
  }

  for (const page of pages) {
    const at = (file) => relative(page, names.get(file) ?? file);
    const entries = [...refs.get(page)].filter((file) => kind(file) === 'js');
    const modules = closure(entries, (file) => staticImports(file, files.get(file)).filter((to) => files.has(to)));
    const lines = [
      `<script src="${at('pwa/early.js')}"></script>`,
      // The page asks for it by this id (load.js), and for everything else by the names in it.
      ...(sideOf(page) ? [`<link rel="preload" id="catalogue" href="${at(sideOf(page).start)}" as="fetch" crossorigin>`] : []),
      ...modules.filter((file) => !entries.includes(file)).map((file) => `<link rel="modulepreload" href="${at(file)}">`),
      `<link rel="manifest" href="${relative(page, 'manifest.webmanifest')}">`,
      `<link rel="apple-touch-icon" href="${relative(page, 'icons/apple-touch-icon.png')}">`,
      ...(worker ? [`<script type="module" src="${at('pwa/client.js')}"></script>`] : []),
    ];
    const html = out.get(page);
    if (!html.includes('</head>')) throw new Error(`${page} has no </head>`);
    out.set(page, html.replace('</head>', () => lines.map((line) => `  ${line}\n`).join('') + '</head>'));
  }

  // The copy for use without a connection, page by page: a visitor gets a copy of what they opened, and nothing else.
  //   files  what the page cannot do without. The visit has just loaded it, so keeping it moves next to nothing.
  //   seen   pictures that only a style names, for another side or another screen: kept if this browser showed them.
  //   later  the rest of the catalogue, and ON_REQUEST. The visit loads the songs after the first video, and the copy gets all of it then.
  const kept = new Map(), offline = {};
  for (const file of ON_REQUEST) if (!files.has(file)) throw new Error(`${file} is in ON_REQUEST (site.mjs), but is not published`);
  const address = (page) => page.replace(/(^|\/)index\.html$/, '$1');
  const manifest = JSON.parse(files.get('manifest.webmanifest'));
  const place = (page) => manifest.shortcuts.findIndex(({ url }) => url === address(page)); // home first, then the sides as the game lists them
  for (const page of [...pages].sort((a, b) => place(a) - place(b))) {
    const all = closure([page, ...added], deps).filter((file) => file !== page);
    const named = new Set(all.concat(page).filter((file) => kind(file) !== 'css').flatMap((file) => [...refs.get(file)]));
    const atOnce = new Set(sideOf(page) ? closure([page, ...added], (file) => deps(file).filter((to) => !ON_REQUEST.includes(to))) : all);
    const parts = { files: [...plain.get(page)], seen: [], later: [...(sideOf(page)?.later ?? []), ...all.filter((file) => !atOnce.has(file)).map((file) => names.get(file))] };
    for (const file of all) if (atOnce.has(file)) parts[PICTURE.has(kind(file)) && !named.has(file) ? 'seen' : 'files'].push(names.get(file));
    for (const file of [...parts.files, ...parts.seen, ...parts.later]) kept.set(file, out.get(file));
    kept.set(address(page), out.get(page));
    const name = manifest.shortcuts.find(({ url }) => url === address(page))?.name ?? manifest.name;
    offline[address(page)] = { name, files: parts.files.sort(byName), seen: parts.seen.sort(byName), later: parts.later };
  }
  const copies = Object.fromEntries([...kept].sort(([a], [b]) => byName(a, b)).map(([file, body]) => [file, sha(body).slice(0, 16)]));
  const code = (await readFile(worker ? WORKER : NO_WORKER, 'utf8')).replace(/\r\n/g, '\n');
  const { offline: noConnection, notFound } = await plainPages({
    base: basePath(files.get('index.html')), font: names.get('src/fonts/InstrumentSans.woff2'), icon: names.get('favicon.svg'), sides: manifest.shortcuts,
  });
  out.set('404.html', notFound);
  const build = sha([...out].map(([file, body]) => `${file} ${sha(body)}\n`).sort().join('') + code + noConnection).slice(0, 12);
  const fill = { __BUILD__: build, __COPIES__: copies, __PAGES__: offline, __OFFLINE__: noConnection };
  out.set('sw.js', dropComments(code).replace(/__(?:BUILD|COPIES|PAGES|OFFLINE)__/g, (key) => JSON.stringify(fill[key], null, 1)));
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  out.set('build.json', `${JSON.stringify({ name: 'bias-roulette', version, build })}\n`);
  const spins = Object.fromEntries([...sides].map(([side, { spins: all }]) => [side, all]));
  return { files: new Map([...out].sort(([a], [b]) => byName(a, b))), build, copies: worker ? copies : {}, offline: worker ? offline : {}, spins };
}

/** Is this folder ours to empty: missing, empty, an earlier build, or the default place for one? */
async function clear(output, always) {
  const there = await readdir(output).catch(() => []);
  const mark = await readFile(path.join(output, 'build.json'), 'utf8').then(JSON.parse, () => null);
  if (there.length && !always && mark?.name !== 'bias-roulette') {
    throw new Error(`${output} has other files in it. Choose an empty folder, or one that holds an earlier build.`);
  }
  await Promise.all(there.map((name) => rm(path.join(output, name), { recursive: true, force: true })));
}

export async function buildSite({ root, output, worker = true }) {
  const result = await buildFiles({ root, worker });
  await clear(output, path.resolve(output) === path.resolve(root, '.cache/site'));
  for (const [file, body] of result.files) {
    await mkdir(path.dirname(path.join(output, file)), { recursive: true });
    await writeFile(path.join(output, file), body);
  }
  return result;
}
