// Draws the app icons in icons/ from favicon.svg, with Chrome:  node scripts/pwa/icons.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { launch } from './chrome.mjs';

const root = new URL('../../', import.meta.url);
const svg = await readFile(new URL('favicon.svg', root), 'utf8');
/** full: without the round corners, for systems that cut the icon to their own shape. The dial goes to the edges anyway. */
const ICONS = [
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
  { name: 'icon-full-512.png', size: 512, full: true },
  { name: 'apple-touch-icon.png', size: 180, full: true },
];
if (!svg.includes(' rx="9"')) throw new Error('favicon.svg: the tile has no round corners (rx="9") to take away');

const chrome = await launch();
try {
  const page = await (await chrome.visitor()).tab();
  await mkdir(new URL('icons/', root), { recursive: true });
  for (const { name, size, full } of ICONS) {
    const drawing = (full ? svg.replace(' rx="9"', '') : svg).replace('<svg ', `<svg width="${size}" height="${size}" `);
    const data = await page.eval(`(async () => {
      const image = new Image();
      image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(drawing)});
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} });
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size});
      return canvas.toDataURL('image/png').split(',')[1];
    })()`);
    await writeFile(new URL(`icons/${name}`, root), Buffer.from(data, 'base64'));
    console.log(`icons/${name}`);
  }
} finally { await chrome.close(); }
