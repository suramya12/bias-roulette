// The champion of a cup as a picture to send. The page it stands on, with the dial, is in src/share-picture.js.
// A video still is drawn whole, with nothing on it. A photo carries its author and licence, like on the page.
import { spoken } from './parts.js';
import { FAMILY, POSTER, fitPoster } from '../type.js';
import { COLORS, LOW, PAD, W, drawDial, hand, newPage, toPng, write, writeName } from '../../../src/share-picture.js';

/** The picture at this address, or null when it does not come in time. Read with CORS, so the canvas stays readable. */
async function fetchImage(src, smallest = 1) {
  if (!src) return null;
  const img = Object.assign(new Image(), { crossOrigin: 'anonymous', referrerPolicy: 'no-referrer', src });
  const late = new Promise((resolve) => { setTimeout(resolve, 6000); });
  await Promise.race([img.decode().catch(() => {}), late]);
  return img.complete && img.naturalWidth >= smallest ? img : null;
}
/** YouTube has a large still for most videos. For the others it sends a grey stand-in of 120 pixels. */
const pictureOf = async (who) => (who.still ? await fetchImage(who.still.replace('mqdefault', 'maxresdefault'), 640) ?? fetchImage(who.still) : fetchImage(who.fullPhoto));

/** The picture at the top. -> its height */
function drawTop(ctx, who, img) {
  if (img && who.fullPhoto) {
    // Not as wide as the picture: a face would end at the lips. Who took it stands beside it, as in a match.
    const w = 760, h = 660, { naturalWidth: nw, naturalHeight: nh } = img, k = Math.max(w / nw, h / nh), { author, license } = who.portrait ?? {};
    ctx.drawImage(img, (nw - w / k) / 2, (nh - h / k) * 0.08, w / k, h / k, 0, 0, w, h);
    if (author) write(ctx, `Photo: ${author}, ${license}, cropped, Wikimedia Commons`, h, { x: w + 32, width: W - w - 64, size: 24, least: 18, most: 6, color: COLORS.mid, up: true });
    return h;
  }
  // the name of a song stands below, twice as large
  if (!img && !who.songs) return 0;
  const h = Math.round(W * 9 / 16);
  ctx.fillStyle = img ? '#000' : COLORS.sleeve;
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
    ctx.fillStyle = at % 2 ? COLORS.dim : COLORS.face;
    for (const line of lines) { ctx.fillText(line, PAD, y + own * 0.8); y += own * POSTER.lead; }
    y += 14;
  }
  return h;
}

/** beaten: the names on the champion's way, the last one first. rim: the names of the final four. word: what the hub says. address: only for the tests. */
export async function drawPicture({ champion, beaten, rim, label, word, side, address }) {
  const [img, ctx] = await Promise.all([pictureOf(champion), newPage()]);
  drawDial(ctx, { names: rim, word, address, side });
  const top = drawTop(ctx, champion, img), y = write(ctx, `My ${label} champion`, top ? top + 40 : PAD, { size: 38, color: COLORS.mid }) + 4;
  // From below: the way to the top, who it is by, and all the room that is left is for the name.
  const path = beaten.length ? `Beat ${new Intl.ListFormat('en', { type: 'conjunction' }).format(beaten)}` : '', low = LOW - (path ? 76 : 0), by = champion.by ? 76 : 0;
  // no picture: the name has the page to itself
  const end = writeName(ctx, champion.name, y, { low: low - by, middle: !top });
  if (champion.by) write(ctx, champion.by, end + 12, { size: 44, least: 26 });
  // The rim comes up in the middle, so the small text ends before it.
  if (path) write(ctx, path, low + 4, { size: 28, least: 24, color: COLORS.mid, most: 2 });
  return toPng(ctx);
}

/**
 * Draw it and hand it over. today: this is the cup of a day (today.js). -> what to tell the visitor
 * A share sheet writes the title beside the picture. The friend is still to play today's cup, so there it names no song.
 */
export async function savePicture({ champion, end, entrants, cup, config, things, today }) {
  const blob = await drawPicture({
    champion, beaten: end.path.map(({ beat }) => entrants[beat].name).reverse(),
    rim: [end.champion, end.runnerUp, ...end.semis].map((slot) => entrants[slot].name),
    label: config.label, word: today ? `Cup of ${today.day}` : `Cup of ${cup.entrants.length} ${things}`, side: config.side,
  });
  return hand(blob, `bias-cup-${config.side}.png`, today ? `Bias Roulette, ${config.label} cup of ${today.day}` : `My ${config.label} champion: ${spoken(champion)}`);
}
