// What `npm run build` writes is what the public gets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('the built folder is complete, holds only what a visitor needs, and has no trace of the companion', async () => {
  const site = await mkdtemp(path.join(os.tmpdir(), 'bias-site-'));
  try {
    execFileSync(process.execPath, ['scripts/build-static.mjs', site], { cwd: root });
    const files = (await readdir(site, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())
      .map((entry) => path.relative(site, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
    for (const page of ['index.html', 'kpop/index.html', 'pop/index.html', 'anime/index.html', 'bollywood/index.html']) {
      assert.ok(files.includes(page), page);
      const names = [...(await readFile(path.join(site, page), 'utf8')).matchAll(/(?:src|href)="([^"#?]+)[^"]*"/g)].map((match) => match[1]);
      const lost = names.filter((name) => !/^(https?:|data:|mailto:)/.test(name)).map((name) => path.posix.join(path.posix.dirname(page), name))
        .filter((name) => !existsSync(path.join(site, name)));
      assert.deepEqual(lost, [], `${page} names files that are not in the build`);
    }
    // The local companion is not on the public site. (That no page asks another host for anything is checked in the browser.)
    for (const file of files.filter((name) => /\.(html|js|css|json|webmanifest|svg|txt)$/.test(name))) {
      const text = await readFile(path.join(site, file), 'utf8');
      assert.doesNotMatch(text, file.endsWith('.json') ? /bias.companion|yt-dlp/i : /companion|yt-dlp/i, file);
      assert.doesNotMatch(text, /localhost|127\.0\.0\.1/i, `${file}: the address of a program on the visitor's computer`);
    }
    const unwanted = files.filter((file) => /(^|\/)(scripts|tests?|companion|\.github|art)\//.test(file) || /\.(mjs|md|py|csv)$/.test(file));
    assert.deepEqual(unwanted, [], 'only what a visitor needs');
  } finally {
    await rm(site, { recursive: true, force: true });
  }
});
