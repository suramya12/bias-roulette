import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aboutFiles, checkVersion, earlierRelease, notesFor } from '../scripts/release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

const files = (version, shown = version) => ({ packageJson: JSON.stringify({ version }), versionJs: `export const VERSION = '${shown}';\n` });

test('a release needs a version tag that package.json and the site agree with', () => {
  assert.equal(checkVersion('v2.0.0', files('2.0.0')), '2.0.0');
  assert.equal(checkVersion('v2.1.0-rc.1', files('2.1.0-rc.1')), '2.1.0-rc.1');
  for (const tag of [undefined, '', '2.0.0', 'v2', 'v2.0.0; rm', 'version-2.0.0']) assert.throws(() => checkVersion(tag, files('2.0.0')), /not a version tag/);
  assert.throws(() => checkVersion('v2.0.1', files('2.0.0')), /package\.json says 2\.0\.0/);
  assert.throws(() => checkVersion('v2.0.0', files('2.0.0', '1.2.0')), /src\/version\.js says 1\.2\.0/);
});

test('release notes are the text under the version in the changelog, and nothing else', () => {
  const changelog = '# Changelog\n\n## 2.0.0 (2027-01-02)\n\n### New\n- Cups.\n\n## 1.2.0 (2026-12-14)\n\n- Older.\n\n## 1.1.1\n';
  assert.equal(notesFor(changelog, '2.0.0'), '### New\n- Cups.\n');
  assert.equal(notesFor(changelog, '1.2.0'), '- Older.\n');
  for (const version of ['2.0', '3.0.0', '1.1.1']) assert.throws(() => notesFor(changelog, version), /has no text under/);
});

test('the release notes say that the companion needs both archives in one folder', () => {
  const line = aboutFiles('2.0.0').split('\n').find((one) => one.includes('`bias-roulette-2.0.0-companion.zip`')) ?? '';
  assert.match(line, /does not run without the game: unpack both zips into the same folder/);
  assert.match(aboutFiles('2.0.0'), /`bias-roulette-2\.0\.0-site\.zip`/);
});

test('package.json, package-lock.json, src/version.js and the changelog name the same version', async () => {
  const read = (file) => readFile(path.join(root, file), 'utf8'), packageJson = await read('package.json'), { version } = JSON.parse(packageJson), lock = JSON.parse(await read('package-lock.json'));
  assert.equal(checkVersion(`v${version}`, { packageJson, versionJs: await read('src/version.js') }), version);
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version]);
  // "Unreleased" may stand above it between two releases.
  const [newest] = [...(await read('CHANGELOG.md')).matchAll(/^## (.+)$/gm)].map((match) => match[1]).filter((heading) => heading !== 'Unreleased');
  assert.match(newest, /^\d+\.\d+\.\d+ \(\d{4}-\d{2}-\d{2}\)$/);
  assert.equal(newest.split(' ')[0], version);
});

/** A folder with these files (path -> text), removed after the test. */
async function folderWith(t, files) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'bias-release-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await writeFile(path.join(folder, name), text);
  }
  return folder;
}
const RELEASE = {
  'SHA256SUMS.txt': ['companion', 'site'].map((part) => `${'0a'.repeat(32)}  bias-roulette-1.1.0-${part}.zip\n`).join(''),
  'notes.md': 'Old.\n', 'bias-roulette-1.1.0-companion.zip': 'c', 'bias-roulette-1.1.0-site.zip': 's',
};

test('npm run release refuses a folder with other files in it and deletes nothing', async (t) => {
  const mine = await folderWith(t, { 'notes.txt': 'mine', 'photos/mine.txt': 'mine too' });
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const run = spawnSync(process.execPath, ['scripts/release.mjs', `v${version}`, mine], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /holds files that are not from an earlier release\. Nothing was changed/);
  assert.deepEqual((await readdir(mine)).sort(), ['notes.txt', 'photos']);
  assert.equal(await readFile(path.join(mine, 'photos/mine.txt'), 'utf8'), 'mine too');
});

test('only a new, empty or earlier release folder may be written to', async (t) => {
  const empty = await folderWith(t, {});
  assert.deepEqual(await earlierRelease(empty), []);
  assert.deepEqual(await earlierRelease(path.join(empty, 'new')), []);
  assert.deepEqual((await earlierRelease(await folderWith(t, RELEASE))).sort(), Object.keys(RELEASE).sort());
  const refused = [root, path.join(root, '..'), ...await Promise.all([
    { ...RELEASE, 'photo.jpg': 'mine' }, { ...RELEASE, 'bias-roulette-0.9.0-site.zip': 'not in the sums' },
    { 'notes.md': 'my own notes' }, { 'SHA256SUMS.txt': `${'0a'.repeat(32)}  other.iso\n`, 'other.iso': 'mine' },
  ].map((files) => folderWith(t, files)))];
  for (const folder of refused) await assert.rejects(earlierRelease(folder), /not from an earlier release/, folder);
});
