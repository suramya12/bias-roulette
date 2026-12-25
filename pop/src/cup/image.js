// The result as a picture to send: 1080 x 1350, PNG, drawn in the browser. Nothing is uploaded anywhere.
// A video still is drawn whole, with nothing on it. A photo carries its author and licence, like on the page.
import { spoken } from './parts.js';

const W = 1080, H = 1350, PAD = 80;
const GROUND = '#e6e8ea', FACE = '#f8f9f9', INK = '#14171a', MID = '#53595f', SLEEVE = '#14171a';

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
/** YouTube has a large still for nine videos in ten. For the others it sends a grey stand-in of 120 pixels. */
async function largeStill(who) {
  return await fetchImage(who.still.replace('mqdefault', 'maxresdefault'), { smallest: 640 }) ?? fetchImage(who.still);
}
const pictureOf = (who, large) => (who.still ? (large ? largeStill(who) : fetchImage(who.still)) : fetchImage(who.photo));

/** Break a text into lines of at most `width`. A single word that is too long is broken too. */
export function wrapText(text, width, measure) {
  const lines = [];
  let line = '';
  for (let word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) { line = next; continue; }
    if (line) lines.push(line);
    while (measure(word) > width) {
      const letters = [...word];
      let n = letters.length - 1;
      while (n > 1 && measure(letters.slice(0, n).join('')) > width) n--;
      lines.push(letters.slice(0, n).join(''));
      word = letters.slice(n).join('');
      if (letters.length === 1) break;
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

function painter(ctx, font) {
  const face = (size, weight) => { ctx.font = `${weight} ${size}px ${font}`; ctx.letterSpacing = weight > 650 ? `${-size * 0.035}px` : '0px'; };
  /** Text in at most `most` lines, as large as fits between the two sizes. Returns the y below it. */
  const text = (value, x, y, { width, size, least = size, weight = 500, color = INK, lead = 1.1, most = 1, align = 'left' }) => {
    let lines;
    for (; ; size -= 2) {
      face(size, weight);
      lines = wrapText(value, width, (part) => ctx.measureText(part).width);
      if (lines.length <= most || size - 2 < least) break;
    }
    if (lines.length > most) lines = [...lines.slice(0, most - 1), lines.slice(most - 1).join(' ').slice(0, 60).trimEnd() + '…'];
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    lines.forEach((line, i) => ctx.fillText(line, x, y + size * 0.82 + i * size * lead, width));
    return y + lines.length * size * lead;
  };
  /** Fill a box with a picture, cut to its shape. Not for video stills. */
  const cover = (img, x, y, w, h, fy = 0.08) => {
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), sw = w / k, sh = h / k;
    ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * fy, sw, sh, x, y, w, h);
  };
  return { text, cover };
}

/** The picture of an entrant, w wide: a still whole, a photo cut to 4 by 5, and a black sleeve where there is none. Returns its height. */
function drawEntrant(ctx, { text, cover }, { who, img, x, y, w }) {
  const h = who.still || !img ? (w * 9) / 16 : (w * 5) / 4;
  ctx.fillStyle = SLEEVE; ctx.fillRect(x, y, w, h);
  if (img && who.still) ctx.drawImage(img, x, y, w, h); else if (img) cover(img, x, y, w, h);
  else text(who.title, x + w * 0.06, y + w * 0.05, { width: w * 0.88, size: Math.round(w * 0.16), least: 20, weight: 700, color: FACE, lead: 0.95, most: 3 });
  return h;
}

export async function drawPicture({ champion, four, label, size, things, side, address }) {
  const look = getComputedStyle(document.body);
  const accent = { kpop: '#d81e62', pop: '#cf4206', anime: '#1f57e0', bollywood: '#06805a' }[side]; // as in look.css, for light pages
  const [main, ...small] = await Promise.all([pictureOf(champion, true), ...four.map(({ who }) => pictureOf(who, false)), document.fonts?.ready]);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d'), paint = painter(ctx, look.fontFamily);
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = GROUND; ctx.fillRect(0, 0, W, H);

  paint.text(`My ${label} champion`, PAD, 70, { width: 600, size: 44, least: 32, weight: 600 });
  paint.text(`Cup of ${size} ${things}`, W - PAD, 78, { width: 320, size: 32, color: MID, align: 'right' });
  const portrait = !champion.still && !!main, top = 156, w = portrait ? 392 : 760, h = drawEntrant(ctx, paint, { who: champion, img: main, x: PAD, y: top, w });
  // The line under the name is the pointer of the dial.
  let y = portrait ? top : top + h + 32;
  const x = portrait ? PAD + w + 40 : PAD, width = W - PAD - x;
  y = paint.text(champion.title, x - 3, y, { width, size: 104, least: 54, weight: 600, lead: 1.0, most: portrait ? 4 : 2 });
  ctx.fillStyle = accent; ctx.fillRect(x, y + 14, W - x, 6);
  if (champion.by) paint.text(champion.by, x, y + 36, { width, size: 36, least: 28, color: MID, most: 2 });

  const tile = 290, gap = (W - PAD * 2 - tile * 3) / 2, bottom = 936;
  paint.text('Also in the final four', PAD, bottom, { width: 600, size: 32, weight: 600 });
  four.forEach(({ who }, i) => {
    const left = PAD + i * (tile + gap), img = small[i], tw = who.still || !img ? tile : 150;
    const height = drawEntrant(ctx, paint, { who, img, x: left, y: bottom + 54, w: tw });
    if (img) paint.text(who.title, left, bottom + 54 + height + 16, { width: tile, size: 28, least: 24, weight: 600, most: 2 });
  });
  const credits = [champion, ...four.map(({ who }) => who)];
  const photos = [...new Set(credits.filter((who) => who.photo && who.portrait?.author).map((who) => `${who.portrait.author} (${who.portrait.license})`))];
  const credit = photos.length ? `Photos, cropped, Wikimedia Commons: ${photos.join(', ')}` : credits.some((who) => who.still) ? 'Video stills from YouTube' : '';
  paint.text(address, PAD, H - 78 - (photos.length ? 26 : 0), { width: photos.length ? W - PAD * 2 : 620, size: 30, least: 22, weight: 600 });
  if (photos.length) paint.text(credit, PAD, H - 62, { width: W - PAD * 2, size: 20, least: 16, color: MID, most: 2 });
  else paint.text(credit, W - PAD, H - 73, { width: 320, size: 22, color: MID, align: 'right' });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'));
}

/** Draw it and hand it over: the share sheet where the device takes pictures, a download elsewhere. -> what to tell the visitor */
export async function savePicture({ champion, end, entrants, cup, config, things, url }) {
  const lost = [end.runnerUp, ...end.semis].map((slot) => ({ who: entrants[slot] }));
  const page = new URL(url);
  const blob = await drawPicture({
    champion, four: lost, label: config.label, size: cup.entrants.length, things, side: config.side,
    address: (page.host + page.pathname).replace(/\/$/, ''),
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
