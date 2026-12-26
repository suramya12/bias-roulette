// The import graph of the repository: every import leads somewhere, and no code file is left that nothing uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const cloned = existsSync(path.join(root, '.git'));
const skip = !cloned && 'this is not a git clone, so there is no list of files to check';
// Files that are new and not committed yet count too.
const files = !cloned ? [] : execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter((file) => file && existsSync(path.join(root, file)));
const PAGES = ['index.html', 'kpop/index.html', 'pop/index.html', 'anime/index.html', 'bollywood/index.html'];
const published = JSON.parse(read('site-files.json'));

// A tool that is run by hand says so in its first lines: "node path/to/tool.mjs". Any other program needs a command in package.json.
const head = (file) => read(file).split('\n', 12).filter((line) => line.startsWith('//')).join('\n');
const byHand = files.filter((file) => file.endsWith('.mjs') && head(file).includes(`node ${file}`));
const forTests = (file) => /\.test\.m?js$/.test(file) || file.startsWith('tests/') || /^\/\/ For the tests\b/.test(head(file));

/** The repository files that a file names: imports, new URL(..., import.meta.url), and in pages and styles src, href and url(). */
function references(file) {
  const text = read(file).replace(/^\s*(\/\/|\*).*$/gm, '');
  const patterns = /\.(html|css)$/.test(file) ? [/(?:src|href)="([^"]+)"/g, /url\(['"]?([^'")]+)/g]
    : [/\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*\(?\s*['"`]([^'"`]+)['"`]/g, /new URL\(\s*['"`]([^'"`]+)['"`]\s*,\s*import\.meta\.url/g];
  const found = patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]));
  return found.filter((name) => !/^(#|\/|node:|data:|https?:|mailto:)/.test(name) && !name.includes('${'))
    .map((name) => name.split(/[?#]/)[0]).filter((name) => /\.\w+$/.test(name))
    .map((name) => path.posix.join(path.posix.dirname(file), name));
}
const CODE = /\.(js|mjs|css|html)$/;
function reach(starts) {
  const seen = new Set(), todo = [...starts];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file) || !files.includes(file)) continue;
    seen.add(file);
    if (CODE.test(file)) todo.push(...references(file));
  }
  return seen;
}
const listed = (file) => published.some((entry) => file === entry || (entry.endsWith('/') && file.startsWith(entry)));
const isTest = (file) => /\.test\.m?js$/.test(file) || file.startsWith('tests/browser/parts/');

test('every file that code or a page names exists', { skip }, () => {
  const lost = files.filter((file) => CODE.test(file)).flatMap((file) => references(file)
    .filter((name) => !/^(\.\.|\.cache|node_modules)\//.test(name) && !existsSync(path.join(root, name))).map((name) => `${file}: ${name}`));
  assert.deepEqual(lost, []);
});

test('everything a page loads is published, and every published script is loaded by a page', { skip }, () => {
  const loaded = reach(PAGES);
  assert.deepEqual([...loaded].filter((file) => !listed(file)), [], 'loaded by a page and missing in site-files.json');
  // The companion's page script takes a file of the game by its address: import('/src/...').
  const companion = files.filter((file) => file.startsWith('companion/bias_companion/web/') && file.endsWith('.js')).map(read).join('\n');
  assert.deepEqual(files.filter((file) => CODE.test(file) && listed(file) && !loaded.has(file) && !companion.includes(`'/${file}'`)), [], 'published and loaded by no page');
});

test('no code file is unused', { skip }, () => {
  const commands = [read('package.json'), read('tests/browser/harness.mjs'), ...files.filter((file) => file.startsWith('.github/workflows/')).map(read)].join('\n');
  const named = files.filter((file) => CODE.test(file) && commands.includes(file));
  const companion = files.filter((file) => file.startsWith('companion/')); // served by its own program, checked by its own tests
  const used = reach([...PAGES, ...named, ...byHand, ...files.filter(isTest), ...companion]);
  // A program only its own test imports is still unused.
  const real = reach([...PAGES, ...named, ...byHand, ...companion]);
  const unused = files.filter((file) => CODE.test(file) && !used.has(file));
  const testedOnly = [...used].filter((file) => CODE.test(file) && !real.has(file) && !forTests(file));
  assert.deepEqual([...unused, ...testedOnly], []);
});

test('every script can load all its imports', { skip }, async () => {
  // Modules are linked, names included, before the first one runs. The first one ends the program, so no script does its work.
  const scripts = files.filter((file) => /(^|\/)scripts\/.*\.mjs$/.test(file));
  assert.ok(scripts.length > 15);
  const source = ["import 'data:text/javascript,process.exit(0)';", ...scripts.map((file) => `import ${JSON.stringify(pathToFileURL(path.join(root, file)).href)};`)].join('\n');
  await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', source], { cwd: root });
});

test('every file and folder the licence names is there, and so is the licence of each font', { skip }, () => {
  const text = read('LICENSE'), named = [...text.matchAll(/(?<![\w/.])[\w./-]*(?:\/|\.(?:svg|png|js|json|txt|woff2|css|md))(?![\w/])/g)].map(([name]) => name).filter((name) => name !== '/');
  assert.ok(named.includes('art/') && named.includes('favicon.svg'), named.join());
  const missing = named.filter((name) => !files.some((file) => (name.endsWith('/') ? file.startsWith(name) || file.includes(`/${name}`) : file === name || file.endsWith(`/${name}`))));
  assert.deepEqual(missing, []);
  for (const font of files.filter((file) => /\.(woff2?|ttf|otf)$/.test(file))) assert.ok(named.includes(font), `${font} has a licence of its own: name it in LICENSE`);
});
