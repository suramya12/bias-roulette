// The result as a picture to send: 1080 x 1350, PNG, drawn in the browser. Nothing is uploaded anywhere.
// In a chat it is as small as a stamp, so it says one thing: the champion, as large as the name allows. Under it the dial
// (dial-art.js). A video still is drawn whole, with nothing on it. A photo carries its author and licence, like on the page.
import { spoken } from './parts.js';
import { drawDial } from './dial-art.js';
import { FAMILY, POSTER, fitName, fitPoster } from '../type.js';

const W = 1080, H = 1350, PAD = 72, RIM = 1124;
// As in src/look.css, for light pages. A picture does not turn dark with the page: it goes to somebody else.
const GROUND = '#e6e8ea', FACE = '#f8f9f9', INK = '#14171a', MID = '#53595f', SLEEVE = '#14171a', DIM = '#767c82';
const ACCENT = { kpop: '#d81e62', pop: '#cf4206', anime: '#1f57e0', bollywood: '#06805a' };

/** The picture at this address, or null when it does not come in time. Read with CORS, so the canvas stays readable. */
function fetchImage(src, { smallest = 1, timeout = 6000 } = {}) {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), timeout);
    const done = (value) => { clearTimeout(timer); resolve(value); };
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => done(img.naturalWidth >= smallest ? img : null);
    img.onerror = () => done(null);
    img.src = src;
  });
}
/** YouTube has a large still for most videos. For the others it sends a grey stand-in of 120 pixels. */
const pictureOf = async (who) => (who.still ? await fetchImage(who.still.replace('mqdefault', 'maxresdefault'), { smallest: 640 }) ?? fetchImage(who.still) : fetchImage(who.photo));

/** The picture at the top, over the whole width. -> its height */
function drawTop(ctx, who, img) {
  if (img && who.photo) {
    // Cut to the width; a face is near the top of a portrait.
    const h = Math.round(Math.min(660, Math.max(608, W * img.naturalHeight / img.naturalWidth))), k = W / img.naturalWidth;
    const high = Math.min(img.naturalHeight, h / k), wide = high * W / h;
    ctx.drawImage(img, (img.naturalWidth - wide) / 2, (img.naturalHeight - high) * 0.05, wide, high, 0, 0, W, h);
    return h;
  }
  if (!img && !who.songs) return 0; // the name of a song stands below, twice as large
  const h = Math.round(W * 9 / 16);
  ctx.fillStyle = img ? '#000' : SLEEVE;
  ctx.fillRect(0, 0, W, h);
  if (img) { // an old video may have another shape: whole all the same
    const k = Math.min(W / img.naturalWidth, h / img.naturalHeight), w = img.naturalWidth * k, high = img.naturalHeight * k;
    ctx.drawImage(img, (W - w) / 2, (h - high) / 2, w, high);
    return h;
  }
  const { size, blocks } = fitPoster(who.songs.slice(0, 6), { w: W - PAD * 2, h: h - 96, max: 200 });
  let y = 48;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const { at, size: own = size, lines } of blocks) {
    ctx.font = `${POSTER.weight} condensed ${own}px ${FAMILY}`;
    ctx.letterSpacing = `${-own * POSTER.tight}px`;
    ctx.fillStyle = at % 2 ? DIM : FACE;
    for (const line of lines) { ctx.fillText(line, PAD, y + own * 0.8); y += own * POSTER.lead; }
    y += 14;
  }
  return h;
}

/** Small text in at most `most` lines, smaller when it does not fit. -> the y below it */
function write(ctx, text, y, { size, least = 22, weight = 500, color = INK, most = 1, width = W - PAD * 2 }) {
  let lines;
  for (; ; size -= 2) {
    ctx.font = `${weight} ${size}px ${FAMILY}`;
    ctx.letterSpacing = '0px';
    lines = [''];
    for (const word of text.split(' ')) {
      const next = `${lines.at(-1)} ${word}`.trim();
      if (lines.at(-1) && ctx.measureText(next).width > width) lines.push(word); else lines[lines.length - 1] = next;
    }
    if (lines.length <= most || size - 2 < least) break;
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  lines.slice(0, most).forEach((line, i) => ctx.fillText(i === most - 1 && lines.length > most ? `${line}…` : line, PAD, y + size * 0.82 + i * size * 1.2, width));
  return y + Math.min(lines.length, most) * size * 1.2;
}

/** beaten: the names on the champion's way, the last one first. rim: the names of the final four. */
export async function drawPicture({ champion, beaten, rim, label, size, things, side, address }) {
  const [img] = await Promise.all([pictureOf(champion), document.fonts?.load(`600 100px ${FAMILY}`), document.fonts?.load(`600 condensed 100px ${FAMILY}`)]);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, W, H);
  drawDial(ctx, { w: W, h: H, top: RIM, names: rim, word: `Cup of ${size} ${things}`, sub: address, colors: { face: FACE, ink: INK, accent: ACCENT[side], on: FACE } });

  const top = drawTop(ctx, champion, img), credit = champion.photo && img && champion.portrait?.author ? `Photo: ${champion.portrait.author}, ${champion.portrait.license}, cropped, Wikimedia Commons` : '';
  let y = top + (credit ? 16 : 40);
  if (credit) y = write(ctx, credit, y, { size: 22, least: 18, color: MID }) + 16;
  // From below: the way to the top, who it is by, and all the room that is left is for the name.
  const path = beaten.length ? `Beat ${new Intl.ListFormat('en', { type: 'conjunction' }).format(beaten)}` : '', low = RIM - 28 - (path ? 76 : 0), by = champion.by ? 60 : 0;
  y = write(ctx, `My ${label} champion`, y, { size: 38, color: MID }) + 4;
  const { size: large, lines, long } = fitName(champion.name, { w: W - PAD * 2, h: low - by - y, top: 200 }), tight = large * (long ? 0.02 : 0.035);
  ctx.font = `600 ${long ? 'condensed ' : ''}${large}px ${FAMILY}`;
  ctx.letterSpacing = `${-tight}px`;
  ctx.fillStyle = INK;
  if (!top) y += (low - by - y - lines.length * large * 1.02) / 2; // no picture: the name has the page to itself
  lines.forEach((line, i) => ctx.fillText(line, PAD - large * 0.04, y + large * 0.86 + i * large * 1.02));
  y += lines.length * large * 1.02 + 12;
  if (champion.by) write(ctx, champion.by, y, { size: 44, least: 26 });
  // The rim comes up in the middle, so the small text ends before it.
  if (path) write(ctx, path, low + 4, { size: 28, least: 24, color: MID, most: 2, width: W - PAD * 2 });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'));
}

/** Draw it and hand it over: the share sheet where the device takes pictures, a download elsewhere. -> what to tell the visitor */
export async function savePicture({ champion, end, entrants, cup, config, things, url }) {
  const page = new URL(url);
  const blob = await drawPicture({
    champion, beaten: end.path.map(({ beat }) => entrants[beat].name).reverse(),
    rim: [end.champion, end.runnerUp, ...end.semis].map((slot) => entrants[slot].name),
    label: config.label, size: cup.entrants.length, things, side: config.side, address: (page.host + page.pathname).replace(/\/$/, ''),
  });
  const file = new File([blob], `bias-cup-${config.side}.png`, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `My ${config.label} champion: ${spoken(champion)}` }); return ''; }
    catch (error) { if (error?.name === 'AbortError') return ''; }
  }
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return 'Picture saved.';
}
