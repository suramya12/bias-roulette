// A folder of its own for a test, gone when the tests of that file have ended.
import { after } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const made = [];
after(() => Promise.all(made.map((folder) => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))));

export async function folder(name) {
  const path = await mkdtemp(join(tmpdir(), `bias-${name}-`));
  made.push(path);
  return path;
}
