// The two pages that stand alone: "No connection" (drawn by worker.js when nothing else can be) and 404.html, which the
// host shows for an address that leads nowhere. Both are plain.html, one file with no other needed: at that moment none
// may come. The font and the icon are the site's own, named by their full path, because a 404 page has no folder.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const RETRY = `document.querySelector('button').addEventListener('click', () => location.reload());
addEventListener('online', () => setTimeout(() => { if (navigator.onLine) location.reload(); }, 1000));`;
const sum = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** The path of the site on its host, from the address the home page gives for itself. */
export const basePath = (home) => new URL(home.match(/property="og:url" content="([^"]+)"/)[1]).pathname;

/** @returns {Promise<{ offline: string, notFound: string }>} `offline` still has {{side}}, {{text}} and {{rows}} open. */
export async function plainPages({ base, font, icon, sides }) {
  const page = (await readFile(new URL('./plain.html', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const fill = (values) => {
    const html = Object.entries({ icon: base + icon, font: base + font, ...values }).reduce((text, [name, value]) => text.replaceAll(`{{${name}}}`, () => value), page);
    const script = values.script ? ` script-src ${sum(RETRY)};` : '';
    return html.replace('{{policy}}', `default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${sum(html.match(/<style>([^]*?)<\/style>/)[1])}; font-src 'self'; img-src 'self';${script}`);
  };
  const row = ({ url, name }) => `<li><a href="${base}${url}">${name.replace(/&/g, '&amp;')}</a></li>`;
  return {
    offline: fill({ title: 'No connection', script: `<script>${RETRY}</script>\n` }),
    notFound: fill({ title: 'Nothing here', side: '', script: '', text: '<p>This address leads to no page.</p>', rows: [{ url: '', name: 'Home' }, ...sides].map(row).join('') }),
  };
}
