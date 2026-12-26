// "I got ..." as a picture to send: 1080 x 1350, PNG, drawn in the browser when it is asked for. Nothing is uploaded.
// In a chat it is as small as a stamp, so it says one thing: the name, as large as it can be, on top of the dial it came
// from. The song is in the middle of the dial. No photo and no video still: the letters are enough, and they are free.
import { FAMILY, bare, fitName } from '../pop/src/type.js';

const W = 1080, H = 1350, PAD = 64;
const RIM = 836, HUB = 960, R = 1300, STEP = Math.PI * 2 / 170; // where the dial begins, where its middle begins, how round it is
// As in look.css, for light pages. A picture does not turn dark with the page: it goes to somebody else.
const GROUND = '#e6e8ea', FACE = '#f8f9f9', INK = '#14171a', MID = '#53595f';
const ACCENT = { kpop: '#d81e62', pop: '#cf4206', anime: '#1f57e0', bollywood: '#06805a' };

/** Lines in the middle of the room of w x h that begins at `y`, as large as it allows. */
function large(ctx, text, { y, w, h, top, color }) {
  // fitName knows sizes up to 200 px. The picture has room for twice that: measure in half of it.
  const { size, lines, long } = fitName(text, { w: w / 2, h: h / 2, top: top / 2 }), px = size * 2, tight = px * (long ? 0.02 : 0.035);
  Object.assign(ctx, { font: `600 ${long ? 'condensed ' : ''}${px}px ${FAMILY}`, letterSpacing: `${-tight}px`, fillStyle: color, textAlign: 'center', textBaseline: 'alphabetic' });
  y += (h - lines.length * px * 1.02) / 2;
  lines.forEach((line, i) => ctx.fillText(line, W / 2 - tight / 2, y + px * 0.86 + i * px * 1.02));
}
/** One small line, smaller when it is too long, and at last cut. */
function small(ctx, text, { y, size, color, w = W - PAD * 2 }) {
  Object.assign(ctx, { fillStyle: color, textAlign: 'center', textBaseline: 'alphabetic', letterSpacing: '0px' });
  for (; ; size -= 2) {
    ctx.font = `500 ${size}px ${FAMILY}`;
    if (size <= 26 || ctx.measureText(text).width <= w) break;
  }
  let line = text;
  while (line.length > 2 && ctx.measureText(line).width > w) line = `${line.slice(0, -2).trimEnd()}…`;
  ctx.fillText(line, W / 2, y);
}

/** lead: "I got". name: as large as it can be. word, by: in the dial. -> a PNG */
export async function drawCard({ lead, name, word, by = '', side, address = '' }) {
  await Promise.all([document.fonts.load(`600 100px ${FAMILY}`), document.fonts.load(`600 condensed 100px ${FAMILY}`), document.fonts.load(`500 40px ${FAMILY}`)]);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d');
  const accent = ACCENT[side] ?? INK, middle = RIM + R;
  const disc = (r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(W / 2, middle, r, 0, Math.PI * 2); ctx.fill(); };
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, W, H);
  disc(R, FACE);
  for (let i = -12; i <= 12; i++) {
    ctx.save();
    ctx.translate(W / 2, middle);
    ctx.rotate(i * STEP);
    ctx.globalAlpha = i % 5 ? 0.55 : 1;
    ctx.fillStyle = INK;
    ctx.fillRect(-2, -R, 4, i % 5 ? 30 : 48);
    ctx.restore();
  }
  disc(R - (HUB - RIM), accent);
  ctx.fillStyle = accent;
  ctx.fillRect(W / 2 - 6, RIM - 32, 12, 100);

  small(ctx, lead, { y: 124, size: 60, color: MID });
  large(ctx, bare(name), { y: 160, w: W - PAD * 2, h: RIM - 32 - 160 - 24, top: 400, color: INK });
  // The dial is round: near its rim there is less room than below.
  large(ctx, bare(word), { y: HUB + 36, w: 800, h: 204, top: 124, color: FACE });
  if (by) small(ctx, by, { y: HUB + 286, size: 40, color: FACE, w: 800 });
  if (address) small(ctx, address, { y: H - 32, size: 28, color: FACE });
  return new Promise((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture came out'))), 'image/png'); });
}

/** Hand it over: the share sheet where a finger is used and the device takes pictures, a download elsewhere. -> what to tell the visitor */
async function hand(blob, name, title) {
  const file = new File([blob], name, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return ''; }
    catch (error) { if (error?.name === 'AbortError') return ''; } // closed by the visitor. Anything else: save it instead
  }
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return 'Picture saved.';
}
const address = () => (location.host + new URL(location.href).pathname).replace(/(index\.html)?$/, '').replace(/\/$/, '');

/** What a spin came to. name: the artist or the title. song: its name. by: the singer, when that is not the name. */
export async function shareResult({ side, name, song, by }) {
  return hand(await drawCard({ lead: 'I got', name, word: song, by, side, address: address() }), `bias-roulette-${side}.png`, `I got ${bare(name)}: ${bare(song)}`);
}
/** The Passport of the home page. */
export async function shareCard({ totalOwned, totalCards }) {
  const number = (n) => n.toLocaleString('en');
  return hand(await drawCard({ lead: 'I have', name: number(totalOwned), word: totalOwned === 1 ? 'card' : 'cards', by: totalCards ? `of ${number(totalCards)}` : '', address: address() }), 'bias-roulette-passport.png', 'Bias Roulette Passport');
}
