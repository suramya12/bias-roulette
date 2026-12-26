// How large the two pictures of a match are, and where they stand. Pure numbers: nothing here reads the page, so a match
// can be drawn without the browser laying it out twice. The box comes from the stage (../stage.js, "area").
// the bar under the round, the space beside a picture
const RAIL = 4, NEAR = 16;
// "Play" beside a title, with its space
const PLAY = 60;
// a picture is a button too: room for a thumb
const THUMB = 44;
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

/** Everything above the pictures: round, bar and the space under it. large: a semi-final or the final. */
export function headOf({ side, short, tight, wide }, large) {
  const line = !large || short || tight || !(side || wide) ? 44 : side ? 88 : 72;
  return { line, head: line + RAIL + (side && !short && !tight ? 24 : 8) };
}

/**
 * people: photos of artists, 4 by 5. Else stills, always whole, 16 by 9.
 * measure(w, top) -> how high the higher one of the two texts is, in a column w wide with a title of at most `top` pixels.
 * credit: how high the line about a photo is.
 * -> { rows: one above the other, beside: the text stands beside its picture, w, h: a picture, text, top: for the title, lead: the space above it all }
 */
export function matchLayout(area, { people, large, credit = 0, measure }) {
  const { side, short, tight, wide, x, head: headerH, line } = area, { head } = headOf(area, large);
  const inner = side ? area.w - x : area.w - 2 * x, ratio = people ? 1.25 : 9 / 16;
  if (!side) {
    const gap = tight ? 8 : wide ? 24 : 12, room = (area.h - head - 4 - gap) / 2, beside = people || wide;
    if (beside) {
      const w = Math.min(inner * (people ? 0.52 : 0.7), room / ratio);
      return { rows: true, beside, w, h: w * ratio, text: inner - w - NEAR, top: people && !wide ? 28 : 40, gap, lead: 0 };
    }
    const text = inner - PLAY, top = 22, left = room - 8 - Math.max(44, measure(text, top));
    // Two lines of title over three of makers, on the smallest phone: what the pictures miss comes from the space between the two.
    const more = clamp(THUMB - left, 0, gap / 2 - 1), w = Math.min(inner, (left + more) / ratio);
    return { rows: true, beside, w, h: w * ratio, text, top, gap: gap - 2 * more, lead: 0 };
  }
  // The smallest phones on their side: side by side a title would have less room than one word takes.
  if (short && (inner - 24) / 2 - PLAY < 90) {
    const w = Math.min(inner * 0.45, (area.h - head - 16) / 2 / ratio);
    return { rows: true, beside: true, w, h: w * ratio, text: inner - w - NEAR, top: 22, gap: 8, lead: 0 };
  }
  // side by side, and the text beside each photo: under it there is no room
  if (short && people) {
    const half = (inner - 24) / 2, w = Math.min(half * 0.5, (area.h - head - 8) / ratio);
    return { rows: false, beside: true, w, h: w * ratio, text: half - w - NEAR, top: 22, gap: 24, lead: 0 };
  }
  const gap = 24, top = short ? 22 : 40, most = (inner - gap) / 2;
  // Stills are wide and low: side by side they are small and leave half of the window empty. One above the other they are
  // up to twice as large, and stand as their names do on the dial: the first above the pointer, the second below it.
  if (!short && !people) {
    const w = Math.min((area.h - head - gap - 16) / 2 / ratio, inner - NEAR - 8 - 240), h = w * ratio, text = inner - w - NEAR - 8, large = h > 250 && text > 300 ? 56 : 40;
    if (w > most * 1.1 && PLAY + measure(text, large) <= h) {
      const lead = clamp(line - headerH - head - h - gap / 2, 0, Math.max(0, area.h - head - 2 * h - gap - 16));
      return { rows: true, beside: true, w, h, text, top: large, gap, lead };
    }
  }
  // The text is as wide as its picture, and the picture as high as the text leaves room for: two rounds settle it.
  let w = most;
  for (let i = 0; i < 2; i++) w = clamp((area.h - head - 16 - Math.max(44, measure(w - PLAY, top)) - credit) / ratio, 120, most);
  const h = w * ratio, all = head + h + 8 + measure(w - PLAY, top) + credit;
  // The pointer of the dial points at the middle of the pictures, as far as there is room for that.
  const lead = short ? 0 : clamp(line - headerH - h / 2 - head, 0, Math.max(0, area.h - all - 16));
  return { rows: false, beside: false, w, h, text: w - PLAY, top, gap, lead };
}

/**
 * The player, with the two choices under it, or beside it on a phone on its side.
 * words(w, snug) -> how high both choices are together, in a column w wide beside the video.
 * -> { w, h, lead: as in matchLayout(), snug: "Play" has no line of its own there }
 */
export function videoLayout(area, words) {
  const { side, short, tight, x, head: headerH, line } = area, { head } = headOf(area, false);
  if (short) {
    // The smallest phones have no room for words beside a video: there they stand under it, and the page scrolls.
    const inner = area.w - x, under = inner - 200 < 130, room = area.h - head - 8, most = under ? inner : clamp(room * 16 / 9, 200, Math.max(200, inner - 16 - 150));
    // Long titles take their room from the video, as long as that is 200 high. When that is not enough, "Play" gives up its line.
    const fit = (snug, least) => { for (let w = most; w >= Math.min(most, least); w -= 8) if (words(inner - w - 16, snug) <= room) return w; return null; };
    const plain = under ? most : fit(false, 356), w = plain ?? fit(true, 300) ?? most;
    return { w, h: Math.max(200, w * 9 / 16), lead: 0, under, snug: plain === null };
  }
  const full = side ? area.w - x : area.w, h = Math.max(200, Math.min(full * 9 / 16, area.h - head - (side ? 112 : tight ? 104 : 136)));
  return { w: Math.min(full, h * 16 / 9), h, lead: side ? clamp(line - headerH - h / 2 - head, 0, Math.max(0, area.h - head - h - 112)) : 0 };
}

/**
 * The picture of a champion, and the room for the name under or beside it. x: where the picture begins, from the text.
 * film: the video stands there instead. It is never under 200 by 200: where that leaves no room for the words, the page scrolls.
 */
export function heroLayout(area, { people, below, film }) {
  const { side, short, tight, wide, x, w: W, h: H } = area;
  if (!side) {
    const least = tight ? 56 : 96, most = film && !wide ? W : H - below - least;
    // From edge to edge, or as wide as the text at most: nothing in between. A photo is never so low that a chin is cut off.
    const shape = people ? 0.8 : 9 / 16;
    let h = Math.max(film ? 200 : 120, Math.min(most, W * (people ? 0.9 : shape))), w = Math.min(W, h / shape);
    if (w < W - 1) { w = Math.min(w, W - 2 * x); if (!people) h = w * shape; }
    return { beside: false, w, h, x: w < W - 1 ? 0 : -x, name: { w: W - 2 * x, h: Math.max(40, Math.min(H - below - h, wide ? 220 : 190)), top: wide ? 144 : 120 } };
  }
  const inner = W - x;
  if (short && film) {
    const w = Math.min(inner, 356), left = inner - w - 24, beside = left > 140;
    return { beside, w, h: 200, name: { w: beside ? left : inner, h: Math.max(40, H - below - 24), top: 40 } };
  }
  if (people || short) {
    const h = Math.min(H - (short ? 40 : 64), people ? Math.min(625, inner * 0.56) : inner * 0.44 * 9 / 16), w = people ? h * 0.8 : h * 16 / 9;
    return { beside: true, w, h, name: { w: inner - w - (short ? 24 : 40), h: H - below - 24, top: short ? 62 : 120 } };
  }
  const h = Math.max(film ? 200 : 0, Math.min(inner * 9 / 16, H - below - 112));
  return { beside: false, w: Math.min(inner, h * 16 / 9), h, name: { w: inner, h: Math.max(40, Math.min(H - below - h, 200)), top: 144 } };
}
