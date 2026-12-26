// The result as a picture to send: 1080 x 1350, PNG, drawn in the browser. Nothing is uploaded anywhere.
// In a chat it is as small as a stamp, so it says one thing: the champion, as large as the name allows. Under it the dial
// of the page, at rest. A video still is drawn whole, with nothing on it. A photo carries its author and licence, like on the page.
import { spoken } from './parts.js';
import { Dial, linesOf } from '../dial.js';
import { photoOf } from '../picture.js';
import { FAMILY, POSTER, fitName, fitPoster } from '../type.js';

const W = 1080, H = 1350, PAD = 72, RIM = 1124;
// the dial on a picture: how much larger than on the page, and there the pixels between ticks and the ticks of a name
const K = 2.5, PITCH = 14, ZONE = 8;
// As in src/look.css, for light pages. A picture does not turn dark with the page: it goes to somebody else.
const GROUND = '#e6e8ea', FACE = '#f8f9f9', INK = '#14171a', MID = '#53595f', SLEEVE = '#14171a', DIM = '#767c82';
const ACCENT = { kpop: '#d81e62', pop: '#cf4206', anime: '#1f57e0', bollywood: '#06805a' };

/** The picture at this address, or null when it does not come in time. Read with CORS, so the canvas stays readable. */
async function fetchImage(src, smallest = 1) {
  if (!src) return null;
  const img = Object.assign(new Image(), { crossOrigin: 'anonymous', referrerPolicy: 'no-referrer', src });
  const late = new Promise((resolve) => { setTimeout(resolve, 6000); });
  await Promise.race([img.decode().catch(() => {}), late]);
  return img.complete && img.naturalWidth >= smallest ? img : null;
}
/** YouTube has a large still for most videos. For the others it sends a grey stand-in of 120 pixels. */
const pictureOf = async (who) => (who.still ? await fetchImage(who.still.replace('mqdefault', 'maxresdefault'), 640) ?? fetchImage(who.still) : fetchImage(photoOf(who.portrait)));

/**
 * The dial of the page (../dial.js) on a picture, and the hub with two lines, which on the page is a button.
 * ctx: a canvas w x h. top: where the rim is in the middle. depth: from the rim to the hub. R: how large the circle is.
 * names: round the rim, the first one at the pointer. word, sub: what the hub says, large and small.
 * colors: { face, ink, accent, on }
 */
export function drawDial(ctx, { w, h, top, depth = 104, R = 1300, names, word, sub = '', colors }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), dial = new Dial(canvas);
  Object.assign(dial, { w: w / K, h: h / K, dpr: K, colors });
  dial.place({ up: true, cx: w / 2 / K, cy: (top + R) / K, R: R / K, hub: (R - depth) / K, pitch: PITCH, long: 14, names: 1, out: 11, label: 12, mark: 12 });
  dial.engrave({ count: ZONE * names.length, zone: ZONE, label: (i) => names[Math.floor(i / ZONE)], mark: (i) => (i % ZONE ? null : ' ') }, ZONE / 2);
  dial.draw();
  ctx.save();
  ctx.drawImage(canvas, 0, 0);
  ctx.fillStyle = colors.accent;
  ctx.beginPath();
  ctx.arc(w / 2, top + R, R - depth, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.on;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const middle = (top + depth + h) / 2;
  ctx.font = `600 52px ${FAMILY}`;
  ctx.letterSpacing = '-1.5px';
  ctx.fillText(word, w / 2, middle - (sub ? 20 : 0));
  ctx.letterSpacing = '0px';
  ctx.font = `500 30px ${FAMILY}`;
  // the hub is an arc: the last argument keeps a long address on it
  ctx.fillText(sub, w / 2, middle + 32, w * 0.78);
  ctx.restore();
}

/** The picture at the top. -> its height */
function drawTop(ctx, who, img) {
  if (img && who.portrait) {
    // Not as wide as the picture: a face would end at the lips. Who took it stands beside it, as in a match.
    const w = 760, h = 660, { naturalWidth: nw, naturalHeight: nh } = img, k = Math.max(w / nw, h / nh), { author, license } = who.portrait ?? {};
    ctx.drawImage(img, (nw - w / k) / 2, (nh - h / k) * 0.08, w / k, h / k, 0, 0, w, h);
    if (author) write(ctx, `Photo: ${author}, ${license}, cropped, Wikimedia Commons`, h, { x: w + 32, width: W - w - 64, size: 24, least: 18, most: 6, color: MID, up: true });
    return h;
  }
  // the name of a song stands below, twice as large
  if (!img && !who.songs) return 0;
  const h = Math.round(W * 9 / 16);
  ctx.fillStyle = img ? '#000' : SLEEVE;
  ctx.fillRect(0, 0, W, h);
  // an old video may have another shape: whole all the same
  if (img) {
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

/** Small text in at most `most` lines, smaller when it does not fit. up: y is where it ends. -> the y below it */
function write(ctx, text, y, { size, least = 22, weight = 500, color = INK, most = 1, x = PAD, width = W - PAD * 2, up = false }) {
  let lines;
  for (; ; size -= 2) {
    ctx.font = `${weight} ${size}px ${FAMILY}`;
    ctx.letterSpacing = '0px';
    lines = linesOf(ctx, text, width);
    if (lines.length <= most || size - 2 < least) break;
  }
  const high = Math.min(lines.length, most) * size * 1.2, top = up ? y - high : y;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  lines.slice(0, most).forEach((line, i) => ctx.fillText(i === most - 1 && lines.length > most ? `${line}…` : line, x, top + size * 0.82 + i * size * 1.2, width));
  return top + high;
}

/** beaten: the names on the champion's way, the last one first. rim: the names of the final four. */
export async function drawPicture({ champion, beaten, rim, label, size, things, side, address }) {
  const [img] = await Promise.all([pictureOf(champion), document.fonts?.load(`600 100px ${FAMILY}`), document.fonts?.load(`600 condensed 100px ${FAMILY}`)]);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, W, H);
  drawDial(ctx, { w: W, h: H, top: RIM, names: rim, word: `Cup of ${size} ${things}`, sub: address, colors: { face: FACE, ink: INK, accent: ACCENT[side], on: FACE } });

  const top = drawTop(ctx, champion, img);
  let y = top + 40;
  // From below: the way to the top, who it is by, and all the room that is left is for the name.
  const path = beaten.length ? `Beat ${new Intl.ListFormat('en', { type: 'conjunction' }).format(beaten)}` : '', low = RIM - 28 - (path ? 76 : 0), by = champion.by ? 76 : 0;
  y = write(ctx, `My ${label} champion`, y, { size: 38, color: MID }) + 4;
  const { size: large, lines, long } = fitName(champion.name, { w: W - PAD * 2, h: low - by - y, top: 200 }), tight = large * (long ? 0.02 : 0.035);
  ctx.font = `600 ${long ? 'condensed ' : ''}${large}px ${FAMILY}`;
  ctx.letterSpacing = `${-tight}px`;
  ctx.fillStyle = INK;
  // no picture: the name has the page to itself
  if (!top) y += (low - by - y - lines.length * large * 1.02) / 2;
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
