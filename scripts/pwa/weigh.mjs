// How much a visitor downloads, worked out from the files of a build.   node scripts/pwa/weigh.mjs [--large]
// The numbers are gzip sizes, as GitHub Pages sends them. The photo of the artist comes from Wikimedia and is counted too, YouTube's own files are not. browser-check.mjs measures the same visit in Chrome.
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { copySource, root, temporary } from './copy-source.mjs';
import { buildFiles } from './site.mjs';

/** KB, up to and with the first video that plays, on every side. */
export const LIMIT = 260;
/** KB of that for the photo of the artist. scripts/photo-weights.mjs picks a size that fits. */
export const PHOTO_LIMIT = 55;
const PACKED = /\.(?:html|js|css|json|webmanifest|svg|txt)$/;

/**
 * -> side -> { visit, spin, later, parts } in KB.
 *   visit  all a first visit loads: the page, the first part of its catalogue, and the worker with what else the copy keeps
 *   spin   the songs of the artist with the most, their photo included
 *   photo  the heaviest photo of them
 *   later  after the first video: every song and every photo
 */
export function weigh({ files, offline, spins }) {
  const size = (file) => (PACKED.test(file) ? gzipSync(files.get(file)) : files.get(file)).length / 1024;
  const sum = (list) => list.reduce((all, file) => all + size(file), 0);
  return Object.fromEntries(Object.entries(offline).filter(([address]) => address).map(([address, { files: own, later }]) => {
    const side = address.slice(0, -1), artists = spins[side];
    return [side, { visit: sum([`${address}index.html`, ...own, 'sw.js']), spin: Math.max(...artists.map(([file, photo]) => size(file) + photo)), photo: Math.max(...artists.map(([, photo]) => photo)), later: sum(later), parts: artists.length }];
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
