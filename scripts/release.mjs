// The files of a release, from the commit that is checked out:
//   node scripts/release.mjs v2.0.0 [OUTPUT_FOLDER]
// .github/workflows/release.yml runs it for every v* tag. By hand it is a rehearsal: it publishes nothing.
//
//   bias-roulette-2.0.0-site.zip        the built site: serve the folder with any web server
//   bias-roulette-2.0.0-companion.zip   the companion's source; unpack it in the same place as the site
//   SHA256SUMS.txt                      check with: sha256sum -c SHA256SUMS.txt
//   notes.md                            this version's part of CHANGELOG.md
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/** The part of the changelog under "## VERSION", or an error that says what is missing. */
export function notesFor(changelog, version) {
  const parts = changelog.split(/^## /m).slice(1);
  const part = parts.find((text) => text.split(/[\s(]/, 1)[0] === version);
  const notes = part?.slice(part.indexOf('\n')).trim();
  if (!notes) throw new Error(`CHANGELOG.md has no text under "## ${version}".`);
  return notes + '\n';
}

/** A tag names the version that package.json and the footer of the site show. */
export function checkVersion(tag, { packageJson, versionJs }) {
  const version = tag?.match(/^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)$/)?.[1];
  if (!version) throw new Error(`"${tag ?? ''}" is not a version tag. Use one like v2.0.0.`);
  const found = { 'package.json': JSON.parse(packageJson).version, 'src/version.js': versionJs.match(/VERSION = '([^']+)'/)?.[1] };
  for (const [file, value] of Object.entries(found)) if (value !== version) throw new Error(`The tag says ${version}, but ${file} says ${value}.`);
  return version;
}

const git = (args, env) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } }).trim();

async function main([tag, target = '.cache/release']) {
  const read = (file) => readFile(path.join(root, file), 'utf8');
  const version = checkVersion(tag, { packageJson: await read('package.json'), versionJs: await read('src/version.js') });
  const notes = notesFor(await read('CHANGELOG.md'), version);
  if (git(['status', '--porcelain', '--untracked-files=no'])) throw new Error('There are changes that are not committed. A release holds only what is in the commit.');
  const output = path.resolve(root, target);
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const temp = await mkdtemp(path.join(os.tmpdir(), 'bias-release-'));
  try {
    const site = path.join(temp, 'site');
    execFileSync(process.execPath, ['scripts/build-static.mjs', site], { cwd: root, stdio: 'inherit' });
    await copyFile(path.join(root, 'LICENSE'), path.join(site, 'LICENSE'));

    // git writes the archives, from a throwaway index and object store: the same commit gives the same archive again.
    const objects = path.resolve(root, git(['rev-parse', '--git-path', 'objects']));
    const index = { GIT_INDEX_FILE: path.join(temp, 'index'), GIT_OBJECT_DIRECTORY: path.join(temp, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects, TZ: 'UTC' };
    await mkdir(index.GIT_OBJECT_DIRECTORY);
    const date = git(['log', '-1', '--format=%cI']);
    const archive = (name, tree) => git(['archive', '--format=zip', `--mtime=${date}`, `--prefix=bias-roulette-${version}/`, '-o', path.join(output, name), tree], index);
    git(['--work-tree', site, 'add', '--all', '--force', '--', ':/'], index);
    archive(`bias-roulette-${version}-site.zip`, git(['write-tree'], index));

    // The companion needs to know which files of the game it may serve; its own licence copy keeps the two archives apart.
    git(['read-tree', '--empty'], index);
    for (const line of git(['ls-tree', '-r', 'HEAD', '--', 'companion', 'site-files.json']).split('\n')) {
      const [, mode, id, file] = line.match(/^(\d+) blob (\w+)\t(.+)$/);
      git(['update-index', '--add', '--cacheinfo', `${mode},${id},${file}`], index);
    }
    git(['update-index', '--add', '--cacheinfo', `100644,${git(['rev-parse', 'HEAD:LICENSE'])},companion/LICENSE`], index);
    archive(`bias-roulette-${version}-companion.zip`, git(['write-tree'], index));
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  const sums = [];
  for (const name of [`bias-roulette-${version}-companion.zip`, `bias-roulette-${version}-site.zip`]) {
    const data = await readFile(path.join(output, name));
    sums.push(`${createHash('sha256').update(data).digest('hex')}  ${name}\n`);
    console.log(`${name}  ${(data.length / 1e6).toFixed(1)} MB`);
  }
  await writeFile(path.join(output, 'SHA256SUMS.txt'), sums.join(''));
  await writeFile(path.join(output, 'notes.md'), notes);
  console.log(`In ${output}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
