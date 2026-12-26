// For the tests: a copy of what the build reads, with some files changed.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const temporary = async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bias-build-'));
  return { folder, remove: () => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
};

/** `changes`: path -> new text, or a function from the old text to the new one, or to a promise of it. */
export async function copySource(to, changes = {}) {
  const listed = JSON.parse(await readFile(path.join(root, 'site-files.json'), 'utf8'));
  await mkdir(to, { recursive: true });
  for (const file of [...listed, 'site-files.json', 'package.json', 'data/photo-weights.json']) await cp(path.join(root, file), path.join(to, file), { recursive: true });
  for (const [file, change] of Object.entries(changes)) {
    const at = path.join(to, file);
    const text = typeof change === 'function' ? await change(await readFile(at, 'utf8')) : change;
    if (typeof change === 'function' && text === await readFile(at, 'utf8')) throw new Error(`The change to ${file} changed nothing`);
    await mkdir(path.dirname(at), { recursive: true });
    await writeFile(at, text);
  }
  return to;
}
