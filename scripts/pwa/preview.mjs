// Serves a built folder the way GitHub Pages does: under a sub-path, gzip, ETag, ten minutes of browser cache.
//   npm run build && node scripts/pwa/preview.mjs [folder] [--port 5180]
// The offline copy and the update to a new build behave here as they do on the public site.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const PACKED = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt']);

/**
 * Start the server. `site.root` can be changed while it runs (that is a deploy), `site.reply` can answer a request
 * itself (path, response) => true, `site.log` holds [path, status, bytes] of every answer.
 */
export async function servePages({ root, port = 0, base = '/bias-roulette/' }) {
  const packed = new Map();
  const site = { root: path.resolve(root), reply: null, log: [] };
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const rel = pathname.startsWith(base) ? pathname.slice(base.length) : null;
    const end = (status, headers = {}, body = '') => {
      res.writeHead(status, { 'Cache-Control': 'max-age=600', ...headers });
      res.end(body);
      site.log.push([rel ?? pathname, status, body.length]);
    };
    if (await site.reply?.(rel, res)) return;
    if (rel === null) return end(...(pathname === '/' ? [302, { Location: base }] : [404]));
    const file = path.resolve(site.root, rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel);
    if (file !== site.root && !file.startsWith(site.root + path.sep)) return end(404);
    let body;
    try { body = await readFile(file); } catch (error) {
      if (error.code === 'EISDIR') return end(301, { Location: `${pathname}/` });
      return end(404, { 'Content-Type': TYPES['.html'] }, await readFile(path.join(site.root, '404.html')).catch(() => ''));
    }
    const type = path.extname(file), tag = `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"`;
    const headers = { 'Content-Type': TYPES[type] ?? 'application/octet-stream', ETag: tag };
    if (req.headers['if-none-match'] === tag) return end(304, headers);
    if (PACKED.has(type) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      if (!packed.has(tag)) packed.set(tag, gzipSync(body));
      return end(200, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }, packed.get(tag));
    }
    end(200, headers, body);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  site.url = `http://localhost:${server.address().port}${base}`;
  /** Goes away for good: open connections are cut too. */
  site.close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  return site;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), at = args.indexOf('--port');
  const port = at < 0 ? 5180 : Number(args.splice(at, 2)[1]);
  const site = await servePages({ root: args[0] ?? fileURLToPath(new URL('../../.cache/site', import.meta.url)), port });
  console.log(`The built site is at ${site.url}`);
}
