// The files of a release, from the commit that is checked out:
//   node scripts/release.mjs v2.0.0 [OUTPUT_FOLDER]
// .github/workflows/release.yml runs it for every v* tag. By hand it is a rehearsal: it publishes nothing.
//
//   bias-roulette-2.0.0-site.zip        the built site: serve the folder with any web server
//   bias-roulette-2.0.0-companion.zip   the companion's source; it runs only when unpacked into the same folder as the site
//   SHA256SUMS.txt                      check with: sha256sum -c SHA256SUMS.txt
//   notes.md                            this version's part of CHANGELOG.md, and what each of these files is for
//
// OUTPUT_FOLDER is new, empty, or holds an earlier release, which is replaced. Any other folder is refused and left as it is.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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

/** The end of the release notes. Whoever downloads the companion reads here, before unpacking it, that it needs the site too. */
export const aboutFiles = (version) => `
### Files
- \`bias-roulette-${version}-site.zip\`: the game. Serve its folder with any web server.
- \`bias-roulette-${version}-companion.zip\`: the optional companion. It does not run without the game: unpack both zips into the same folder, then follow \`companion/README.md\` in it.
- \`SHA256SUMS.txt\`: the checksums of both.
`;

/** A tag names the version that package.json and Settings show. */
export function checkVersion(tag, { packageJson, versionJs }) {
  const version = tag?.match(/^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)$/)?.[1];
  if (!version) throw new Error(`"${tag ?? ''}" is not a version tag. Use one like v2.0.0.`);
  const found = { 'package.json': JSON.parse(packageJson).version, 'src/version.js': versionJs.match(/VERSION = '([^']+)'/)?.[1] };
  for (const [file, value] of Object.entries(found)) if (value !== version) throw new Error(`The tag says ${version}, but ${file} says ${value}.`);
  return version;
}

/** The files of an earlier release in this folder, none when it is empty or new. An error when it holds anything else. */
export async function earlierRelease(folder) {
  const names = await readdir(folder).catch((error) => { if (error.code === 'ENOENT') return []; throw error; });
  if (!names.length) return names;
  const sums = await readFile(path.join(folder, 'SHA256SUMS.txt'), 'utf8').catch(() => '');
  const ours = new Set(['SHA256SUMS.txt', 'notes.md', ...[...sums.matchAll(/^[0-9a-f]{64}  (bias-roulette-[\w.-]+\.zip)$/gm)].map((match) => match[1])]);
  if (ours.size === 2 || names.some((name) => !ours.has(name))) {
    throw new Error(`${folder} holds files that are not from an earlier release. Nothing was changed. Choose a new or empty folder.`);
  }
  return names;
}

const git = (args, env, input) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...args], { cwd: root, encoding: 'utf8', input, env: { ...process.env, ...env } }).trim();

async function main([tag, target = '.cache/release']) {
  const read = (file) => readFile(path.join(root, file), 'utf8');
  const version = checkVersion(tag, { packageJson: await read('package.json'), versionJs: await read('src/version.js') });
  const notes = notesFor(await read('CHANGELOG.md'), version) + aboutFiles(version);
  const output = path.resolve(root, target);
  await earlierRelease(output); // before the build, so that a wrong folder is refused at once
  if (git(['status', '--porcelain', '--untracked-files=no'])) throw new Error('There are changes that are not committed. A release holds only what is in the commit.');
  const temp = await mkdtemp(path.join(os.tmpdir(), 'bias-release-'));
  try {
    const site = path.join(temp, 'site'), made = path.join(temp, 'made');
    await mkdir(made);
    execFileSync(process.execPath, ['scripts/build-static.mjs', site], { cwd: root, stdio: 'inherit' });
    const published = (await readdir(site, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())
      .map((entry) => path.relative(site, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')).sort();
    await copyFile(path.join(root, 'LICENSE'), path.join(site, 'LICENSE'));

    // git writes the archives, from a throwaway index and object store: the same commit gives the same archive again.
    const objects = path.resolve(root, git(['rev-parse', '--git-path', 'objects']));
    const index = { GIT_INDEX_FILE: path.join(temp, 'index'), GIT_OBJECT_DIRECTORY: path.join(temp, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects, TZ: 'UTC' };
    await mkdir(index.GIT_OBJECT_DIRECTORY);
    const date = git(['log', '-1', '--format=%cI']);
    const archive = (name, tree) => git(['archive', '--format=zip', `--mtime=${date}`, `--prefix=bias-roulette-${version}/`, '-o', path.join(made, name), tree], index);
    git(['--work-tree', site, 'add', '--all', '--force', '--', ':/'], index);
    archive(`bias-roulette-${version}-site.zip`, git(['write-tree'], index));

    // The companion serves only what site-files.json names. The build gives files names of its own, so this list is the
    // list of the built files, not the one in the repository. Its own licence copy keeps the two archives apart.
    const list = git(['hash-object', '-w', '--stdin'], index, JSON.stringify(published, null, 2) + '\n');
    git(['read-tree', '--empty'], index);
    git(['update-index', '--add', '--index-info'], index, [
      git(['ls-tree', '-r', 'HEAD', '--', 'companion']),
      `100644 blob ${list}\tsite-files.json`,
      `100644 blob ${git(['rev-parse', 'HEAD:LICENSE'])}\tcompanion/LICENSE`,
    ].join('\n') + '\n');
    archive(`bias-roulette-${version}-companion.zip`, git(['write-tree'], index));
    await publish(made, output, [`bias-roulette-${version}-companion.zip`, `bias-roulette-${version}-site.zip`], notes);
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`In ${output}`);
}

/** Put the finished archives in place of an earlier release. Only files of that release are deleted, by name. */
async function publish(made, output, archives, notes) {
  const sums = [];
  for (const name of archives) {
    const data = await readFile(path.join(made, name));
    sums.push(`${createHash('sha256').update(data).digest('hex')}  ${name}\n`);
    console.log(`${name}  ${(data.length / 1e6).toFixed(1)} MB`);
  }
  for (const name of await earlierRelease(output)) await rm(path.join(output, name));
  await mkdir(output, { recursive: true });
  // The sums first: they say which files are ours, also when this is interrupted.
  await writeFile(path.join(output, 'SHA256SUMS.txt'), sums.join(''));
  await writeFile(path.join(output, 'notes.md'), notes);
  for (const name of archives) await copyFile(path.join(made, name), path.join(output, name));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
