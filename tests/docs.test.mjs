// What the documents name is there: files, npm commands, links inside the repository and the headings they lead to.
// Generated reports are read too. Of CHANGELOG.md only the newest version is, because the older ones name what was there then,
// and under its heading "Removed" a file must be gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECKS } from '../pop/src/deck.js';
import { nameOf } from '../pop/src/picks/wheel.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const cloned = existsSync(path.join(root, '.git'));
const skip = !cloned && 'this is not a git clone, so there is no list of files to check';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const files = cloned ? git('ls-files', '-z', '--cached', '--others', '--exclude-standard').filter((file) => existsSync(path.join(root, file))) : [];
const read = (file) => readFileSync(path.join(root, file), 'utf8');

const OURS = /^https:\/\/github\.com\/suramya12\/bias-roulette\/(?:blob|tree)\/main\//i;
const KINDS = 'bat|css|csv|html|js|json|md|mjs|png|py|sh|svg|toml|txt|webmanifest|webp|woff2|yml';
/** npm's own words, which need no line in package.json. */
const NPM = ['ci', 'install', 'version'];
/** Files that are in no clone: the build and the release make them, or an update of the music brings them. */
const MADE = ['sw.js', 'SHA256SUMS.txt', 'notes.md', 'coverage.csv'];

/** The address GitHub gives a heading: "Run it, at home" -> "run-it-at-home". The second one of the same name ends in -1. */
export function anchors(markdown) {
  const seen = new Map();
  return withoutBlocks(markdown).split('\n').flatMap((line) => line.match(/^#{1,6}\s+(.+?)\s*#*$/)?.[1] ?? []).map((heading) => {
    const name = heading.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replaceAll(' ', '-');
    const times = seen.get(name) ?? 0;
    seen.set(name, times + 1);
    return times ? `${name}-${times}` : name;
  });
}
const BLOCK = /^ *(```+|~~~+)([^\n]*)\n([\s\S]*?)^ *\1 *$/gm;
const withoutBlocks = (markdown) => markdown.replace(BLOCK, '');

/**
 * What a document names that is not there. repo: { files, scripts, read, ignored } so that the test below can use a small one.
 * A path may be written from the root of the repository or from the folder of the document.
 */
export function lost(file, markdown, repo) {
  const out = [], folder = path.posix.dirname(file), known = new Set(repo.files), folders = new Set();
  for (const one of repo.files) for (let at = path.posix.dirname(one); at !== '.'; at = path.posix.dirname(at)) folders.add(at);
  const isThere = (name) => { const clean = path.posix.normalize(name).replace(/\/$/, ''); return clean === '.' || known.has(clean) || folders.has(clean); };
  const places = (name) => [...new Set([path.posix.normalize(name), path.posix.join(folder, name)])];
  const named = (name) => {
    if (name.includes('*')) {
      const like = places(name).map((place) => new RegExp(`^${place.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`));
      return repo.files.some((one) => like.some((pattern) => pattern.test(one)));
    }
    if (!name.includes('/') && repo.files.some((one) => path.posix.basename(one) === name)) return true;
    return MADE.includes(name) || places(name).some((place) => isThere(place) || repo.ignored(place));
  };
  const toHeading = (target, heading, link) => {
    if (target.endsWith('.md') && !anchors(target === file ? markdown : repo.read(target)).includes(decodeURIComponent(heading))) out.push(`${file}: no heading for the link ${link}`);
  };

  const text = withoutBlocks(markdown), prose = text.replace(/`[^`\n]*`/g, '');
  const links = [...prose.matchAll(/\]\(\s*<?([^)\s>]+)>?[^)]*\)/g), ...prose.matchAll(/\b(?:src|srcset|href)="([^"\s]+)/g), ...prose.matchAll(/^\[[^\]]+\]:\s*(\S+)/gm)].map((match) => match[1]);
  for (const link of links) {
    const ours = OURS.test(link);
    if (!ours && /^[a-z][a-z+.-]*:/i.test(link)) continue; // another site
    const [address, heading] = link.replace(OURS, '').split('#'), target = !address ? file : ours ? path.posix.normalize(address) : path.posix.join(folder, address);
    if (!isThere(target)) out.push(`${file}: the link ${link} leads nowhere`);
    else if (heading) toHeading(target, heading, link);
  }

  const code = [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]), blocks = [...markdown.matchAll(BLOCK)].map((match) => match[3]);
  for (const words of [...code, ...blocks]) {
    for (const [, run, name] of words.matchAll(/\bnpm (run (?:-s |--silent )?)?([\w:-]+)/g)) {
      if (!Object.hasOwn(repo.scripts, name) && (run || !NPM.includes(name))) out.push(`${file}: there is no "npm ${run ?? ''}${name}"`);
    }
    // Programs with a path. "cd companion" before them, in the same block, is where they start.
    let start = '';
    for (const line of words.split('\n')) {
      const into = line.match(/^\s*cd ([\w./-]+)/)?.[1];
      if (into) { start = path.posix.join(start, into); if (blocks.includes(words) && !words.includes(`/${into}.git`) && !named(into)) out.push(`${file}: no folder ${into}`); }
      for (const [, name] of line.matchAll(/\b(?:node|python3?|bash) ((?:[\w.-]+\/)*[\w.-]+\.(?:mjs|js|py|sh))\b/g)) if (!isThere(path.posix.join(start, name)) && !named(name)) out.push(`${file}: no program ${name}`);
    }
  }
  const PATH = new RegExp(`^(?:[\\w.*@-]+/)+(?:[\\w.*@-]+)?$|^[\\w.*@-]*[\\w*-]\\.(?:${KINDS})$`);
  for (const words of code) {
    const name = words.split('#')[0].replace(/:\d+$/, '');
    if (PATH.test(name) && !named(name)) out.push(`${file}: no file or folder ${name}`);
  }
  return out;
}

const repo = {
  files, read, scripts: JSON.parse(read('package.json')).scripts,
  ignored: (file) => !file.startsWith('..') && spawnSync('git', ['check-ignore', '--no-index', file, `${file.replace(/\/$/, '')}/`], { cwd: root }).status === 0, // made by a command, never committed
};

/** The newest part of the changelog, and what stands there under "Removed". */
export function newest(changelog) {
  const part = changelog.split(/^(?=## )/m)[1] ?? '', [text, ...removed] = part.split(/^(?=### )/m).reduce((all, one) => (/^### Removed\b/.test(one) ? [all[0], ...all.slice(1), one] : [all[0] + one, ...all.slice(1)]), ['']);
  return { text, removed: removed.join('') };
}

test('every file, command, link and heading that a document names is there', { skip }, () => {
  const documents = files.filter((file) => file.endsWith('.md'));
  assert.ok(documents.includes('README.md') && documents.includes('companion/README.md'));
  assert.deepEqual(documents.flatMap((file) => lost(file, file === 'CHANGELOG.md' ? newest(read(file)).text : read(file), repo)), []);
  for (const form of files.filter((file) => file.startsWith('.github/ISSUE_TEMPLATE/'))) {
    assert.deepEqual(lost(form, read(form), repo), []); // a form has no folder of its own on the site: a link in it is a whole address
    assert.doesNotMatch(read(form), /\]\((?!https:)/, form);
  }
});

test('what the changelog calls removed is gone', { skip }, () => {
  const { removed } = newest(read('CHANGELOG.md'));
  for (const [, name] of removed.matchAll(/`([\w./-]+(?:\/|\.\w+))`/g)) assert.ok(!files.some((file) => file === name || file.startsWith(name.endsWith('/') ? name : `${name}/`)), `${name} is still there`);
  for (const [, name] of removed.matchAll(/`npm run ([\w:-]+)`/g)) assert.ok(!Object.hasOwn(repo.scripts, name), `npm run ${name} is still there`);
});

test('the check of the documents finds one broken thing of each kind, and lets the rest pass', () => {
  const small = {
    files: ['README.md', 'docs/guide.md', 'data/seeds/a.txt', 'src/app.js', 'side/tool.mjs'], scripts: { start: '', 'check:data': '' }, ignored: (file) => file.startsWith('.cache/'),
    read: (file) => ({ 'README.md': '# Read me\n', 'docs/guide.md': '# Guide\n\n## Run it, now\n\n## Again\n\n## Again\n\n```sh\n# not a heading\n```\n' })[file],
  };
  const good = ['# Read me', '[a](docs/guide.md) [b](docs/guide.md#run-it-now) [c](docs/guide.md#again-1) [d](#read-me) [e](https://example.com/x#y) <img src="src/app.js" alt="">',
    '[f](https://github.com/suramya12/bias-roulette/blob/main/docs/guide.md#guide)', '`src/app.js`, `app.js`, `src/`, `data/seeds/*.txt`, `.cache/site`, `a/b c`, `OP|ED`, `1.s.x`, `src/app.js:12`', '`npm start`, `npm run check:data`, `npm ci`',
    '```sh', 'cd side', 'node tool.mjs', '```', ''].join('\n');
  assert.deepEqual(lost('README.md', good, small), []);
  assert.deepEqual(lost('docs/guide.md', '# Guide\n[up](../README.md) `src/app.js` `guide.md`', small), []);
  for (const [bad, says] of [
    ['[a](docs/gone.md)', /docs\/gone\.md leads nowhere/], ['<img src="gone.png">', /gone\.png leads nowhere/], ['[a][1]\n\n[1]: gone.md', /gone\.md leads nowhere/],
    ['[a](https://github.com/suramya12/bias-roulette/blob/main/gone.md)', /leads nowhere/],
    ['[a](docs/guide.md#run)', /no heading/], ['[a](#nowhere)', /no heading/], ['[a](docs/guide.md#not-a-heading)', /no heading/],
    ['`src/gone.js`', /no file or folder src\/gone\.js/], ['`gone.js`', /no file or folder gone\.js/], ['`gone/`', /gone\//], ['`data/seeds/*.csv`', /\*\.csv/],
    ['`npm run gone`', /no "npm run gone"/], ['`npm gone`', /no "npm gone"/], ['```sh\nnpm run gone\n```', /no "npm run gone"/], ['```sh\nnode src/gone.mjs\n```', /no program src\/gone\.mjs/], ['```sh\ncd gone\n```', /no folder gone/],
  ]) {
    const found = lost('README.md', `# Read me\n${bad}\n`, small);
    assert.equal(found.length, 1, `${bad}: ${found.join('; ') || 'not found'}`);
    assert.match(found[0], says);
  }
  assert.deepEqual(newest('# Changelog\n\n## 2\nA\n### Removed\n- `x.js`\n### New\nB\n\n## 1\nC\n'), { text: '## 2\nA\n### New\nB\n\n', removed: '### Removed\n- `x.js`\n' });
});

test('the numbers of songs in the README are those of the home page', () => {
  const text = read('README.md');
  for (const [side, { stats }] of Object.entries(JSON.parse(read('data/landing.json')))) {
    assert.equal(text.match(new RegExp(`<!-- ${side} -->(.*?)<!-- -->`))?.[1], stats.join(', '), `${side}: run npm run landing`);
  }
});

// The songs of a side come after its first video (rest() in pop/src/app.js), so a side that was only opened cannot spin without a connection. The offline
// check plays both cases (scripts/pwa/browser-check.mjs). Photos are on Wikimedia, videos on YouTube: neither is in the copy.
test('what is said about playing without a connection holds', () => {
  for (const [file, text] of [['README.md', read('README.md')], ['CHANGELOG.md', newest(read('CHANGELOG.md')).text]]) {
    const line = text.split('\n').find((one) => /can be installed/.test(one)) ?? '';
    assert.match(line, /A side where a video has played once/, file);
    assert.doesNotMatch(line, /\bopened\b/, file);
    assert.match(line, /photos/i, `${file}: photos need a connection too`);
  }
});

// The way to both is a button that a new visitor does not have before the first spin (tests/browser/parts/picks.mjs).
test('the README says where My wheel and Decide together are, in the words on the button', () => {
  const line = read('README.md').split('\n').find((one) => /spin once/.test(one)) ?? '';
  for (const { noun } of Object.values(DECKS)) assert.ok(line.includes(`*${nameOf({ on: 'all', left: false }, noun)}*`), `the button for a side of ${noun}s`);
  assert.match(newest(read('CHANGELOG.md')).text.split('\n').find((one) => /\*\*My wheel\.\*\*/.test(one)) ?? '', /first spin/, 'CHANGELOG.md');
});

/** Command lines of the companion's README that do not run as written, when its environment is not activated and the shell is Windows' cmd. */
export function unrunnable(markdown) {
  const out = [];
  for (const [, , kind, block] of markdown.matchAll(BLOCK)) {
    const at = kind.trim() === 'bat' ? '.venv\\Scripts\\' : '.venv/bin/';
    for (const line of block.split('\n').filter(Boolean)) {
      if (/^(?:cd \w+|node [\w./]+|python3? -m venv \.venv)$/.test(line)) continue;
      if (!line.startsWith(`${at}python `) && !line.startsWith(`${at}bias-companion `)) out.push(`not in the environment: ${line}`);
      if (/\s#/.test(line)) out.push(`cmd takes a comment for arguments: ${line}`);
    }
  }
  for (const [, words] of withoutBlocks(markdown).matchAll(/`((?:bias-companion|python3?|pip) [^`]+)`/g)) out.push(`not in the environment: ${words}`);
  return out;
}

test("every command in the companion's README runs as it is written", () => {
  assert.deepEqual(unrunnable(read('companion/README.md')), []);
  const good = '```bat\ncd companion\npython -m venv .venv\n.venv\\Scripts\\bias-companion serve\n```\n```bash\n.venv/bin/python -m pytest\n```\n`bias-companion`\n';
  assert.deepEqual(unrunnable(good), []);
  for (const bad of ['```bash\nbias-companion list\n```\n', '```bat\n.venv/bin/bias-companion list\n```\n', '```bash\n.venv\\Scripts\\python -m pytest\n```\n', '```bat\n.venv\\Scripts\\bias-companion list a  # search\n```\n', 'Run `bias-companion serve`.\n']) {
    assert.equal(unrunnable(bad).length, 1, bad);
  }
});

test("the companion's README says that a release needs both of its archives in one folder", () => {
  const text = read('companion/README.md'), start = text.slice(text.indexOf('\n## Start it'), text.indexOf('```'));
  assert.match(start, /does not run without the game/);
  assert.match(start, /`-site\.zip`.*`-companion\.zip`.*unpack both into the same folder/, 'before the first command');
});

// "npm run x -- --option" hands the option to the last program of the line only: "a && b" would leave a without it, and say nothing.
test('every npm command is one program, so that its options reach it', () => {
  assert.deepEqual(Object.entries(repo.scripts).filter(([, line]) => /[&|;]/.test(line)), []);
});
