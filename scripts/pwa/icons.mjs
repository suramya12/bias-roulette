// Draws the app icons in icons/ from favicon.svg, with Chrome:  node scripts/pwa/icons.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { launch } from './chrome.mjs';

const root = new URL('../../', import.meta.url);
const svg = await readFile(new URL('favicon.svg', root), 'utf8');
const lime = svg.match(/<circle[^>]*fill="(#\w+)"/)[1];
/** full: the colour goes to the edges, for systems that cut the icon to their own shape. */
const ICONS = [
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
  { name: 'icon-full-512.png', size: 512, full: true },
  { name: 'apple-touch-icon.png', size: 180, full: true },
];

const chrome = await launch();
try {
  const page = await (await chrome.visitor()).tab();
  await mkdir(new URL('icons/', root), { recursive: true });
  for (const { name, size, full } of ICONS) {
    const data = await page.eval(`(async () => {
      const image = new Image();
      image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg.replace('<svg ', `<svg width="${size}" height="${size}" `))});
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} });
      const ctx = canvas.getContext('2d');
      if (${!!full}) { ctx.fillStyle = '${lime}'; ctx.fillRect(0, 0, ${size}, ${size}); }
      ctx.drawImage(image, 0, 0, ${size}, ${size});
      return canvas.toDataURL('image/png').split(',')[1];
    })()`);
    await writeFile(new URL(`icons/${name}`, root), Buffer.from(data, 'base64'));
    console.log(`icons/${name}`);
  }
} finally { await chrome.close(); }
