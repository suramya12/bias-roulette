// Serve a built folder the way GitHub Pages does: everything in it. PORT=5173 node tests/browser/serve-folder.mjs FOLDER
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { serveStatic } from '../../scripts/static-server.mjs';

const root = path.resolve(process.argv[2]);
const entries = await readdir(root, { withFileTypes: true });
await serveStatic({
  root,
  port: Number(process.env.PORT) || 5173,
  publicPaths: entries.map((entry) => entry.name + (entry.isDirectory() ? '/' : '')),
  redirects: new Map(['/kpop', '/pop', '/anime', '/bollywood'].map((side) => [side, side + '/'])),
  name: 'The built site',
});
