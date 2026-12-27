// Draws the picture that a link to the site shows in a chat or a post, from the dials of the home page, with Chrome:
//   node scripts/social-picture.mjs
// og.png (1200 x 630) is for the site, .github/social-preview.png (1280 x 640) for the repository: a person uploads that
// one on GitHub under Settings, Social preview. A chat shows them about 400 px wide, so there are five names and no more.
import { readFile, writeFile } from 'node:fs/promises';
import { launch } from './pwa/chrome.mjs';

const root = new URL('../', import.meta.url);
const read = (file) => readFile(new URL(file, root));
const landing = JSON.parse(await read('data/landing.json'));
const font = (await read('src/fonts/InstrumentSans.woff2')).toString('base64');
const SIDES = [['kpop', 'K-pop', '#d81e62'], ['pop', 'Pop & Latin', '#cf4206'], ['anime', 'Anime', '#1f57e0'], ['bollywood', 'Bollywood', '#06805a']]
  .map(([side, name, color]) => ({ name, color, count: Number.parseInt(landing[side].stats[0].replaceAll(',', ''), 10) }));

/** Runs in the page. */
function draw(W, H, sides) {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d');
  const write = (text, y, size, tight) => {
    Object.assign(ctx, { font: `600 ${size}px Dial`, letterSpacing: `${-size * tight}px`, textAlign: 'center', textBaseline: 'alphabetic', fillStyle: '#14171a' });
    ctx.fillText(text, W / 2 - size * tight / 2, y);
  };
  ctx.fillStyle = '#e6e8ea';
  ctx.fillRect(0, 0, W, H);
  write('Bias Roulette', 128, 112, 0.045);
  const first = 184, room = (H - first) / 4, bottom = first + 1100;
  sides.forEach(({ name, color, count }, k) => {
    const rim = first + room * k, R = bottom - rim, step = Math.PI * 2 / count;
    ctx.save();
    ctx.translate(W / 2, bottom);
    ctx.fillStyle = '#f8f9f9';
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7d8286';
    for (let i = 1; i < count; i++) {
      ctx.save();
      ctx.rotate(i * step);
      ctx.fillRect(-1.5, -R, 3, 20);
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = color;
    ctx.fillRect(W / 2 - 3, rim - 8, 6, 38);
    write(name, rim + room * 0.73, 56, 0.035);
  });
  return canvas.toDataURL('image/png').split(',')[1];
}

const chrome = await launch();
try {
  const page = await (await chrome.visitor()).tab();
  await page.eval(`(async () => { const face = new FontFace('Dial', 'url(data:font/woff2;base64,${font})', { weight: '400 700' }); await face.load(); document.fonts.add(face); })()`);
  for (const [file, W, H] of [['og.png', 1200, 630], ['.github/social-preview.png', 1280, 640]]) {
    const data = Buffer.from(await page.eval(`(${draw})(${W}, ${H}, ${JSON.stringify(SIDES)})`), 'base64');
    await writeFile(new URL(file, root), data);
    console.log(`${file}, ${W} x ${H}, ${Math.round(data.length / 1024)} KB`);
  }
} finally { await chrome.close(); }
