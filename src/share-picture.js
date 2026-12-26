// What the pictures to send have in common: 1080 x 1350, PNG, drawn in the browser when it is asked for. Nothing is uploaded.
// "I got ..." (share-card.js) and the champion of a cup (pop/src/cup/image.js) are the same page: one quiet line, one name as
// large as it can be, the small lines under it, and below them the dial of the game with its hub. Only what stands in it
// differs. In a chat such a picture is as small as a stamp, so it says one thing.
import { Dial } from '../pop/src/dial.js';
import { FAMILY, fitName, linesOf } from '../pop/src/type.js';

/** The size, the margin, and how high the dial comes up in the middle. */
export const W = 1080, H = 1350, PAD = 72, RIM = 1124;
/** Where the text ends above the dial. */
export const LOW = RIM - 28;
// As in look.css, for light pages. A picture does not turn dark with the page: it goes to somebody else.
export const COLORS = Object.freeze({ ground: '#e6e8ea', face: '#f8f9f9', ink: '#14171a', mid: '#53595f', sleeve: '#14171a', dim: '#8b9197' });
export const ACCENTS = Object.freeze({ kpop: '#d81e62', pop: '#cf4206', anime: '#1f57e0', bollywood: '#06805a' });

const HUB = 104, R = 1300; // from the rim to the hub, and how round it is
// How much larger the dial is than on the page, and there the pixels between ticks and the ticks of a name.
const K = 2.5, PITCH = 14, ZONE = 8;

/** An empty page, with the letters of the site ready. */
export async function newPage() {
  await Promise.all(['600 100px', '600 condensed 100px', '700 condensed 100px', '500 40px'].map((font) => document.fonts?.load(`${font} ${FAMILY}`)));
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, W, H);
  return ctx;
}

/** Nobody else can open these: a name without a dot, a number, and the endings that are kept for one computer or network. */
const PRIVATE = /^[^.]*$|[\d\]]$|\.(local(host)?|lan|internal|test)$/;
/** The address under the word on the hub. A copy of the game on your own computer or network has none that a friend could open. */
export function addressOf(page = location) {
  const { protocol, hostname, host, pathname } = page;
  if (protocol !== 'https:' || PRIVATE.test(hostname)) return '';
  return (host + pathname).replace(/(index\.html)?$/, '').replace(/\/$/, '');
}

/**
 * The dial of the page (../pop/src/dial.js) at rest, and the hub with one or two lines, which on the page is a button.
 * names: round the rim, the first one at the pointer. word: what the hub says. address: smaller, below it.
 */
export function drawDial(ctx, { names = [''], word, address = addressOf(), side }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), dial = new Dial(canvas), accent = ACCENTS[side] ?? COLORS.ink;
  Object.assign(dial, { w: W / K, h: H / K, dpr: K, colors: { face: COLORS.face, ink: COLORS.ink, accent, on: COLORS.face } });
  dial.place({ up: true, cx: W / 2 / K, cy: (RIM + R) / K, R: R / K, hub: (R - HUB) / K, pitch: PITCH, long: 14, names: 1, out: 11, label: 12, mark: 12 });
  dial.engrave({ count: ZONE * names.length, zone: ZONE, label: (i) => names[Math.floor(i / ZONE)], mark: (i) => (i % ZONE ? null : ' ') }, ZONE / 2);
  dial.draw();
  ctx.save();
  ctx.drawImage(canvas, 0, 0);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(W / 2, RIM + R, R - HUB, 0, Math.PI * 2);
  ctx.fill();
  Object.assign(ctx, { fillStyle: COLORS.face, textAlign: 'center', textBaseline: 'middle', letterSpacing: '-1.5px' });
  // The hub is round: the upper corners of a long word must not stand out of it.
  const middle = (RIM + HUB + H) / 2, y = middle - (address ? 18 : 0);
  let size = 54, room;
  do {
    size -= 2;
    ctx.font = `600 ${size}px ${FAMILY}`;
    const deep = y - size * 0.38 - (RIM + HUB); // how far the capitals begin below the top of the hub
    room = 2 * (Math.sqrt(deep * (2 * (R - HUB) - deep)) - 20);
  } while (size > 28 && ctx.measureText(word).width > room);
  ctx.fillText(word, W / 2, y, room);
  Object.assign(ctx, { font: `500 30px ${FAMILY}`, letterSpacing: '0px' });
  ctx.fillText(address, W / 2, middle + 32, W * 0.78); // no wider than the hub is there
  ctx.restore();
}

/** Small text in at most `most` lines, smaller when it does not fit, and only then cut. up: y is where it ends. -> the y below it, or above it with `up` */
export function write(ctx, text, y, { size, least = 22, weight = 500, color = COLORS.ink, most = 1, x = PAD, width = W - PAD * 2, tight = 0, up = false }) {
  let lines;
  for (; ; size -= 2) {
    Object.assign(ctx, { font: `${weight} ${size}px ${FAMILY}`, letterSpacing: `${-tight * size}px` });
    lines = linesOf(text, width, (part) => ctx.measureText(part).width);
    if ((lines.length <= most && lines.every((line) => ctx.measureText(line).width <= width)) || size - 2 < least) break;
  }
  const shown = lines.slice(0, most), fits = (line) => ctx.measureText(line).width <= width;
  if (lines.length > most) shown[most - 1] += '…';
  const lead = size * (size > 60 ? 1.08 : 1.2), high = shown.length * lead, top = up ? y - high : y;
  Object.assign(ctx, { fillStyle: color, textAlign: 'left', textBaseline: 'alphabetic' });
  shown.forEach((line, i) => {
    while (!fits(line) && line.length > 2) line = `${line.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    ctx.fillText(line, x, top + size * 0.82 + i * lead);
  });
  return up ? top : top + high;
}

/** The name in the room from y to `low`, as large as it can be. middle: in the middle of that room, not at its top. -> the y below it */
export function writeName(ctx, name, y, { low, top = 200, middle = false }) {
  // fitName knows sizes up to 200 px, and there is room for twice that: then it measures in half of it.
  const k = top > 200 ? 2 : 1, { size, lines, long } = fitName(name, { w: (W - PAD * 2) / k, h: (low - y) / k, top: top / k }), px = size * k;
  Object.assign(ctx, { font: `600 ${long ? 'condensed ' : ''}${px}px ${FAMILY}`, letterSpacing: `${-px * (long ? 0.02 : 0.035)}px`, fillStyle: COLORS.ink, textAlign: 'left', textBaseline: 'alphabetic' });
  if (middle) y += (low - y - lines.length * px * 1.02) / 2;
  lines.forEach((line, i) => ctx.fillText(line, PAD - px * 0.04, y + px * 0.86 + i * px * 1.02));
  return y + lines.length * px * 1.02;
}

export const toPng = (ctx) => new Promise((resolve, reject) => { ctx.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture came out'))), 'image/png'); });

/** Hand it over: the share sheet where a finger is used and the device takes pictures, a download elsewhere. -> what to tell the visitor */
export async function hand(blob, name, title) {
  const file = new File([blob], name, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], ...(title ? { title } : {}) }); return ''; }
    catch (error) { if (error?.name === 'AbortError') return ''; } // closed by the visitor. Anything else: save it instead
  }
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return 'Picture saved.';
}
