// How much a visitor downloads, worked out from the files of a build.   node scripts/pwa/weigh.mjs [--large]
// The numbers are gzip sizes, as GitHub Pages sends them. browser-check.mjs measures the same visit in Chrome.
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { copySource, root, temporary } from './copy-source.mjs';
import { buildFiles } from './site.mjs';

/** KB, up to and with the first video that plays, on every side. */
export const LIMIT = 260;
const PACKED = /\.(?:html|js|css|json|webmanifest|svg|txt)$/;

/**
 * -> side -> { visit, spin, later, parts } in KB.
 *   visit  all a first visit loads: the page, the first part of its catalogue, and the worker with what else the copy keeps
 *   spin   the songs and the photo of the artist with the most
 *   later  after the first video: every song and every photo
 */
export function weigh({ files, offline }) {
  const size = (file) => (PACKED.test(file) ? gzipSync(files.get(file)) : files.get(file)).length / 1024;
  const sum = (list) => list.reduce((all, file) => all + size(file), 0);
  return Object.fromEntries(Object.entries(offline).filter(([address]) => address).map(([address, { files: own, later }]) => {
    const artists = [...files.keys()].filter((file) => file.startsWith(`${address}data/artists/`));
    return [address.slice(0, -1), { visit: sum([`${address}index.html`, ...own, 'sw.js']), spin: Math.max(...artists.map(size)), later: sum(later), parts: artists.length }];
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const large = process.argv.includes('--large'), { folder, remove } = await temporary();
  try {
    if (large) await copySource(folder, (await import('./large.mjs')).grown((await import('./large.mjs')).LARGE));
    for (const [side, { visit, spin, later, parts }] of Object.entries(weigh(await buildFiles({ root: large ? folder : root })))) {
      console.log(`${side.padEnd(10)} ${(visit + spin).toFixed(0).padStart(4)} KB up to the first video (limit ${LIMIT}), ${later.toFixed(0).padStart(4)} KB after it, ${parts} artists`);
    }
  } finally { await remove(); }
}
