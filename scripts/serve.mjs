// Tiny static file server for local play and testing: npm start
// YouTube players need a real http(s) address, so don't open index.html from disk.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { serveStatic } from './static-server.mjs';

// What is published (site-files.json), and the folders the pages are made from. The scripts and the review files stay private.
const read = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), 'utf8'));
const PUBLIC = [...await read('site-files.json'), 'src/', 'data/', 'art/', 'pop/src/', 'pop/data/', 'anime/data/'];

await serveStatic({
  root: fileURLToPath(new URL('..', import.meta.url)),
  port: Number(process.env.PORT) || 5173,
  publicPaths: PUBLIC,
  redirects: new Map(['/kpop', '/pop', '/anime', '/bollywood'].map((side) => [side, side + '/'])),
  name: 'Bias Roulette',
});
