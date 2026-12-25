// The result as a picture to send: 1080 x 1350, PNG, drawn in the browser. Nothing is uploaded anywhere.
// A video still is drawn whole, with nothing on it. A photo carries its author and licence, like on the page.
import { spoken } from './parts.js';

const W = 1080, H = 1350, PAD = 80;
const SCENES = { kpop: 'kpop', pop: 'poplatin', anime: 'anime', bollywood: 'bollywood' };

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
  const text = (value, x, y, { width, size, least = size, weight = 500, color = '#f5f2fb', lead = 1.1, most = 1, align = 'left' }) => {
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
  const box = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  /** Fill a box with a picture, cut to its shape. Not for video stills. */
  const cover = (img, x, y, w, h, fy = 0.5) => {
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), sw = w / k, sh = h / k;
    ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * fy, sw, sh, x, y, w, h);
  };
  return { text, box, cover };
}

function drawRecord(ctx, x, y, r, tint) {
  ctx.save();
  ctx.shadowColor = '#000a';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  const shine = ctx.createConicGradient(0.2, x, y);
  [[0, '#0c0c10'], [0.09, '#555461'], [0.15, '#18181b'], [0.3, '#030305'], [0.42, '#35333f'], [0.49, '#13131a'], [0.72, '#08080c'], [0.86, '#484654'], [1, '#0c0c10']].forEach((stop) => shine.addColorStop(...stop));
  ctx.fillStyle = shine;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.restore();
  ctx.lineWidth = 1;
  for (let ring = r * 0.42; ring < r; ring += 5) { ctx.strokeStyle = '#ffffff14'; ctx.beginPath(); ctx.arc(x, y, ring, 0, 7); ctx.stroke(); }
  ctx.strokeStyle = '#ffffff50'; ctx.beginPath(); ctx.arc(x, y, r - 2, 0, 7); ctx.stroke();
  for (const [size, color] of [[0.37, '#09080d'], [0.33, tint], [0.03, '#09080d']]) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r * size, 0, 7); ctx.fill(); }
}

/** A sleeve with its picture; without one it is a plain sleeve, never a broken one. Returns its height. */
function drawSleeve(ctx, { box, cover }, { who, img, scene, x, y, w, edge, r }) {
  const square = !who.still && !!img, pw = w - edge * 2, ph = square ? pw : (pw * 9) / 16, h = ph + edge * 2;
  ctx.save();
  ctx.shadowColor = '#000b'; ctx.shadowBlur = edge * 2; ctx.shadowOffsetY = edge * 0.7;
  ctx.fillStyle = '#191722'; box(x, y, w, h, r); ctx.fill();
  ctx.restore();
  ctx.save();
  box(x, y, w, h, r); ctx.clip();
  if (scene) cover(scene, x, y, w, h);
  ctx.fillStyle = '#09090c55'; ctx.fillRect(x, y, w, h);
  ctx.restore();
  if (img) {
    ctx.save();
    box(x + edge, y + edge, pw, ph, r * 0.5); ctx.clip();
    if (square) cover(img, x + edge, y + edge, pw, ph, 0.22); else ctx.drawImage(img, x + edge, y + edge, pw, ph);
    ctx.restore();
  }
  ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 2; box(x + 1, y + 1, w - 2, h - 2, r); ctx.stroke();
  return h;
}

export async function drawPicture({ champion, four, label, size, things, side, address }) {
  const look = getComputedStyle(document.querySelector('.cup') ?? document.body);
  const tint = look.getPropertyValue('--tint').trim() || '#b693ff', wash = look.getPropertyValue('--wash').trim() || '#2a1c4a';
  const [scene, main, ...small] = await Promise.all([
    fetchImage(new URL(`../../../landing-art/s/${SCENES[side]}-bg.webp`, import.meta.url).href),
    pictureOf(champion, true), ...four.map(({ who }) => pictureOf(who, false)),
    document.fonts?.ready,
  ]);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d'), paint = painter(ctx, look.fontFamily);
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#0c0b11'; ctx.fillRect(0, 0, W, H);
  if (scene) { ctx.globalAlpha = 0.6; paint.cover(scene, 0, 0, W, 900); ctx.globalAlpha = 1; }
  const glow = ctx.createRadialGradient(W * 0.42, 420, 60, W * 0.42, 420, 760);
  glow.addColorStop(0, wash); glow.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.75; ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  const shade = ctx.createLinearGradient(0, 480, 0, 900);
  shade.addColorStop(0, '#0c0b1100'); shade.addColorStop(1, '#0c0b11');
  ctx.fillStyle = shade; ctx.fillRect(0, 480, W, H - 480);

  paint.text(`My ${label} champion`, PAD, 70, { width: 640, size: 46, least: 32, weight: 650, color: tint });
  paint.text(`Cup of ${size} ${things}`, W - PAD, 76, { width: 300, size: 32, weight: 500, color: '#d5d3de', align: 'right' });

  const portrait = !champion.still && !!main;
  const w = portrait ? 520 : 720, edge = 26, h = (portrait ? w - edge * 2 : ((w - edge * 2) * 9) / 16) + edge * 2, top = 156, r = h * 0.5 - 6;
  drawRecord(ctx, PAD + w + r * (portrait ? 0.42 : 0.24), top + h / 2, r, tint);
  drawSleeve(ctx, paint, { who: champion, img: main, scene, x: PAD, y: top, w, edge, r: 18 });

  let y = top + h + 44;
  const room = portrait ? 1 : 2;
  y = paint.text(champion.title, PAD - 3, y, { width: W - PAD * 2, size: 104, least: 54, weight: 800, lead: 1.02, most: room });
  if (champion.by) y = paint.text(champion.by, PAD, y + 12, { width: W - PAD * 2, size: 40, least: 30, weight: 500, color: '#d5d3de', most: 2 });

  const tile = 290, gap = (W - PAD * 2 - tile * 3) / 2, bottom = 936;
  ctx.fillStyle = '#ffffff24'; ctx.fillRect(PAD, bottom - 30, W - PAD * 2, 2);
  paint.text('Also in the final four', PAD, bottom, { width: 600, size: 32, weight: 650 });
  four.forEach(({ who }, i) => {
    const x = PAD + i * (tile + gap), img = small[i], still = !!who.still;
    const tw = still || !img ? tile : 178;
    const height = drawSleeve(ctx, paint, { who, img, scene, x, y: bottom + 54, w: tw, edge: 10, r: 10 });
    paint.text(who.title, x, bottom + 54 + height + 16, { width: tile, size: 28, least: 24, weight: 650, most: 2 });
  });
  const credits = [champion, ...four.map(({ who }) => who)];
  const photos = [...new Set(credits.filter((who) => who.photo && who.portrait?.author).map((who) => `${who.portrait.author} (${who.portrait.license})`))];
  const credit = photos.length ? `Photos, cropped, Wikimedia Commons: ${photos.join(', ')}` : credits.some((who) => who.still) ? 'Video stills from YouTube' : '';
  paint.text(address, PAD, H - 78 - (photos.length ? 26 : 0), { width: photos.length ? W - PAD * 2 : 620, size: 30, least: 22, weight: 650, color: '#beff4d' });
  if (photos.length) paint.text(credit, PAD, H - 62, { width: W - PAD * 2, size: 20, least: 16, color: '#a9a5b8', most: 2 });
  else paint.text(credit, W - PAD, H - 73, { width: 320, size: 22, color: '#a9a5b8', align: 'right' });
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
